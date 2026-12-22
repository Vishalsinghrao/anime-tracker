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

    /* ---------- Merge ---------- */

    // AniList info. A background fetch fills these WITHOUT changing updatedAt,
    // so the merge copies them over when the winning copy doesn't have them.
    const META_FIELDS = ["poster", "banner", "color", "genres", "score", "minutesPerEpisode"];

    // Things you typed on an anime (wishlist note, where to watch). A copy that
    // never had the field takes it from the other one; clearing a box saves ""
    // (not "missing"), so a cleared note stays cleared.
    const TYPED_FIELDS = ["note", "where"];

    function isMissing(value) {
        return value === undefined
            || value === null
            || (Array.isArray(value) && value.length === 0);
    }

    function timeOf(anime) {
        return Number(anime.updatedAt) || 0;
    }

    function sameTitle(a, b) {
        return normalizeName(a.name) === normalizeName(b.name) && getType(a) === getType(b);
    }

    // watchDates = { "YYYY-MM-DD": episodesWatchedThatDay }. Combined by taking
    // the MAX count per date from both copies, so history is never lost even
    // when that copy's other fields lose on updatedAt.
    function mergeWatchDates(a, b) {
        const result = Object.assign({}, a || {});
        Object.keys(b || {}).forEach(function (day) {
            const value = Number(b[day]) || 0;
            if (result[day] === undefined || value > result[day]) {
                result[day] = value;
            }
        });
        return result;
    }

    // Two copies of the SAME anime (same id) -> one copy.
    //
    // RULE: the copy with the newer updatedAt wins.
    // TIE-BREAK: if both have the same updatedAt (e.g. both 0 right after
    // migration), the SERVER copy wins. The server and the browser both use
    // this exact rule, so the result never flip-flops between devices.
    function mergeItem(serverItem, localItem) {
        let winner = serverItem;
        let loser = localItem;
        if (timeOf(localItem) > timeOf(serverItem)) {
            winner = localItem;
            loser = serverItem;
        }

        const result = Object.assign({}, winner);

        // Fill in AniList info the winner is missing, but only if it's still
        // the same title. (After a rename the old poster belongs to the old
        // name; the app fetches a fresh one instead.)
        if (sameTitle(winner, loser)) {
            META_FIELDS.concat(TYPED_FIELDS).forEach(function (field) {
                if (isMissing(result[field]) && !isMissing(loser[field])) {
                    result[field] = loser[field];
                }
            });

            // A wishlist anime can start with 0 episodes (not known yet).
            if (result.episodes === 0 && loser.episodes > 0) {
                result.episodes = loser.episodes;
            }
        }

        if (winner.watchDates || loser.watchDates) {
            result.watchDates = mergeWatchDates(winner.watchDates, loser.watchDates);
        }

        return result;
    }

    // Two "deleted" maps { id: deletedAt } -> one map, keeping the newest time.
    function mergeDeleted(serverDeleted, localDeleted) {
        const result = Object.assign({}, serverDeleted || {});
        Object.keys(localDeleted || {}).forEach(function (id) {
            const time = Number(localDeleted[id]) || 0;
            if (result[id] === undefined || time > result[id]) {
                result[id] = time;
            }
        });
        return result;
    }

    // THE merge. Used on the server (stored data + incoming upload) and in
    // the browser (server's reply + whatever changed locally meanwhile).
    //   serverData / localData = { items: [anime...], deleted: { id: time } }
    //
    // 1. Merge, never replace: an anime present on only one side is kept.
    // 2. Same id on both sides -> mergeItem (newer wins, tie -> server).
    // 3. Tombstones: if deletedAt >= the anime's updatedAt, it stays deleted.
    //    If someone edited it AFTER the delete, the edit wins and it comes back.
    // 4. Result is sorted by sortKey (ties by id, so every device agrees).
    function mergeData(serverData, localData) {
        const serverItems = (serverData && serverData.items) || [];
        const localItems = (localData && localData.items) || [];
        const deleted = mergeDeleted(serverData && serverData.deleted, localData && localData.deleted);

        const byId = new Map();

        serverItems.forEach(function (item) {
            if (item && item.id !== undefined) {
                byId.set(item.id, item);
            }
        });

        localItems.forEach(function (item) {
            if (!item || item.id === undefined) {
                return;
            }
            const serverItem = byId.get(item.id);
            if (serverItem === undefined) {
                byId.set(item.id, item);
            } else {
                byId.set(item.id, mergeItem(serverItem, item));
            }
        });

        const items = [];
        byId.forEach(function (item, id) {
            const deletedAt = deleted[id];
            if (deletedAt !== undefined && deletedAt >= timeOf(item)) {
                return;   // stays deleted
            }
            items.push(item);
        });

        items.sort(compareOrder);

        return { items: items, deleted: deleted };
    }

    function compareOrder(a, b) {
        const diff = (Number(a.sortKey) || 0) - (Number(b.sortKey) || 0);
        if (diff !== 0) {
            return diff;
        }
        return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
    }

    /* ---------- Export for browser and Node ---------- */

    const api = {
        normalizeName: normalizeName,
        getType: getType,
        migrateData: migrateData,
        mergeItem: mergeItem,
        mergeDeleted: mergeDeleted,
        mergeWatchDates: mergeWatchDates,
        mergeData: mergeData,
        compareOrder: compareOrder
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;          // Node (server + tests)
    } else {
        window.AnimeSync = api;        // browser
    }
})();
