// Run with:  node --test tests/
//
// Proves the stat tiles (Anime / Episodes / Hours) are computed from the
// FULL list, not from whatever the Library's tabs/search currently show —
// in particular that Watching anime still count even when the Library's
// "All" tab hides their grouped section (see renderLibrary in index.html).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const AnimeSync = require("../public/sync-core.js");

function anime(id, fields) {
    return Object.assign({
        id: id, name: id, type: "Series", episodes: 10, watched: 0, status: "Watching",
        updatedAt: 1, sortKey: 1, poster: "p.jpg", minutesPerEpisode: 24, genres: ["Action"]
    }, fields);
}

// Loads the real app page into jsdom and runs its actual <script> (not a
// reimplementation), with network calls short-circuited so nothing hits the
// internet: no sync passphrase (syncNow returns immediately) and every test
// anime already has poster/minutesPerEpisode/genres (loadAnimeInfo sees
// nothing missing, so it never calls AniList either).
function loadApp(animeList) {
    let html = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
    html = html.replace(/<style>[\s\S]*?<\/style>/, "");   // CSS is irrelevant here; some of it trips up jsdom's parser
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
    const withoutSrc = scripts.filter(function (m) { return !/<script\b[^>]*\bsrc=/.test(m[0]); });
    const inlineScript = withoutSrc[withoutSrc.length - 1];   // the big app script, not the tiny head theme-preload one
    // Strip BOTH script tags — the external sync-core.js one (we inject AnimeSync
    // directly instead, so there's no pending fetch) and the inline one (we
    // re-add it ourselves below, after AnimeSync already exists on window).
    let htmlWithoutScripts = html.replace(inlineScript[0], "");
    htmlWithoutScripts = htmlWithoutScripts.replace(/<script\b[^>]*\bsrc="sync-core\.js"[^>]*>\s*<\/script>/, "");

    const dom = new JSDOM(htmlWithoutScripts, { runScripts: "dangerously", url: "https://example.test/" });
    dom.window.AnimeSync = AnimeSync;
    dom.window.localStorage.setItem("animeList", JSON.stringify(animeList));
    dom.window.localStorage.setItem("deletedItems", JSON.stringify({}));

    const scriptEl = dom.window.document.createElement("script");
    scriptEl.textContent = inlineScript[1];
    dom.window.document.body.appendChild(scriptEl);   // executes synchronously

    return dom;
}

function tileText(dom, n) {
    return dom.window.document.querySelector("#stats .stat:nth-child(" + n + ") .stat-num").textContent;
}

test("stat tiles use the full list, unaffected by Library tab or search", function () {
    const list = [
        anime("w1", { status: "Watching", episodes: 24, watched: 10, minutesPerEpisode: 24 }),   // 240 min
        anime("w2", { status: "Watching", episodes: 50, watched: 20, minutesPerEpisode: 24 }),   // 480 min
        anime("c1", { status: "Completed", episodes: 12, watched: 12, minutesPerEpisode: 24 }),  // 288 min
        anime("p1", { status: "Plan to Watch", episodes: 12, watched: 0, minutesPerEpisode: 24 }), // 0 min
        anime("m1", { status: "Completed", type: "Movie", episodes: 1, watched: 1, minutesPerEpisode: 100 }) // 100 min
    ];
    // Expected (every item, including Watching): series = w1,w2,c1,p1 = 4 anime, 42 episodes watched.
    // Hours = floor((240+480+288+0+100)/60) = floor(1108/60) = 18h.
    const expectedAnime = "4";
    const expectedEpisodes = "42";
    const expectedHours = "18h";

    const dom = loadApp(list);

    assert.equal(tileText(dom, 1), expectedAnime);
    assert.equal(tileText(dom, 2), expectedEpisodes);
    assert.equal(tileText(dom, 3), expectedHours);

    // Switch to the "All" tab explicitly (where the Watching group is hidden
    // in the Library) — stats must not change.
    dom.window.eval("currentFilter = 'All'; searchText = ''; renderList();");
    assert.equal(tileText(dom, 1), expectedAnime);
    assert.equal(tileText(dom, 2), expectedEpisodes);
    assert.equal(tileText(dom, 3), expectedHours);

    // Switch to the "Completed" tab — stats still must not change.
    dom.window.eval("currentFilter = 'Completed'; renderList();");
    assert.equal(tileText(dom, 1), expectedAnime);
    assert.equal(tileText(dom, 2), expectedEpisodes);
    assert.equal(tileText(dom, 3), expectedHours);

    // Type a search that matches nothing — stats still must not change.
    dom.window.eval("currentFilter = 'All'; searchText = 'zzz-no-match'; renderList();");
    assert.equal(tileText(dom, 1), expectedAnime);
    assert.equal(tileText(dom, 2), expectedEpisodes);
    assert.equal(tileText(dom, 3), expectedHours);

    dom.window.close();
});
