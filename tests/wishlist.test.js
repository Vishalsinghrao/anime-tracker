// Run with:  node --test tests/
// The Plan to Watch lists, quick add and "Pick for me". Sample data only.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers/load-app.js");
const core = require("../public/media-core.js");

const WATCHING = {
    id: "a1", name: "Watched Now", type: "Series", episodes: 10, watched: 5, status: "Watching",
    updatedAt: 1, sortKey: 1, poster: null, minutesPerEpisode: 24, genres: ["Action"]
};
const PLANNED_FILM = {
    id: "a2", name: "Planned Anime Film", type: "Movie", episodes: 1, watched: 0, status: "Plan to Watch",
    updatedAt: 1, sortKey: 2, poster: null, minutesPerEpisode: 100, genres: []
};

function open(type, storage, fetch) {
    const dom = loadApp({
        storage: Object.assign({ animeList: JSON.stringify([WATCHING]), lastType: type }, storage),
        fetch: fetch
    });
    const document = dom.window.document;
    return {
        dom: dom,
        window: dom.window,
        document: document,
        planTab: function () { dom.window.eval("currentFilter = 'Plan to Watch'; renderList()"); },
        add: function (name, note, where) {
            document.querySelector("#wish-name").value = name;
            document.querySelector("#wish-note").value = note || "";
            document.querySelector("#wish-where").value = where || "";
            document.querySelector("#wish-add-btn").click();
        },
        list: function (key) { return JSON.parse(dom.window.localStorage.getItem(key)); },
        text: function (selector) { return document.querySelector(selector).textContent.replace(/\s+/g, " ").trim(); }
    };
}

test("pick: random, but not the same one twice in a row", function () {
    const list = [{ id: "1" }, { id: "2" }, { id: "3" }];
    assert.equal(core.pickRandom(list, null, function () { return 0; }).id, "1");
    assert.equal(core.pickRandom(list, "1", function () { return 0; }).id, "2");
    assert.equal(core.pickRandom(list, "1", function () { return 0.999; }).id, "3");
    assert.equal(core.pickRandom([list[0]], "1", Math.random).id, "1");
    assert.equal(core.pickRandom([], null, Math.random), null);
});

test("the quick add shows only on the Plan tab", function () {
    const app = open("anime", {});
    assert.equal(app.document.querySelector("#wishlist").hidden, true);
    app.planTab();
    assert.equal(app.document.querySelector("#wishlist").hidden, false);
    assert.equal(app.document.querySelector("#pick-btn").disabled, true);
    app.window.close();
});

test("anime quick add with note and place, offline", function () {
    const app = open("anime", {});
    app.planTab();
    app.add("Unknown Show", "Harsh told me", "Crunchyroll");

    const anime = app.list("animeList")[1];
    assert.deepEqual(
        [anime.name, anime.status, anime.episodes, anime.watched, anime.note, anime.where],
        ["Unknown Show", "Plan to Watch", 0, 0, "Harsh told me", "Crunchyroll"]
    );
    assert.match(app.text("#anime-list"), /Unknown Show.*Episodes not known yet.*Harsh told me.*Crunchyroll/);
    assert.doesNotMatch(app.text("#anime-list"), /NaN|\+1/);

    // saving it again with no episode count keeps it on the wishlist
    app.window.eval("openEdit(1); saveEdit()");
    assert.equal(app.list("animeList")[1].status, "Plan to Watch");

    // starting it asks for the episodes first
    app.window.eval("pickForMe(); startPicked()");
    assert.equal(app.list("animeList")[1].status, "Plan to Watch");
    assert.equal(app.document.querySelector("#edit-dialog").open, true);
    app.window.close();
});

test("saving an anime that never had a note does not add one", function () {
    const app = open("anime", {});
    app.window.eval("openEdit(0); saveEdit()");
    const anime = app.list("animeList")[0];
    assert.equal("note" in anime, false);
    assert.equal("where" in anime, false);
    app.window.close();
});

test("a planned anime movie is part of the anime wishlist", function () {
    const app = open("anime", { animeList: JSON.stringify([WATCHING, PLANNED_FILM]) });
    app.planTab();
    assert.match(app.text("#anime-list"), /Planned Anime Film/);
    app.window.eval("pickForMe()");
    assert.match(app.text("#pick-body"), /Planned Anime Film/);
    app.window.close();
});

test("each type has its own list and Pick for me only uses that one", function () {
    const app = open("series", {});
    app.planTab();
    app.add("Wished Series", "Priya said so");
    app.window.eval("setType('movies')");
    app.planTab();
    app.add("Wished Film", "", "In cinemas");

    const media = app.list("mediaList");
    assert.deepEqual(media.map(function (i) { return [i.kind, i.name, i.status]; }),
        [["series", "Wished Series", "Plan to Watch"], ["movie", "Wished Film", "Plan to Watch"]]);

    for (let i = 0; i < 5; i++) {
        app.window.eval("pickForMe()");
        assert.equal(app.text("#pick-body h2"), "Wished Film");
    }
    app.window.eval("startPicked()");
    assert.equal(app.list("mediaList")[1].status, "Completed");
    app.window.close();
});

test("starting a picked series moves it to Continue Watching", function () {
    const series = {
        id: "s1", kind: "series", name: "Ready Series", status: "Plan to Watch", seasons: [8], episodes: 8,
        watched: 0, updatedAt: 1, sortKey: 1, poster: null, genres: []
    };
    const app = open("series", { mediaList: JSON.stringify([series]) });
    app.window.eval("pickForMe(); startPicked()");
    assert.equal(app.list("mediaList")[0].status, "Watching");
    assert.match(app.text("#continue-section"), /Ready Series/);
    app.window.close();
});

test("an anime added by title gets its episode count from AniList", async function () {
    const app = open("anime", {}, function (url) {
        if (url !== "https://graphql.anilist.co") {
            return Promise.reject(new Error("no network in tests"));
        }
        return Promise.resolve(new Response(JSON.stringify({ data: { Media: {
            episodes: 13, duration: 24, bannerImage: null, averageScore: 77, genres: ["Drama"],
            coverImage: { large: "https://example.test/p.jpg", color: null }
        } } }), { status: 200 }));
    });
    app.planTab();
    app.add("Some Anime");
    await new Promise(function (resolve) { setTimeout(resolve, 50); });
    const anime = app.list("animeList")[1];
    assert.equal(anime.episodes, 13);
    assert.equal(anime.poster, "https://example.test/p.jpg");
    app.window.close();
});

test("a picked anime movie is marked watched, not 'started'", function () {
    const app = open("anime", { animeList: JSON.stringify([WATCHING, PLANNED_FILM]) });
    app.window.eval("pickForMe()");
    assert.equal(app.text("#pick-go"), "✓ Watched it");
    app.window.eval("startPicked()");
    assert.equal(app.list("animeList").find(function (a) { return a.id === "a2"; }).status, "Completed");
    app.window.close();
});

test("quick add asks before adding something you already have", function () {
    const app = open("anime", {});
    app.window.confirm = function () { return false; };
    app.planTab();
    app.add("watched  now");
    assert.equal(app.list("animeList").length, 1);
    app.window.close();
});
