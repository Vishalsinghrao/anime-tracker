// Run with:  node --test tests/
//
// Proves the stat tiles (Anime / Episodes / Hours) are computed from the
// FULL list, not from whatever the Library's tabs/search currently show —
// in particular that Watching anime still count even when the Library's
// "All" tab hides their grouped section (see renderLibrary in index.html).
const test = require("node:test");
const assert = require("node:assert/strict");
const shared = require("./helpers/load-app.js");

function anime(id, fields) {
    return Object.assign({
        id: id, name: id, type: "Series", episodes: 10, watched: 0, status: "Watching",
        updatedAt: 1, sortKey: 1, poster: "p.jpg", minutesPerEpisode: 24, genres: ["Action"]
    }, fields);
}

// Every test anime already has poster/minutesPerEpisode/genres, so nothing is
// looked up, and there is no passphrase, so nothing syncs.
function loadApp(animeList) {
    return shared.loadApp({ storage: { animeList: JSON.stringify(animeList), deletedItems: "{}" } });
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
