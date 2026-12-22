// Run with:  node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers/load-app.js");

const ANIME = {
    id: "a1", name: "Star Anime", type: "Series", episodes: 10, watched: 10, status: "Completed",
    updatedAt: 1, sortKey: 1, poster: null, minutesPerEpisode: 24, genres: []
};
const SERIES = {
    id: "s1", kind: "series", name: "Star Series", status: "Completed", seasons: [4], episodes: 4, watched: 4,
    minutesPerEpisode: 60, updatedAt: 1, sortKey: 1, poster: null, genres: []
};
const FILM = {
    id: "f1", kind: "movie", name: "Star Film", status: "Completed", minutes: 120, watchedDate: "2026-01-01",
    updatedAt: 1, sortKey: 1, poster: null, genres: []
};

function open(type, media) {
    const dom = loadApp({
        storage: { animeList: JSON.stringify([ANIME]), mediaList: JSON.stringify(media), lastType: type }
    });
    const window = dom.window;
    return {
        window: window,
        document: window.document,
        search: function (text) {
            const input = window.document.querySelector("#search-input");
            input.value = text;
            input.dispatchEvent(new window.Event("input"));
        },
        text: function (selector) {
            return window.document.querySelector(selector).textContent.replace(/\s+/g, " ").trim();
        }
    };
}

["anime", "series", "movies"].forEach(function (type) {
    test("search from " + type + " finds all three", function () {
        const app = open(type, [SERIES, FILM]);
        app.search("star");
        const found = app.text("#library");
        ["Star Anime", "Star Series", "Star Film"].forEach(function (name) {
            assert.equal(found.split(name).length - 1, 1, name + " appears once");
        });
        app.search("");
        assert.equal(app.text("#elsewhere"), "");
        app.window.close();
    });
});

test("a result from another type opens its own edit box", function () {
    const app = open("movies", [SERIES, FILM]);
    app.search("star");
    app.document.querySelector('#elsewhere [data-id="s1"]').click();
    assert.equal(app.document.querySelector("#media-name").value, "Star Series");
    app.window.eval("closeMediaEdit()");
    Array.from(app.document.querySelectorAll("#elsewhere .shelf-item"))
        .find(function (item) { return item.textContent.includes("Star Anime"); }).click();
    assert.equal(app.document.querySelector("#edit-name").value, "Star Anime");
    app.window.close();
});

test("stat tiles follow the type; one line adds up all three", function () {
    // anime 240 min, series 240 min, movie 120 min = 10h
    const app = open("anime", [SERIES, FILM]);
    assert.equal(app.text("#stats .stat:nth-child(3) .stat-num"), "4h");
    assert.match(app.text("#all-total"), /together: 10h watched/);
    app.window.eval("setType('movies')");
    assert.equal(app.text("#stats .stat:nth-child(3) .stat-num"), "2h");
    assert.match(app.text("#all-total"), /10h/);
    app.window.close();
});

test("with only anime, the anime page has no extra line and the old search hint", function () {
    const app = open("anime", []);
    assert.equal(app.document.querySelector("#all-total").hidden, true);
    assert.equal(app.document.querySelector("#search-input").placeholder, "🔍  Search your anime...");
    assert.equal(app.document.querySelector("#credit").hidden, true);
    app.window.close();
});
