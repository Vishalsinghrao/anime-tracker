/*
 * Service worker: lets the site (and the app, which loads this same site)
 * open with no internet, showing your last-seen data.
 *
 * NETWORK-FIRST: while you're online, every load goes to the real server
 * first, so you ALWAYS see the latest version right after a deploy -- the
 * cache is just a backup copy, saved quietly in case you lose signal later.
 * Only when the network request fails does it serve that saved copy.
 *
 * (This is unrelated to your anime data, which lives in localStorage and
 * already works offline. This only affects whether the PAGE ITSELF opens
 * with no signal.)
 */
const CACHE_NAME = "anime-tracker-v2";
const CACHED_PATHS = ["/", "/index.html", "/sync-core.js", "/media-core.js", "/media.js"];

self.addEventListener("install", function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(CACHED_PATHS);
        })
    );
    self.skipWaiting();   // start using this version right away, don't wait for all tabs to close
});

self.addEventListener("activate", function (event) {
    event.waitUntil(
        caches.keys().then(function (names) {
            return Promise.all(
                names.filter(function (name) { return name !== CACHE_NAME; })
                    .map(function (name) { return caches.delete(name); })
            );
        })
    );
    self.clients.claim();
});

self.addEventListener("fetch", function (event) {
    const request = event.request;
    const url = new URL(request.url);

    // Only handle our own page/script GETs. The sync API, AniList, and any
    // non-GET request go straight to the network, untouched, as normal.
    if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
        return;
    }

    event.respondWith(
        fetch(request).then(function (response) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
                cache.put(request, copy);
            });
            return response;
        }).catch(function () {
            return caches.match(request).then(function (cached) {
                return cached || caches.match("/index.html");
            });
        })
    );
});
