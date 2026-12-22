/*
 * The sync server logic (called by netlify/functions/sync.mjs).
 * Kept separate so the tests can run it with a fake in-memory store.
 *
 * Every request:
 *   1. Server not set up (no ANIME_PASSPHRASE)  -> 500, refuse everything.
 *   2. Locked out today (20 wrong passphrases)  -> 429, refuse everything.
 *   3. No passphrase header                     -> 401 (not counted, so random
 *      bots/crawlers hitting the URL can't lock you out).
 *   4. Wrong passphrase                         -> 401, counted toward the lockout.
 *   5. GET  -> return the stored list.
 *      POST -> MERGE the uploaded list into the stored one (never replace),
 *              save it, and return the merged result.
 *
 * TWO BLOBS:
 *   "data"  = anime, same shape as always: { items, deleted }
 *   "media" = series and movies:           { items, deleted }
 * They are separate on purpose. An older copy of the app sends no "media" and
 * gets none back, and even an older copy of THIS SERVER CODE (after a rollback)
 * only ever writes "data", so it cannot wipe series and movies.
 *
 * The passphrase itself is never stored in code — only in the Netlify env var.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import core from "../../public/sync-core.js";

const { mergeData } = core;

export const MAX_WRONG_PER_DAY = 20;
const MAX_BODY_CHARS = 4000000;   // ~4 MB; your list is ~50 KB
const DATA_KEY = "data";
const MEDIA_KEY = "media";
// One-time copy of "data", made before the first write by a version of the app
// that knows about series and movies. Never overwritten.
export const BACKUP_KEY = "data-backup-before-media";
const LOCK_KEY = "lockout";

function reply(status, body) {
    return new Response(JSON.stringify(body), {
        status: status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
}

// Constant-time comparison: hashing first makes both sides the same length,
// and timingSafeEqual takes the same time whether 1 or all characters match,
// so an attacker can't guess the passphrase letter by letter from timings.
function sameSecret(given, real) {
    const a = createHash("sha256").update(given, "utf8").digest();
    const b = createHash("sha256").update(real, "utf8").digest();
    return timingSafeEqual(a, b);
}

function dayOf(now) {
    return new Date(now).toISOString().slice(0, 10);   // UTC day, e.g. "2026-12-02"
}

function nextDayStart(now) {
    const date = new Date(now);
    date.setUTCHours(24, 0, 0, 0);
    return date.toISOString();
}

async function readLockout(store, now) {
    const saved = await store.get(LOCK_KEY, { type: "json" });
    if (!saved || saved.day !== dayOf(now)) {
        return { day: dayOf(now), wrong: 0 };   // new day -> counter starts at 0
    }
    return saved;
}

function readPassphrase(req) {
    const raw = req.headers.get("x-sync-passphrase");
    if (raw === null || raw === "") {
        return null;
    }
    try {
        return decodeURIComponent(raw);   // the app encodes it, so any characters work
    } catch (error) {
        return raw;
    }
}

// Only accept the shape we expect; ignore anything else.
function cleanUpload(body) {
    const items = [];
    const deleted = {};

    if (body && Array.isArray(body.items)) {
        body.items.forEach(function (item) {
            if (item && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string") {
                items.push(item);
            }
        });
    }

    if (body && body.deleted && typeof body.deleted === "object" && !Array.isArray(body.deleted)) {
        Object.keys(body.deleted).forEach(function (id) {
            const time = Number(body.deleted[id]);
            if (Number.isFinite(time)) {
                deleted[id] = time;
            }
        });
    }

    return { items: items, deleted: deleted };
}

// Passphrase + lockout check, shared with the movie search function.
// Returns null when the request may continue, or the reply to send instead.
export async function checkAccess(req, options) {
    const store = options.store;
    const passphrase = options.passphrase;
    const now = options.now !== undefined ? options.now : Date.now();

    if (!passphrase) {
        return reply(500, { error: "not-configured" });
    }

    const lockout = await readLockout(store, now);
    if (lockout.wrong >= MAX_WRONG_PER_DAY) {
        return reply(429, { error: "locked", until: nextDayStart(now) });
    }

    const given = readPassphrase(req);
    if (given === null) {
        return reply(401, { error: "passphrase-required" });
    }

    if (!sameSecret(given, passphrase)) {
        lockout.wrong = lockout.wrong + 1;
        await store.setJSON(LOCK_KEY, lockout);
        if (lockout.wrong >= MAX_WRONG_PER_DAY) {
            return reply(429, { error: "locked", until: nextDayStart(now) });
        }
        return reply(401, { error: "wrong-passphrase" });
    }

    return null;
}

// Read -> merge -> save "only if nobody saved in between". If another device
// saved at the same moment, read again and redo the merge. Returns null if it
// kept losing that race.
async function mergeInto(store, key, upload) {
    for (let attempt = 0; attempt < 5; attempt++) {
        const current = await store.getWithMetadata(key, { type: "json" });
        const stored = current ? current.data : { items: [], deleted: {} };
        const merged = mergeData(stored, upload);

        let condition = {};
        if (current === null) {
            condition = { onlyIfNew: true };
        } else if (current.etag) {
            condition = { onlyIfMatch: current.etag };
        }

        const result = await store.setJSON(key, merged, condition);
        if (!result || result.modified !== false) {
            return merged;
        }
    }
    return null;
}

async function backupOnce(store) {
    if (await store.get(BACKUP_KEY, { type: "json" })) {
        return;
    }
    const data = await store.get(DATA_KEY, { type: "json" });
    if (data) {
        await store.setJSON(BACKUP_KEY, data, { onlyIfNew: true });
    }
}

export async function handleSync(req, options) {
    const store = options.store;

    if (!options.passphrase) {
        return reply(500, { error: "not-configured" });
    }

    if (req.method !== "GET" && req.method !== "POST") {
        return reply(405, { error: "method-not-allowed" });
    }

    const refused = await checkAccess(req, options);
    if (refused !== null) {
        return refused;
    }

    if (req.method === "GET") {
        const stored = await store.get(DATA_KEY, { type: "json" });
        const media = await store.get(MEDIA_KEY, { type: "json" });
        return reply(200, Object.assign(
            {}, stored || { items: [], deleted: {} },
            { media: media || { items: [], deleted: {} } }
        ));
    }

    // ---- POST: merge upload into stored data ----
    const text = await req.text();
    if (text.length > MAX_BODY_CHARS) {
        return reply(413, { error: "too-large" });
    }

    let body;
    try {
        body = JSON.parse(text);
    } catch (error) {
        return reply(400, { error: "bad-json" });
    }

    const upload = cleanUpload(body);
    // Only newer versions of the app send "media".
    const mediaUpload = body && body.media ? cleanUpload(body.media) : null;

    if (mediaUpload !== null) {
        await backupOnce(store);
    }

    const merged = await mergeInto(store, DATA_KEY, upload);
    if (merged === null) {
        return reply(503, { error: "busy-try-again" });
    }

    if (mediaUpload === null) {
        return reply(200, merged);   // older app: exactly the reply it has always had
    }

    const media = await mergeInto(store, MEDIA_KEY, mediaUpload);
    if (media === null) {
        return reply(503, { error: "busy-try-again" });
    }

    return reply(200, Object.assign({}, merged, { media: media }));
}
