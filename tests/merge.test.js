// Run with:  node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const { mergeData, migrateData } = require("../public/sync-core.js");

function anime(id, fields) {
    return Object.assign({
        id: id, name: id, episodes: 12, watched: 0, status: "Watching", updatedAt: 0, sortKey: 0
    }, fields);
}

function names(result) {
    return result.items.map(function (a) { return a.name; });
}

test("newer updatedAt wins (local newer)", function () {
    const server = { items: [anime("a", { watched: 3, updatedAt: 100 })], deleted: {} };
    const local = { items: [anime("a", { watched: 4, updatedAt: 200 })], deleted: {} };
    assert.equal(mergeData(server, local).items[0].watched, 4);
});

test("newer updatedAt wins (server newer)", function () {
    const server = { items: [anime("a", { watched: 5, updatedAt: 300 })], deleted: {} };
    const local = { items: [anime("a", { watched: 4, updatedAt: 200 })], deleted: {} };
    assert.equal(mergeData(server, local).items[0].watched, 5);
});

test("TIE-BREAK: same updatedAt -> server copy wins", function () {
    const server = { items: [anime("a", { watched: 5, updatedAt: 0 })], deleted: {} };
    const local = { items: [anime("a", { watched: 7, updatedAt: 0 })], deleted: {} };
    assert.equal(mergeData(server, local).items[0].watched, 5);
});

test("merge never replaces: items on only one side are kept", function () {
    const server = { items: [anime("a"), anime("b")], deleted: {} };
    const local = { items: [anime("c")], deleted: {} };
    assert.deepEqual(names(mergeData(server, local)).sort(), ["a", "b", "c"]);
    // an EMPTY upload or an EMPTY server never wipes anything
    assert.equal(mergeData(server, { items: [], deleted: {} }).items.length, 2);
    assert.equal(mergeData({ items: [], deleted: {} }, local).items.length, 1);
    assert.equal(mergeData(null, local).items.length, 1);
});

test("delete newer than last edit -> stays deleted", function () {
    const server = { items: [anime("a", { updatedAt: 100 })], deleted: {} };
    const local = { items: [], deleted: { a: 200 } };
    const result = mergeData(server, local);
    assert.equal(result.items.length, 0);
    assert.equal(result.deleted.a, 200);
});

test("edit AFTER the delete -> the anime comes back", function () {
    const server = { items: [], deleted: { a: 200 } };
    const local = { items: [anime("a", { watched: 6, updatedAt: 300 })], deleted: {} };
    const result = mergeData(server, local);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].watched, 6);
});

test("delete beats an un-edited migrated copy (updatedAt 0)", function () {
    const server = { items: [], deleted: { "m:series:parasyte": 500 } };
    const local = { items: [anime("m:series:parasyte", { updatedAt: 0 })], deleted: {} };
    assert.equal(mergeData(server, local).items.length, 0);
});

test("deleted maps are combined, newest time kept", function () {
    const result = mergeData({ items: [], deleted: { a: 100, b: 300 } }, { items: [], deleted: { a: 200, c: 50 } });
    assert.deepEqual(result.deleted, { a: 200, b: 300, c: 50 });
});

test("AniList info missing on the winner is filled from the loser", function () {
    const server = { items: [anime("a", { updatedAt: 0, poster: "p.jpg", genres: ["Action"], score: 80, minutesPerEpisode: 24 })], deleted: {} };
    const local = { items: [anime("a", { updatedAt: 999, watched: 2 })], deleted: {} };
    const item = mergeData(server, local).items[0];
    assert.equal(item.watched, 2);           // local edit won
    assert.equal(item.poster, "p.jpg");      // info kept
    assert.deepEqual(item.genres, ["Action"]);
    assert.equal(item.score, 80);
    assert.equal(item.minutesPerEpisode, 24);
});

test("AniList info is NOT copied over after a rename", function () {
    const server = { items: [anime("a", { name: "Old Name", updatedAt: 0, poster: "old.jpg" })], deleted: {} };
    const local = { items: [anime("a", { name: "New Name", updatedAt: 999 })], deleted: {} };
    const item = mergeData(server, local).items[0];
    assert.equal(item.name, "New Name");
    assert.equal(item.poster, undefined);    // app will fetch the right poster
});

test("result is sorted by sortKey (completed = newest sortKey = bottom)", function () {
    const server = { items: [anime("b", { sortKey: 1 }), anime("c", { sortKey: 1700000000000 })], deleted: {} };
    const local = { items: [anime("a", { sortKey: 0 })], deleted: {} };
    assert.deepEqual(names(mergeData(server, local)), ["a", "b", "c"]);
});

test("in-flight change: server reply + newer local edit -> local edit kept", function () {
    // phone sent watched=3, then pressed +1 while waiting (watched=4, newer time)
    const reply = { items: [anime("a", { watched: 3, updatedAt: 100 })], deleted: {} };
    const localNow = { items: [anime("a", { watched: 4, updatedAt: 150 })], deleted: {} };
    assert.equal(mergeData(reply, localNow).items[0].watched, 4);
});

test("merge does not change the input objects", function () {
    const serverItem = anime("a", { updatedAt: 0, poster: "p.jpg" });
    const localItem = anime("a", { updatedAt: 9 });
    mergeData({ items: [serverItem], deleted: {} }, { items: [localItem], deleted: {} });
    assert.equal(localItem.poster, undefined);
});

test("server merge then client merge give the same list (no flip-flop)", function () {
    const stored = { items: [anime("a", { watched: 1, updatedAt: 10 }), anime("b", { updatedAt: 0 })], deleted: {} };
    const upload = { items: [anime("a", { watched: 2, updatedAt: 20 }), anime("b", { watched: 9, updatedAt: 0 })], deleted: {} };
    const onServer = mergeData(stored, upload);
    const onClient = mergeData(onServer, upload);
    assert.deepEqual(onClient, onServer);
});

test("watchDates: combined by MAX per date, even though that copy loses on updatedAt", function () {
    const server = { items: [anime("a", { watched: 5, updatedAt: 100, watchDates: { "2026-01-01": 2 } })], deleted: {} };
    const local = { items: [anime("a", { watched: 3, updatedAt: 50, watchDates: { "2026-01-01": 5, "2026-01-02": 1 } })], deleted: {} };
    const item = mergeData(server, local).items[0];
    assert.equal(item.watched, 5);   // server wins on updatedAt
    assert.deepEqual(item.watchDates, { "2026-01-01": 5, "2026-01-02": 1 });   // but dates still combined (max)
});

test("watchDates: old items without it keep working", function () {
    const server = { items: [anime("a", { updatedAt: 0 })], deleted: {} };
    const local = { items: [anime("a", { updatedAt: 999 })], deleted: {} };
    const item = mergeData(server, local).items[0];
    assert.equal(item.watchDates, undefined);
});

test("FIRST SYNC: laptop + phone old lists -> no duplicates, nothing lost", function () {
    const laptop = [
        { name: "Death Note", episodes: 37, watched: 37, status: "Completed" },
        { name: "Solo Leveling", episodes: 25, watched: 10, status: "Watching" },
        { name: "Laptop Only", episodes: 12, watched: 0, status: "Plan to Watch" }
    ];
    const phone = [
        { name: "death note ", episodes: 37, watched: 37, status: "Completed" },
        { name: "Solo Leveling", episodes: 25, watched: 10, status: "Watching" },
        { name: "Phone Only", episodes: 24, watched: 1, status: "Watching" }
    ];
    migrateData(laptop);
    migrateData(phone);

    // laptop syncs first (server was empty), then phone
    const afterLaptop = mergeData({ items: [], deleted: {} }, { items: laptop, deleted: {} });
    const afterPhone = mergeData(afterLaptop, { items: phone, deleted: {} });

    assert.equal(afterPhone.items.length, 4);
    assert.deepEqual(
        afterPhone.items.map(function (a) { return a.id; }).sort(),
        ["m:series:death note", "m:series:laptop only", "m:series:phone only", "m:series:solo leveling"]
    );
});

test("wishlist note, place and a late episode count survive a merge", function () {
    const bare = { id: "x", name: "X", episodes: 0, watched: 0, status: "Plan to Watch", updatedAt: 5, sortKey: 1 };
    const full = Object.assign({}, bare, { episodes: 12, note: "Harsh told me", where: "Netflix", updatedAt: 1 });
    const merged = mergeData({ items: [bare] }, { items: [full] }).items[0];
    assert.deepEqual([merged.episodes, merged.note, merged.where], [12, "Harsh told me", "Netflix"]);

    // a note you cleared stays cleared
    const cleared = Object.assign({}, full, { note: "", updatedAt: 9 });
    assert.equal(mergeData({ items: [full] }, { items: [cleared] }).items[0].note, "");
});
