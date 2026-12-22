/*
 * media-core.js — the rules for Series and Movies, with no screen code in it,
 * so the browser and the tests share it (like sync-core.js).
 *
 * Series and movies are NOT stored with the anime. They live in their own
 * localStorage keys and their own server blob, so an older copy of the app
 * (which only knows "animeList") can never read, change or wipe them.
 *
 * No secrets in here — this file is public.
 */
(function () {
    "use strict";

    const DEFAULT_SERIES_MINUTES = 45;
    const DEFAULT_FILM_MINUTES = 120;

    /* ---------- Seasons ---------- */

    // "10, 10, 8" -> [10, 10, 8].  Empty text -> [].  Anything else -> null.
    function parseSeasons(text) {
        const trimmed = String(text).trim().replace(/[,\s]+$/, "");
        if (trimmed === "") {
            return [];
        }
        const counts = trimmed.split(/[,\s]+/).map(Number);
        const good = counts.every(function (n) {
            return Number.isInteger(n) && n > 0 && n <= 5000;
        });
        return good ? counts : null;
    }

    function totalEpisodes(seasons) {
        return (seasons || []).reduce(function (sum, n) { return sum + n; }, 0);
    }

    // How far you are, after watching `watched` episodes in order:
    // [10, 8] and 10 -> season 1 episode 10;  11 -> season 2 episode 1.
    // Nothing watched yet -> season 1 episode 0.
    function positionOf(seasons, watched) {
        let left = watched;
        const list = seasons || [];
        for (let i = 0; i < list.length; i++) {
            if (left <= list[i] || i === list.length - 1) {
                return { season: i + 1, episode: left };
            }
            left = left - list[i];
        }
        return { season: 1, episode: watched };
    }

    // The other way round. Returns null if that season/episode doesn't exist.
    function watchedUpTo(seasons, season, episode) {
        if (!Number.isInteger(season) || !Number.isInteger(episode)) {
            return null;
        }
        if (season < 1 || season > seasons.length || episode < 0 || episode > seasons[season - 1]) {
            return null;
        }
        return totalEpisodes(seasons.slice(0, season - 1)) + episode;
    }

    // TVmaze's episode list -> episodes per season. Only episodes that have
    // already aired count, so "left to watch" never includes future ones.
    function seasonsFromEpisodes(episodes, now) {
        const counts = new Map();
        (episodes || []).forEach(function (ep) {
            const aired = ep.airstamp ? Date.parse(ep.airstamp) : Date.parse(ep.airdate);
            if (!Number.isFinite(aired) || aired > now || !ep.number) {
                return;
            }
            counts.set(ep.season, (counts.get(ep.season) || 0) + 1);
        });
        return Array.from(counts.keys())
            .sort(function (a, b) { return a - b; })
            .map(function (season) { return counts.get(season); });
    }

    /* ---------- Time & stats ---------- */

    function isFilm(item) {
        return item.kind === "movie";
    }

    function minutesEach(item) {
        if (isFilm(item)) {
            return Number(item.minutes) || DEFAULT_FILM_MINUTES;
        }
        return Number(item.minutesPerEpisode) || DEFAULT_SERIES_MINUTES;
    }

    function totalMinutes(item) {
        if (isFilm(item)) {
            return minutesEach(item);
        }
        return (Number(item.episodes) || 0) * minutesEach(item);
    }

    function watchedMinutes(item) {
        if (isFilm(item)) {
            return item.status === "Completed" ? minutesEach(item) : 0;
        }
        return (Number(item.watched) || 0) * minutesEach(item);
    }

    function sumWatchedMinutes(list) {
        return list.reduce(function (sum, item) { return sum + watchedMinutes(item); }, 0);
    }

    /* ---------- Pick for me ---------- */

    // One random entry. Doesn't give the same one twice in a row (unless it
    // is the only one). `random` is passed in so tests are repeatable.
    function pickRandom(list, previousId, random) {
        let choices = list.filter(function (item) { return item.id !== previousId; });
        if (choices.length === 0) {
            choices = list;
        }
        if (choices.length === 0) {
            return null;
        }
        const roll = (random || Math.random)();
        return choices[Math.min(Math.floor(roll * choices.length), choices.length - 1)];
    }

    const api = {
        DEFAULT_SERIES_MINUTES: DEFAULT_SERIES_MINUTES,
        DEFAULT_FILM_MINUTES: DEFAULT_FILM_MINUTES,
        parseSeasons: parseSeasons,
        totalEpisodes: totalEpisodes,
        positionOf: positionOf,
        watchedUpTo: watchedUpTo,
        seasonsFromEpisodes: seasonsFromEpisodes,
        isFilm: isFilm,
        minutesEach: minutesEach,
        totalMinutes: totalMinutes,
        watchedMinutes: watchedMinutes,
        sumWatchedMinutes: sumWatchedMinutes,
        pickRandom: pickRandom
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    } else {
        window.MediaCore = api;
    }
})();
