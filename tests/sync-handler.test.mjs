// Run with:  node --test tests/
// Uses a THROWAWAY test passphrase — never the real one.
import test from "node:test";
import assert from "node:assert/strict";
import { handleSync, MAX_WRONG_PER_DAY } from "../netlify/lib/sync-handler.mjs";

const TEST_PASS = "test only – not the real one";
const DAY1 = Date.parse("2026-12-02T10:00:00Z");
const DAY2 = Date.parse("2026-12-03T00:00:01Z");

function fakeStore() {
    const data = new Map();
    let version = 0;
    return {
        data: data,
        async get(key) {
            return data.has(key) ? structuredClone(data.get(key).value) : null;
        },
        async getWithMetadata(key) {
            if (!data.has(key)) {
                return null;
            }
            const entry = data.get(key);
            return { data: structuredClone(entry.value), etag: entry.etag };
        },
        async setJSON(key, value, options = {}) {
            const entry = data.get(key);
            if (options.onlyIfNew && entry) {
                return { modified: false };
            }
            if (options.onlyIfMatch && (!entry || entry.etag !== options.onlyIfMatch)) {
                return { modified: false };
            }
            version = version + 1;
            data.set(key, { value: structuredClone(value), etag: "v" + version });
            return { modified: true, etag: "v" + version };
        }
    };
}

function request(method, pass, body) {
    const headers = {};
    if (pass !== undefined) {
        headers["X-Sync-Passphrase"] = encodeURIComponent(pass);
    }
    return new Request("http://localhost/api/sync", {
        method: method,
        headers: headers,
        body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body))
    });
}

function item(id, fields) {
    return Object.assign({ id: id, name: id, episodes: 12, watched: 0, status: "Watching", updatedAt: 0, sortKey: 0 }, fields);
}

test("no ANIME_PASSPHRASE configured -> 500, refuses", async function () {
    const res = await handleSync(request("GET", "x"), { store: fakeStore(), passphrase: undefined, now: DAY1 });
    assert.equal(res.status, 500);
});

test("no passphrase -> 401 and NOT counted", async function () {
    const store = fakeStore();
    const res = await handleSync(request("GET"), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 401);
    assert.equal(store.data.has("lockout"), false);
});

test("wrong passphrase -> 401 and counted", async function () {
    const store = fakeStore();
    const res = await handleSync(request("GET", "guess"), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 401);
    assert.equal(store.data.get("lockout").value.wrong, 1);
});

test("20 wrong in a day -> locked, even the right passphrase; unlocked next day", async function () {
    const store = fakeStore();
    let res;
    for (let i = 0; i < MAX_WRONG_PER_DAY; i++) {
        res = await handleSync(request("GET", "guess " + i), { store, passphrase: TEST_PASS, now: DAY1 });
    }
    assert.equal(res.status, 429);

    res = await handleSync(request("GET", TEST_PASS), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 429);
    assert.equal((await res.json()).error, "locked");

    res = await handleSync(request("GET", TEST_PASS), { store, passphrase: TEST_PASS, now: DAY2 });
    assert.equal(res.status, 200);
});

test("19 wrong then right -> still works", async function () {
    const store = fakeStore();
    for (let i = 0; i < MAX_WRONG_PER_DAY - 1; i++) {
        await handleSync(request("GET", "guess"), { store, passphrase: TEST_PASS, now: DAY1 });
    }
    const res = await handleSync(request("GET", TEST_PASS), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 200);
});

test("right passphrase: POST stores, GET returns", async function () {
    const store = fakeStore();
    let res = await handleSync(request("POST", TEST_PASS, { items: [item("a")], deleted: {} }), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).items.length, 1);

    res = await handleSync(request("GET", TEST_PASS), { store, passphrase: TEST_PASS, now: DAY1 });
    const data = await res.json();
    assert.deepEqual(data.items.map(function (a) { return a.id; }), ["a"]);
});

test("POST merges with stored data, never replaces (empty upload wipes nothing)", async function () {
    const store = fakeStore();
    const opts = { store, passphrase: TEST_PASS, now: DAY1 };
    await handleSync(request("POST", TEST_PASS, { items: [item("a"), item("b")], deleted: {} }), opts);
    await handleSync(request("POST", TEST_PASS, { items: [], deleted: {} }), opts);
    const res = await handleSync(request("POST", TEST_PASS, { items: [item("c")], deleted: { a: 5 } }), opts);
    const data = await res.json();
    assert.deepEqual(data.items.map(function (x) { return x.id; }).sort(), ["b", "c"]);
    assert.equal(data.deleted.a, 5);
});

test("two devices saving at the same moment: nothing is lost", async function () {
    const store = fakeStore();
    const opts = { store, passphrase: TEST_PASS, now: DAY1 };
    await handleSync(request("POST", TEST_PASS, { items: [item("a")], deleted: {} }), opts);

    // the other device sneaks in a save right after our read
    const realRead = store.getWithMetadata;
    let sneaked = false;
    store.getWithMetadata = async function (key) {
        const result = await realRead(key);
        if (!sneaked) {
            sneaked = true;
            await store.setJSON("data", { items: [item("a"), item("phone")], deleted: {} });
        }
        return result;
    };

    const res = await handleSync(request("POST", TEST_PASS, { items: [item("laptop")], deleted: {} }), opts);
    const ids = (await res.json()).items.map(function (x) { return x.id; }).sort();
    assert.deepEqual(ids, ["a", "laptop", "phone"]);
});

test("bad JSON -> 400, other methods -> 405", async function () {
    const store = fakeStore();
    let res = await handleSync(request("POST", TEST_PASS, "{not json"), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 400);
    res = await handleSync(request("PUT", TEST_PASS, "{}"), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.equal(res.status, 405);
});

test("junk items without id/name are ignored", async function () {
    const store = fakeStore();
    const res = await handleSync(request("POST", TEST_PASS, { items: [item("a"), { name: "no id" }, null, 5], deleted: [] }), { store, passphrase: TEST_PASS, now: DAY1 });
    assert.deepEqual((await res.json()).items.map(function (x) { return x.id; }), ["a"]);
});
