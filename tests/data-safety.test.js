// Run with:  node --test tests/
//
// "My data comes first": anime saved by earlier versions loads unchanged, a
// copy is made before this version writes anything, and an older copy of the
// app cannot wipe series or movies. All data here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers/load-app.js");
const AnimeSync = require("../public/sync-core.js");

const TEST_PASS = "test only – not the real one";

// Format 1: the first web version. No id, no updatedAt, no sortKey.
const V0 = [
    { name: "Sample Quest", episodes: 24, watched: 24, status: "Completed" },
    { name: "Test Blade", episodes: 12, watched: 3, status: "Watching" },
    { name: "Mock Film", type: "Movie", episodes: 1, watched: 1, status: "Completed" },
    { name: "Later Show", episodes: 13, watched: 0, status: "Plan to Watch" }
];

// Format 2: what your phone and sync hold today.
const V1 = [
    {
        id: "a1", name: "Sample Quest", type: "Series", episodes: 24, watched: 24, status: "Completed",
        updatedAt: 1700000000000, sortKey: 1, poster: "p.jpg", color: "#abcdef", banner: null, score: 80,
        genres: ["Action"], minutesPerEpisode: 23, watchDates: { "2026-01-05": 3 }
    },
    {
        id: "m:series:test blade", name: "Test Blade", episodes: 12, watched: 3, status: "Watching",
        updatedAt: 0, sortKey: 2, poster: null, minutesPerEpisode: null, genres: []
    },
    {
        id: "a3", name: "Mock Film", type: "Movie", episodes: 1, watched: 1, status: "Completed",
        updatedAt: 5, sortKey: 3, poster: "q.jpg", minutesPerEpisode: 100, genres: ["Drama"]
    }
];

const SERIES = {
    id: "s1", kind: "series", name: "Sample Series", status: "Watching", seasons: [10, 8], episodes: 18,
    watched: 4, minutesPerEpisode: 45, updatedAt: 10, sortKey: 10, poster: null, genres: []
};
const FILM = {
    id: "f1", kind: "movie", name: "Sample Film", status: "Completed", minutes: 110,
    watchedDate: "2026-02-01", updatedAt: 11, sortKey: 11, poster: null, genres: []
};

function stored(dom, key) {
    const text = dom.window.localStorage.getItem(key);
    return text === null ? null : JSON.parse(text);
}

test("oldest format loads with every field as it was", function () {
    const dom = loadApp({ storage: { animeList: JSON.stringify(V0) } });
    const list = stored(dom, "animeList");

    assert.equal(list.length, V0.length);
    V0.forEach(function (before, index) {
        const after = list[index];
        Object.keys(before).forEach(function (key) {
            assert.deepEqual(after[key], before[key], before.name + " " + key);
        });
        // only the three fields that migration has always added
        assert.deepEqual(
            Object.keys(after).filter(function (k) { return !(k in before); }).sort(),
            ["id", "sortKey", "updatedAt"]
        );
        assert.equal(after.updatedAt, 0);
        assert.equal(after.sortKey, index);
    });
    assert.equal(list[2].id, "m:movie:mock film");
    assert.deepEqual(dom.errors, []);
    dom.window.close();
});

test("current format loads without changing a single character", function () {
    const text = JSON.stringify(V1);
    const dom = loadApp({ storage: { animeList: text, deletedItems: '{"gone":123}' } });

    assert.equal(dom.window.localStorage.getItem("animeList"), text);
    assert.equal(dom.window.localStorage.getItem("deletedItems"), '{"gone":123}');
    assert.deepEqual(dom.errors, []);
    dom.window.close();
});

test("a copy is made before this version writes, and is never overwritten", function () {
    const text = JSON.stringify(V0);
    const first = loadApp({ storage: { animeList: text, deletedItems: "{}" } });
    const copy = stored(first, "backupBeforeSeriesMovies");

    assert.equal(copy.animeList, text);          // exactly as saved, before migration
    assert.equal(copy.deletedItems, "{}");

    const second = loadApp({
        storage: {
            animeList: first.window.localStorage.getItem("animeList"),
            backupBeforeSeriesMovies: JSON.stringify(copy)
        }
    });
    assert.equal(stored(second, "backupBeforeSeriesMovies").animeList, text);
    first.window.close();
    second.window.close();
});

test("a brand-new device starts empty and makes no copy", function () {
    const dom = loadApp({});
    assert.deepEqual(stored(dom, "animeList"), []);
    assert.equal(stored(dom, "backupBeforeSeriesMovies"), null);
    dom.window.close();
});

test("an older open tab rewriting the anime list leaves series and movies alone", function () {
    const media = JSON.stringify([SERIES, FILM]);
    const dom = loadApp({ storage: { animeList: JSON.stringify(V1), mediaList: media } });

    // Everything the old version ever writes:
    dom.window.localStorage.setItem("animeList", "[]");
    dom.window.localStorage.setItem("deletedItems", '{"s1":9999999999999,"f1":9999999999999}');

    const next = loadApp({
        storage: {
            animeList: "[]",
            deletedItems: dom.window.localStorage.getItem("deletedItems"),
            mediaList: dom.window.localStorage.getItem("mediaList")
        }
    });
    assert.deepEqual(stored(next, "mediaList"), [SERIES, FILM]);
    dom.window.close();
    next.window.close();
});

test("a save from a second new tab is combined, not overwritten", function () {
    const dom = loadApp({ storage: { mediaList: JSON.stringify([SERIES]) } });
    dom.window.localStorage.setItem("mediaList", JSON.stringify([SERIES, FILM]));   // the other tab
    dom.window.eval("saveMedia()");
    assert.deepEqual(stored(dom, "mediaList").map(function (i) { return i.id; }), ["s1", "f1"]);
    dom.window.close();
});

/* ---------- through sync ---------- */

async function makeServer() {
    const { handleSync, BACKUP_KEY } = await import("../netlify/lib/sync-handler.mjs");
    const { fakeStore } = await import("./helpers/fake-store.mjs");
    const store = fakeStore();
    const options = { store: store, passphrase: TEST_PASS };

    function send(body) {
        return handleSync(new Request("http://localhost/api/sync", {
            method: "POST",
            headers: { "X-Sync-Passphrase": encodeURIComponent(TEST_PASS) },
            body: JSON.stringify(body)
        }), options);
    }

    return {
        store: store,
        send: send,
        backupKey: BACKUP_KEY,
        fetch: function (url, request) {
            if (url !== "/api/sync") {
                return Promise.reject(new Error("no network in tests"));
            }
            return send(JSON.parse(request.body));
        }
    };
}

// The app starts a sync by itself on open (when a passphrase is saved).
async function syncFinished(dom) {
    for (let i = 0; i < 400; i++) {
        await new Promise(function (resolve) { setTimeout(resolve, 5); });
        if (!dom.window.eval("syncInFlight") && dom.window.localStorage.getItem("lastSyncAt")) {
            return;
        }
    }
    assert.fail("sync did not finish");
}

function value(server, key) {
    return server.store.data.has(key) ? server.store.data.get(key).value : null;
}

test("old sync data reaches the new app unchanged, and the server keeps a copy", async function () {
    const server = await makeServer();
    await server.send({ items: V1, deleted: { gone: 7 } });      // saved by the old app
    const before = structuredClone(value(server, "data"));

    const dom = loadApp({ storage: { syncPassphrase: TEST_PASS }, fetch: server.fetch });
    await syncFinished(dom);

    assert.deepEqual(stored(dom, "animeList"), before.items);
    assert.deepEqual(stored(dom, "mediaList"), []);
    assert.deepEqual(value(server, "data"), before);
    assert.deepEqual(value(server, server.backupKey), before);
    dom.window.close();
});

test("an old app syncing can neither see nor wipe series and movies", async function () {
    const server = await makeServer();
    await server.send({ items: V1, deleted: {}, media: { items: [SERIES, FILM], deleted: {} } });
    const media = structuredClone(value(server, "media"));

    // The old app sends only these two keys, even "deleting" the new ids.
    const response = await server.send({ items: [], deleted: { s1: 9999999999999, f1: 9999999999999 } });
    const reply = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(reply).sort(), ["deleted", "items"]);
    assert.deepEqual(value(server, "media"), media);
    // series and movies never go into the blob the old server code rewrites
    assert.ok(value(server, "data").items.every(function (i) { return !i.kind; }));
});

test("series and movies travel between two devices; anime stays as it was", async function () {
    const server = await makeServer();

    const laptop = loadApp({
        storage: {
            syncPassphrase: TEST_PASS,
            animeList: JSON.stringify(V1),
            mediaList: JSON.stringify([SERIES, FILM])
        },
        fetch: server.fetch
    });
    await syncFinished(laptop);

    const phone = loadApp({ storage: { syncPassphrase: TEST_PASS }, fetch: server.fetch });
    await syncFinished(phone);

    assert.deepEqual(stored(phone, "mediaList"), [SERIES, FILM]);
    assert.deepEqual(stored(phone, "animeList"), AnimeSync.mergeData({ items: V1 }, { items: [] }).items);
    laptop.window.close();
    phone.window.close();
});

test("a server without series/movies support leaves them on the device", async function () {
    const oldServer = function (url) {
        if (url !== "/api/sync") {
            return Promise.reject(new Error("no network in tests"));
        }
        return Promise.resolve(new Response(JSON.stringify({ items: [], deleted: {} }), { status: 200 }));
    };
    const dom = loadApp({
        storage: { syncPassphrase: TEST_PASS, mediaList: JSON.stringify([SERIES]) },
        fetch: oldServer
    });
    await syncFinished(dom);
    assert.deepEqual(stored(dom, "mediaList"), [SERIES]);
    dom.window.close();
});

/* ---------- backup files ---------- */

test("an old backup file (a plain list) still imports", function () {
    const dom = loadApp({ storage: { mediaList: JSON.stringify([SERIES]) } });
    dom.window.backupText = JSON.stringify(V0);
    const message = dom.window.eval("importBackup(backupText)");

    assert.equal(message, "Backup imported: 4 new anime added");
    assert.equal(stored(dom, "animeList").length, 4);
    assert.deepEqual(stored(dom, "mediaList"), [SERIES]);
    dom.window.close();
});

test("a new backup file brings back series and movies too", function () {
    const dom = loadApp({});
    dom.window.backupText = JSON.stringify({ format: "tracker-backup-2", anime: V1, media: [SERIES, FILM] });
    const message = dom.window.eval("importBackup(backupText)");

    assert.equal(message, "Backup imported: 3 new anime added, 2 new series/movies");
    assert.deepEqual(stored(dom, "mediaList"), [SERIES, FILM]);
    dom.window.close();
});
