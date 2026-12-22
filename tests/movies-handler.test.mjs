// Run with:  node --test tests/
// TMDB is faked. The keys here are made-up strings.
import test from "node:test";
import assert from "node:assert/strict";
import { handleMovies } from "../netlify/lib/movies-handler.mjs";
import { handleSync, MAX_WRONG_PER_DAY } from "../netlify/lib/sync-handler.mjs";
import { fakeStore } from "./helpers/fake-store.mjs";

const PASS = "test only";
const KEY = "fake-tmdb-key";
const NOW = Date.parse("2026-12-23T10:00:00Z");

function request(query, pass = PASS) {
    return new Request("http://localhost/api/movies?" + query, {
        headers: pass === null ? {} : { "X-Sync-Passphrase": encodeURIComponent(pass) }
    });
}

function options(more) {
    return Object.assign({ store: fakeStore(), passphrase: PASS, apiKey: KEY, now: NOW }, more);
}

function tmdb(seen) {
    return async function (url, init) {
        seen.push({ url: url, headers: init.headers });
        const body = url.includes("/search/movie")
            ? { results: [{ id: 1, title: "Mock", release_date: "2001-02-03", poster_path: "/a.jpg", vote_average: 6.84 }] }
            : { title: "Mock", release_date: "2001-02-03", poster_path: null, runtime: 99, genres: [{ id: 1, name: "Drama" }] };
        return new Response(JSON.stringify(body), { status: 200 });
    };
}

test("no passphrase or a wrong one: refused and TMDB is never called", async function () {
    const seen = [];
    for (const pass of [null, "guess"]) {
        const res = await handleMovies(request("q=x", pass), options({ fetch: tmdb(seen) }));
        assert.equal(res.status, 401);
    }
    assert.equal(seen.length, 0);
});

test("no TMDB key -> 503", async function () {
    const res = await handleMovies(request("q=x"), options({ apiKey: undefined }));
    assert.equal(res.status, 503);
});

test("search and details return only what the app needs, never the key", async function () {
    const seen = [];
    const search = await (await handleMovies(request("q=Mock"), options({ fetch: tmdb(seen) }))).json();
    assert.deepEqual(search.results, [{ id: 1, title: "Mock", year: "2001", poster: "https://image.tmdb.org/t/p/w342/a.jpg", score: 68 }]);
    const details = await (await handleMovies(request("id=1"), options({ fetch: tmdb(seen) }))).json();
    assert.equal(details.minutes, 99);
    assert.deepEqual(details.genres, ["Drama"]);
    assert.doesNotMatch(JSON.stringify([search, details]), new RegExp(KEY));
    assert.equal(new URL(seen[0].url).searchParams.get("api_key"), KEY);
});

test("a long read access token is sent as a header, not in the address", async function () {
    const seen = [];
    const token = "fake.".repeat(12);
    await handleMovies(request("q=Mock"), options({ apiKey: token, fetch: tmdb(seen) }));
    assert.equal(seen[0].headers.Authorization, "Bearer " + token);
    assert.doesNotMatch(seen[0].url, /fake/);
});

test("TMDB failing or a strange id gives a plain error", async function () {
    const broken = async function () { throw new Error("boom " + KEY); };
    const failed = await handleMovies(request("q=x"), options({ fetch: broken }));
    assert.equal(failed.status, 502);
    assert.doesNotMatch(await failed.text(), new RegExp(KEY));
    const odd = await handleMovies(request("id=../account"), options({ fetch: tmdb([]) }));
    assert.equal(odd.status, 400);
});

test("wrong guesses here count towards the same lockout as sync", async function () {
    const store = fakeStore();
    for (let i = 0; i < MAX_WRONG_PER_DAY; i++) {
        await handleMovies(request("q=x", "guess " + i), options({ store }));
    }
    const res = await handleSync(new Request("http://localhost/api/sync", {
        headers: { "X-Sync-Passphrase": encodeURIComponent(PASS) }
    }), { store, passphrase: PASS, now: NOW });
    assert.equal(res.status, 429);
});
