// Run with:  node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeName, migrateData } = require("../public/sync-core.js");

function idsByName(list) {
    const result = {};
    list.forEach(function (anime) {
        result[anime.name + "|" + anime.episodes] = anime.id;
    });
    return result;
}

test("normalizeName ignores case, extra spaces and curly quotes", function () {
    assert.equal(normalizeName("  Death   Note "), "death note");
    assert.equal(normalizeName("DEATH NOTE"), "death note");
    assert.equal(normalizeName("Death\tNote"), "death note");
    assert.equal(normalizeName("I’m Quitting Heroing"), "i'm quitting heroing");
    assert.equal(normalizeName("I'm Quitting Heroing"), "i'm quitting heroing");
    assert.equal(normalizeName("Re:Zero – S2"), "re:zero - s2");
});

test("migration fills id / updatedAt=0 / sortKey=position", function () {
    const list = [
        { name: "Death Note", episodes: 37, watched: 37, status: "Completed" },
        { name: "Demon Slayer: Infinity Castle", type: "Movie", episodes: 1, watched: 1, status: "Completed" }
    ];
    migrateData(list);

    assert.equal(list[0].id, "m:series:death note");
    assert.equal(list[1].id, "m:movie:demon slayer: infinity castle");
    assert.equal(list[0].updatedAt, 0);
    assert.equal(list[0].sortKey, 0);
    assert.equal(list[1].sortKey, 1);
});

test("migration never overwrites existing values (sortKey 0 / updatedAt 0 too)", function () {
    const list = [
        { id: "abc", name: "X", episodes: 1, watched: 0, status: "Watching", updatedAt: 0, sortKey: 0 },
        { id: "def", name: "Y", episodes: 1, watched: 0, status: "Watching", updatedAt: 555, sortKey: 99 }
    ];
    migrateData(list);
    assert.deepEqual(
        list.map(function (a) { return [a.id, a.updatedAt, a.sortKey]; }),
        [["abc", 0, 0], ["def", 555, 99]]
    );
});

test("CHECK 1: laptop and phone get the SAME ids despite typing differences", function () {
    const laptop = [
        { name: "Death Note", episodes: 37, watched: 37, status: "Completed" },
        { name: "One Punch Man", episodes: 36, watched: 36, status: "Completed" },
        { name: "I'm Quitting Heroing", episodes: 12, watched: 12, status: "Completed" }
    ];
    const phone = [
        { name: "i’m quitting  heroing ", episodes: 12, watched: 12, status: "Completed" },
        { name: " death note", episodes: 37, watched: 37, status: "Completed" },
        { name: "ONE PUNCH MAN", episodes: 36, watched: 30, status: "Watching" }
    ];
    migrateData(laptop);
    migrateData(phone);

    const laptopIds = laptop.map(function (a) { return a.id; }).sort();
    const phoneIds = phone.map(function (a) { return a.id; }).sort();
    assert.deepEqual(laptopIds, phoneIds);
});

test("CHECK 2: same-name duplicates get the same ids on both devices, any order", function () {
    const laptop = [
        { name: "Hunter x Hunter", episodes: 148, watched: 148, status: "Completed" },
        { name: "Other", episodes: 10, watched: 0, status: "Watching" },
        { name: "Hunter x Hunter", episodes: 62, watched: 62, status: "Completed" }
    ];
    const phone = [
        { name: "hunter x hunter", episodes: 62, watched: 62, status: "Completed" },
        { name: "Hunter x Hunter ", episodes: 148, watched: 148, status: "Completed" },
        { name: "Other", episodes: 10, watched: 0, status: "Watching" }
    ];
    migrateData(laptop);
    migrateData(phone);

    // the 62-episode one is "#1" (base id) everywhere, the 148-episode one is "#2"
    assert.equal(laptop[2].id, "m:series:hunter x hunter");
    assert.equal(laptop[0].id, "m:series:hunter x hunter#2");
    assert.equal(phone[0].id, "m:series:hunter x hunter");
    assert.equal(phone[1].id, "m:series:hunter x hunter#2");
});

test("Series and Movie with the same name get different ids", function () {
    const list = [
        { name: "Jujutsu Kaisen 0", episodes: 1, watched: 1, status: "Completed", type: "Movie" },
        { name: "Jujutsu Kaisen 0", episodes: 24, watched: 0, status: "Watching" }
    ];
    migrateData(list);
    assert.equal(list[0].id, "m:movie:jujutsu kaisen 0");
    assert.equal(list[1].id, "m:series:jujutsu kaisen 0");
});

test("ids stay the same when migration runs again (refresh)", function () {
    const list = [{ name: "Death Note", episodes: 37, watched: 37, status: "Completed" }];
    migrateData(list);
    const first = idsByName(list);
    migrateData(list);
    assert.deepEqual(idsByName(list), first);
});
