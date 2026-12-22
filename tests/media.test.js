// Run with:  node --test tests/
// Series and movies. Every network answer here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers/load-app.js");
const core = require("../public/media-core.js");

/* ---------- pure rules ---------- */

test("season list typed by hand", function () {
    assert.deepEqual(core.parseSeasons("10, 10, 8"), [10, 10, 8]);
    assert.deepEqual(core.parseSeasons(" 12 "), [12]);
    assert.deepEqual(core.parseSeasons("10 8,"), [10, 8]);
    assert.deepEqual(core.parseSeasons(""), []);
    ["ten", "10, 0", "1.5", "-3", "10,,x"].forEach(function (bad) {
        assert.equal(core.parseSeasons(bad), null, bad);
    });
});

test("season and episode <-> episodes watched", function () {
    const seasons = [10, 8];
    assert.deepEqual(core.positionOf(seasons, 0), { season: 1, episode: 0 });
    assert.deepEqual(core.positionOf(seasons, 10), { season: 1, episode: 10 });
    assert.deepEqual(core.positionOf(seasons, 11), { season: 2, episode: 1 });
    assert.deepEqual(core.positionOf(seasons, 18), { season: 2, episode: 8 });
    for (let watched = 0; watched <= 18; watched++) {
        const at = core.positionOf(seasons, watched);
        assert.equal(core.watchedUpTo(seasons, at.season, at.episode), watched);
    }
    assert.equal(core.watchedUpTo(seasons, 3, 1), null);
    assert.equal(core.watchedUpTo(seasons, 2, 9), null);
});

test("only episodes that have aired are counted", function () {
    const now = Date.parse("2026-12-23T00:00:00Z");
    const episodes = [
        { season: 1, number: 1, airstamp: "2025-01-01T00:00:00Z" },
        { season: 1, number: 2, airstamp: "2025-01-08T00:00:00Z" },
        { season: 2, number: 1, airstamp: "2026-12-01T00:00:00Z" },
        { season: 2, number: 2, airstamp: "2027-02-01T00:00:00Z" },   // future
        { season: 2, number: null, airstamp: "2025-05-05T00:00:00Z" }, // a special
        { season: 3, number: 1, airdate: "" }                          // no date yet
    ];
    assert.deepEqual(core.seasonsFromEpisodes(episodes, now), [2, 1]);
});

/* ---------- the Series page ---------- */

const SERIES = {
    id: "s1", kind: "series", name: "Sample Series", status: "Watching", seasons: [2, 2], episodes: 4,
    watched: 1, minutesPerEpisode: 30, note: "", where: "", updatedAt: 1, sortKey: 1, poster: null, genres: ["Drama"]
};
const ANIME = {
    id: "a1", name: "Sample Anime", type: "Series", episodes: 10, watched: 5, status: "Watching",
    updatedAt: 1, sortKey: 1, poster: null, minutesPerEpisode: 24, genres: ["Action"]
};

function open(media, more) {
    const settings = more || {};
    const dom = loadApp({
        storage: Object.assign({
            animeList: JSON.stringify([ANIME]),
            mediaList: JSON.stringify(media),
            lastType: "series"
        }, settings.storage),
        fetch: settings.fetch
    });
    const window = dom.window;
    const document = window.document;

    return {
        dom: dom,
        window: window,
        document: document,
        click: function (selector) { document.querySelector(selector).click(); },
        type: function (selector, value) {
            const input = document.querySelector(selector);
            input.value = value;
            input.dispatchEvent(new window.Event("input", { bubbles: true }));
        },
        set: function (selector, value) { document.querySelector(selector).value = value; },
        text: function (selector) { return document.querySelector(selector).textContent.replace(/\s+/g, " ").trim(); },
        media: function () { return JSON.parse(window.localStorage.getItem("mediaList")); },
        anime: function () { return window.localStorage.getItem("animeList"); },
        close: function () { window.close(); }
    };
}

function pause(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

test("the app opens on the type used last, and remembers a switch", function () {
    const app = open([SERIES], { storage: { lastType: "series" } });
    assert.equal(app.text("#type-switch .active"), "Series");
    assert.match(app.text("#anime-list, #continue-section"), /Sample Series/);
    assert.doesNotMatch(app.document.body.textContent, /Sample Anime/);

    app.click('#type-switch [data-type="anime"]');
    assert.equal(app.window.localStorage.getItem("lastType"), "anime");
    assert.match(app.text("#continue-section"), /Sample Anime/);
    assert.equal(app.document.querySelector("#series-add").hidden, true);
    assert.equal(app.document.querySelector("#anime-add").hidden, false);
    app.close();

    const fresh = loadApp({});
    assert.equal(fresh.window.document.querySelector("#type-switch .active").textContent, "Anime");
    fresh.window.close();
});

test("+1 moves across seasons, records the date, and completes the series", function () {
    const app = open([SERIES]);
    const before = app.anime();

    app.click("#continue-section .play-btn");
    assert.match(app.text("#continue-section .info"), /^S1 E2 · 2 \/ 4 · 1h left$/);
    app.click("#continue-section .play-btn");
    assert.match(app.text("#continue-section .info"), /^S2 E1 · 3 \/ 4/);
    app.click("#continue-section .play-btn");

    const item = app.media()[0];
    assert.equal(item.watched, 4);
    assert.equal(item.status, "Completed");
    assert.equal(Object.values(item.watchDates).reduce(function (a, b) { return a + b; }), 3);
    assert.ok(item.updatedAt > 1);
    assert.match(app.text("#celebration"), /SERIES COMPLETED/);
    assert.equal(app.anime(), before);   // anime untouched
    assert.equal(app.text("#stats .stat:nth-child(2) .stat-num"), "4");
    assert.equal(app.text("#stats .stat:nth-child(3) .stat-num"), "2h");
    app.close();
});

test("edit popup: season and episode set the progress", function () {
    const app = open([SERIES]);
    app.click('#continue-section [data-action="edit"]');
    app.set("#media-season", "2");
    app.set("#media-episode", "1");
    app.set("#media-note", "Harsh told me");
    app.window.eval("saveMediaEdit()");
    assert.equal(app.media()[0].watched, 3);
    assert.equal(app.media()[0].note, "Harsh told me");

    app.window.eval("openMediaEdit('s1')");
    app.set("#media-episode", "7");          // season 2 only has 2
    app.window.eval("saveMediaEdit()");
    assert.equal(app.media()[0].watched, 3);
    app.close();
});

test("deleting a series leaves a marker so sync deletes it too", function () {
    const app = open([SERIES]);
    app.window.eval("openMediaEdit('s1'); deleteMedia()");
    assert.deepEqual(app.media(), []);
    assert.ok(JSON.parse(app.window.localStorage.getItem("mediaDeleted")).s1 > 0);
    assert.equal(app.window.localStorage.getItem("deletedItems"), "{}");
    app.close();
});

function tvmaze(url) {
    const show = {
        id: 7, name: "Mock Harbour", premiered: "2020-03-01", genres: ["Drama"], averageRuntime: 50,
        rating: { average: 8.4 }, image: { medium: "https://static.tvmaze.com/mock.jpg" }
    };
    let body;
    if (url.startsWith("https://api.tvmaze.com/search/shows?")) {
        body = [{ score: 1, show: show }];
    } else if (url === "https://api.tvmaze.com/shows/7?embed=episodes") {
        const aired = function (season, number) {
            return { season: season, number: number, airstamp: "2020-03-01T00:00:00Z" };
        };
        body = Object.assign({ _embedded: { episodes: [aired(1, 1), aired(1, 2), aired(2, 1)] } }, show);
    } else {
        return Promise.reject(new Error("unexpected " + url));
    }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

test("adding from a TVmaze suggestion fills poster, seasons and minutes", async function () {
    const app = open([], { fetch: tvmaze });
    app.type("#series-name", "Mock Har");
    await pause(500);
    app.click("#series-dropdown .search-result");
    await pause(20);
    assert.equal(app.document.querySelector("#series-seasons").value, "2, 1");

    app.set("#series-status", "Watching");
    app.click("#series-add-btn");
    const item = app.media()[0];
    assert.equal(item.name, "Mock Harbour");
    assert.deepEqual(item.seasons, [2, 1]);
    assert.equal(item.episodes, 3);
    assert.equal(item.minutesPerEpisode, 50);
    assert.equal(item.score, 84);
    assert.equal(item.poster, "https://static.tvmaze.com/mock.jpg");
    app.close();
});

test("a series can be added by hand with no internet", function () {
    const app = open([]);
    app.set("#series-name", "Hand Made Show");
    app.set("#series-seasons", "6, 6");
    app.set("#series-status", "Completed");
    app.click("#series-add-btn");
    const item = app.media()[0];
    assert.equal(item.watched, 12);
    assert.equal(item.kind, "series");
    app.close();
});

test("titles and notes are shown as text, never as HTML", function () {
    const nasty = Object.assign({}, SERIES, {
        name: '<img src=x onerror="window.hacked=1">', status: "Plan to Watch", note: "<script>1</script>",
        poster: 'https://x.test/a.jpg");alert(1)//'
    });
    const app = open([nasty]);
    assert.equal(app.document.querySelectorAll("#anime-list script, #anime-list img[onerror]").length, 0);
    assert.equal(app.text("#anime-list h3"), nasty.name);
    app.close();
});

/* ---------- Movies ---------- */

const FILM = {
    id: "f1", kind: "movie", name: "Sample Film", status: "Plan to Watch", minutes: 100, watchedDate: "",
    note: "Harsh told me", where: "Netflix", updatedAt: 1, sortKey: 1, poster: null, genres: ["Drama"]
};

test("mark a movie watched: date, minutes, hours", function () {
    const app = open([FILM], { storage: { lastType: "movies" } });
    assert.match(app.text("#anime-list"), /Harsh told me.*Netflix/);
    assert.equal(app.text("#stats .stat:nth-child(2) .stat-num"), "1");

    app.click('#anime-list [data-action="watched"]');
    const item = app.media()[0];
    assert.equal(item.status, "Completed");
    assert.equal(item.watchedDate, app.window.eval("todayIST()"));
    assert.equal(app.text("#stats .stat:nth-child(1) .stat-num"), "1");
    assert.equal(app.text("#stats .stat:nth-child(3) .stat-num"), "1h");
    assert.match(app.text("#celebration"), /MOVIE WATCHED/);
    app.close();
});

test("without sync or a TMDB key, a movie is added by hand and nothing is asked", async function () {
    let calls = 0;
    const app = open([], {
        storage: { lastType: "movies" },
        fetch: function () { calls = calls + 1; return Promise.reject(new Error("no")); }
    });
    const before = calls;
    app.type("#movie-name", "Hand Made Film");
    await pause(500);
    assert.equal(calls, before);
    assert.match(app.text("#movie-hint"), /Adding by hand works/);

    app.set("#movie-minutes", "95");
    app.set("#movie-date", "2026-03-04");
    app.click("#movie-add-btn");
    const item = app.media()[0];
    assert.deepEqual([item.name, item.minutes, item.status, item.watchedDate],
        ["Hand Made Film", 95, "Completed", "2026-03-04"]);
    app.close();
});

test("server with no TMDB key: one question, a hint, and hand entry still works", async function () {
    let asked = 0;
    const app = open([], {
        storage: { lastType: "movies", syncPassphrase: "test only" },
        fetch: function (url) {
            if (url.startsWith("/api/movies")) {
                asked = asked + 1;
                return Promise.resolve(new Response('{"error":"no-movie-key"}', { status: 503 }));
            }
            return Promise.reject(new Error("no network in tests"));
        }
    });
    app.type("#movie-name", "Some Film");
    await pause(500);
    app.type("#movie-name", "Some Film Two");
    await pause(500);
    assert.equal(asked, 1);
    assert.match(app.text("#movie-hint"), /no TMDB key/);
    app.set("#movie-status", "Plan to Watch");
    app.click("#movie-add-btn");
    assert.equal(app.media()[0].status, "Plan to Watch");
    assert.equal(app.media()[0].watchedDate, "");
    app.close();
});

test("picking a TMDB suggestion fills poster, minutes and genres", async function () {
    const app = open([], {
        storage: { lastType: "movies", syncPassphrase: "test only" },
        fetch: function (url) {
            let body;
            if (url === "/api/movies?q=Mock%20Film") {
                body = { results: [{ id: 5, title: "Mock Film", year: "2019", poster: "https://image.tmdb.org/t/p/w342/a.jpg", score: 71 }] };
            } else if (url === "/api/movies?id=5") {
                body = { title: "Mock Film", year: "2019", minutes: 111, genres: ["Comedy"], poster: "https://image.tmdb.org/t/p/w342/a.jpg", score: 71 };
            } else {
                return Promise.reject(new Error("no network in tests"));
            }
            return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
        }
    });
    app.type("#movie-name", "Mock Film");
    await pause(500);
    app.click("#movie-dropdown .search-result");
    await pause(20);
    assert.equal(app.document.querySelector("#movie-minutes").value, "111");
    app.click("#movie-add-btn");
    const item = app.media()[0];
    assert.deepEqual([item.minutes, item.genres, item.source, item.sourceId], [111, ["Comedy"], "tmdb", 5]);
    assert.match(app.text("#credit"), /not endorsed or certified by TMDB/);
    app.close();
});

test("retyping the title drops the seasons filled from another show", async function () {
    const app = open([], { fetch: tvmaze });
    app.type("#series-name", "Mock Har");
    await pause(500);
    app.click("#series-dropdown .search-result");
    await pause(20);
    app.type("#series-name", "Zz");
    assert.equal(app.document.querySelector("#series-seasons").value, "");
    app.close();
});
