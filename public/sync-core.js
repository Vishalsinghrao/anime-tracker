/*
 * sync-core.js — shared logic for the anime tracker.
 *
 * This ONE file is used in three places, so the rules are always identical:
 *   1. the browser / Android app   (loaded with <script src="sync-core.js">)
 *   2. the Netlify Function        (netlify/lib/sync-handler.mjs imports it)
 *   3. the tests                   (tests/*.test.js)
 *
 * No secrets in here — this file is public.
 */
(function () {
    "use strict";

    /* ---------- Names & types ---------- */

    // Makes small differences in typing disappear, so laptop and phone
    // build the same id for the same anime:
    //   "  Death   Note " -> "death note"
    //   "I’m Quitting Heroing" (curly ’ from a phone keyboard) -> "i'm quitting heroing"
    function normalizeName(name) {
        return String(name)
            .normalize("NFKC")                 // full-width / odd unicode -> normal letters
            .replace(/[‘’`´]/g, "'")   // curly quotes & backticks -> '
            .replace(/[–—]/g, "-")   // long dashes -> -
            .replace(/\s+/g, " ")              // many spaces -> one space
            .trim()
            .toLowerCase();
    }

    function getType(anime) {
        if (anime.type === "Movie") {
            return "Movie";
        }
        return "Series";
    }

    /* ---------- One-time migration ---------- */

    // Id for anime made before sync existed: built from type + name, e.g.
    // "m:series:death note". Every device computes the same id by itself.
    function migrationBaseId(anime) {
        return "m:" + getType(anime).toLowerCase() + ":" + normalizeName(anime.name);
    }

    // Fills in id / updatedAt / sortKey where they are missing. Never overwrites.
    //   updatedAt = 0      -> "not edited since migration"
    //   sortKey   = index  -> the order you see today stays the same
    //
    // Same name + type twice in one list? Then they share a base id, and get
    // "#2", "#3"... To give them the SAME suffix on every device, even when the
    // lists are in a different order, they are numbered by total episodes
    // (smallest first) instead of by their position in the list.
    function migrateData(list) {
        const usedIds = new Set();
        const groups = new Map();   // baseId -> anime without an id

        list.forEach(function (anime) {
            if (anime.id !== undefined) {
                usedIds.add(anime.id);
            }
        });

        list.forEach(function (anime, index) {
            if (anime.updatedAt === undefined) {
                anime.updatedAt = 0;
            }
            if (anime.sortKey === undefined) {
                anime.sortKey = index;
            }
            if (anime.id === undefined) {
                const baseId = migrationBaseId(anime);
                if (!groups.has(baseId)) {
                    groups.set(baseId, []);
                }
                groups.get(baseId).push(anime);
            }
        });

        groups.forEach(function (group, baseId) {
            group.sort(function (a, b) {
                return (Number(a.episodes) || 0) - (Number(b.episodes) || 0);
            });

            group.forEach(function (anime) {
                let id = baseId;
                let number = 2;
                while (usedIds.has(id)) {
                    id = baseId + "#" + number;
                    number = number + 1;
                }
                usedIds.add(id);
                anime.id = id;
            });
        });

        return list;
    }

    /* ---------- Export for browser and Node ---------- */

    const api = {
        normalizeName: normalizeName,
        getType: getType,
        migrateData: migrateData
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;          // Node (server + tests)
    } else {
        window.AnimeSync = api;        // browser
    }
})();
