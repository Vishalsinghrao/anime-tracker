/*
 * media.js — the Series and Movies screens.
 *
 * Loaded before the main script in index.html. Nothing here runs on its own:
 * the main script calls these functions, and they use its variables
 * (mediaList, currentFilter...) and helpers (touch, formatTime, showToast...).
 *
 * Anything typed or downloaded goes through escapeHtml before it is put on
 * the page.
 */

const TYPE_KIND = { series: "series", movies: "movie" };   // switch position -> item.kind
const TVMAZE_URL = "https://api.tvmaze.com";

function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value).replace(/[&<>"'`]/g, function (char) {
        return "&#" + char.charCodeAt(0) + ";";
    });
}

// Only https pictures, and nothing that could break out of a style="url('…')".
function safeImage(url) {
    return typeof url === "string" && /^(https:\/\/|data:image\/)[^'"()\\\s<>]*$/.test(url) ? url : "";
}

function findMedia(id) {
    return mediaList.find(function (item) { return item.id === id; });
}

function mediaOfKind(kind) {
    return mediaList.filter(function (item) { return item.kind === kind; });
}

// Buttons carry the id in data-id, so no id is ever written into code.
function actionAttr(action, id) {
    return `data-action="${action}" data-id="${escapeHtml(id)}"`;
}

function statusLabel(item) {
    if (item.kind === "movie" && item.status === "Completed") {
        return "Watched";
    }
    return item.status;
}

function mediaPosterHtml(item, className) {
    const poster = safeImage(item.poster);
    if (poster) {
        return `<img class="${className}" src="${poster}" alt="" loading="lazy">`;
    }
    return `<div class="${className} placeholder">${escapeHtml(item.name.charAt(0))}</div>`;
}

function mediaChipsHtml(item) {
    let html = "";
    if (item.score) {
        html = html + `<span class="chip score">★ ${Number(item.score)}%</span>`;
    }
    (item.genres || []).slice(0, 3).forEach(function (genre) {
        html = html + `<span class="chip">${escapeHtml(genre)}</span>`;
    });
    return html === "" ? "" : `<div class="chips">${html}</div>`;
}

// The wishlist note and where to watch, shown while something is planned.
function wishLinesHtml(item) {
    if (item.status !== "Plan to Watch") {
        return "";
    }
    let html = "";
    if (item.note) {
        html = html + `<p class="info wish-line">📝 ${escapeHtml(item.note)}</p>`;
    }
    if (item.where) {
        html = html + `<p class="info wish-line">📺 ${escapeHtml(item.where)}</p>`;
    }
    return html;
}

function shortDate(day) {
    const date = new Date(day + "T00:00:00");
    if (Number.isNaN(date.getTime())) {
        return "";
    }
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/* ---------- Changes ---------- */

function addMediaItem(fields) {
    const item = Object.assign({
        id: makeId(),
        status: "Plan to Watch",
        note: "",
        where: "",
        poster: null,
        genres: [],
        score: null,
        sortKey: Date.now()
    }, fields);

    touch(item);
    mediaList.push(item);
    saveMedia();
    return item;
}

function hasSameName(kind, name) {
    const wanted = AnimeSync.normalizeName(name);
    return mediaOfKind(kind).some(function (item) {
        return AnimeSync.normalizeName(item.name) === wanted;
    });
}

function mediaMoveToBottom(item) {
    item.sortKey = Date.now();
    mediaList.sort(AnimeSync.compareOrder);
}

function positionText(item) {
    if (!item.episodes) {
        return "Episodes not known yet";
    }
    const at = MediaCore.positionOf(item.seasons, item.watched);
    return "Season " + at.season + " · Episode " + at.episode + " of " + item.seasons[at.season - 1];
}

function plusEpisode(id) {
    const item = findMedia(id);
    if (!item || item.watched >= item.episodes) {
        return;
    }

    item.watched = item.watched + 1;
    addWatchDate(item, 1);
    touch(item);

    if (item.status === "Plan to Watch") {
        item.status = "Watching";
    }

    const finished = item.watched === item.episodes;
    if (finished) {
        item.status = "Completed";
        mediaMoveToBottom(item);
    }

    saveMedia();
    renderList();

    if (finished) {
        celebrateMedia(item);
    } else {
        const at = MediaCore.positionOf(item.seasons, item.watched);
        const seasonDone = at.episode === item.seasons[at.season - 1] ? " · Season " + at.season + " done!" : "";
        showToast("▶ " + item.name + " · S" + at.season + " E" + at.episode + seasonDone);
        vibrate(25);
    }
}

function markFilmWatched(id) {
    const item = findMedia(id);
    if (!item || item.status === "Completed") {
        return;
    }
    item.status = "Completed";
    item.watchedDate = todayIST();
    touch(item);
    mediaMoveToBottom(item);
    saveMedia();
    renderList();
    celebrateMedia(item);
}

function celebrateMedia(item) {
    const film = item.kind === "movie";
    celebrate(
        { name: escapeHtml(item.name), poster: safeImage(item.poster) },
        {
            label: film ? "MOVIE WATCHED" : "SERIES COMPLETED",
            detail: film ? "Movie" : item.episodes + " episodes",
            minutes: MediaCore.totalMinutes(item),
            totalMinutes: MediaCore.sumWatchedMinutes(mediaOfKind(item.kind))
        }
    );
}

function allTypesMinutes() {
    return getAllWatchedMinutes() + MediaCore.sumWatchedMinutes(mediaList);
}

/* ---------- Drawing the Series / Movies page ---------- */

function renderMediaPage(kind) {
    const items = mediaOfKind(kind);
    renderMediaGreeting(kind, items);
    renderMediaStats(kind, items);
    renderMediaContinue(kind, items);
    renderMediaGenres(kind, items);
    renderMediaLibrary(kind, items);
    renderMediaTabs(kind, items);
}

function renderMediaGreeting(kind, items) {
    const hero = items.find(function (item) {
        const wanted = kind === "series" ? "Watching" : "Plan to Watch";
        return item.status === wanted;
    });

    let bgClass = "greeting-bg empty";
    let bgStyle = "";
    let buttonHtml = "";

    if (hero && safeImage(hero.poster)) {
        bgClass = "greeting-bg blurred";
        bgStyle = `background-image: url('${safeImage(hero.poster)}')`;
    }
    if (hero && kind === "series") {
        buttonHtml = `<button onclick="scrollToSection('continue-section')">Continue watching ▶</button>`;
    } else if (hero && kind === "movie") {
        buttonHtml = `<button onclick="pickForMe()">🎲 Pick for me</button>`;
    }

    document.getElementById("greeting").innerHTML = greetingHtml(bgClass, bgStyle, buttonHtml);
}

function statTileHtml(icon, number, label) {
    return `
        <div class="stat panel">
            <div class="stat-icon">${icon}</div>
            <span class="stat-num">${number}</span>
            <span class="stat-label">${label}</span>
        </div>`;
}

function renderMediaStats(kind, items) {
    const hours = Math.floor(MediaCore.sumWatchedMinutes(items) / 60);
    const hoursTile = statTileHtml("⏱", hours + "h", "≈ " + Math.floor(hours / 24) + " days");

    let html;
    if (kind === "series") {
        const episodes = items.reduce(function (sum, item) { return sum + item.watched; }, 0);
        html = statTileHtml("▶", items.length, "Series") + statTileHtml("≡", episodes, "Episodes") + hoursTile;
    } else {
        const watched = items.filter(function (item) { return item.status === "Completed"; }).length;
        const planned = items.filter(function (item) { return item.status === "Plan to Watch"; }).length;
        html = statTileHtml("✓", watched, "Watched") + statTileHtml("☆", planned, "Plan to Watch") + hoursTile;
    }

    document.getElementById("stats").innerHTML = html;
}

function renderMediaContinue(kind, items) {
    const section = document.getElementById("continue-section");
    if (kind !== "series") {
        section.innerHTML = "";
        return;
    }

    let cards = "";
    items.forEach(function (item) {
        if (item.status !== "Watching") {
            return;
        }
        const percent = item.episodes ? Math.floor(item.watched / item.episodes * 100) : 0;
        const left = MediaCore.totalMinutes(item) - MediaCore.watchedMinutes(item);
        const poster = safeImage(item.poster);
        const at = MediaCore.positionOf(item.seasons, item.watched);
        const where = item.episodes
            ? "S" + at.season + " E" + at.episode + " · " + item.watched + " / " + item.episodes + " · " + formatTime(left) + " left"
            : "Episodes not known yet";

        cards = cards + `
            <div class="continue-card panel" ${actionAttr("edit", item.id)}>
                <div class="continue-img" style="${poster ? `background-image: url('${poster}')` : ""}">${poster ? "" : escapeHtml(item.name.charAt(0))}</div>
                <div class="continue-info">
                    <h3>${escapeHtml(item.name)}</h3>
                    <p class="info">${where}</p>
                    <div class="bar"><div class="fill" style="width: ${percent}%"></div></div>
                </div>
                ${item.watched < item.episodes ? `<button class="play-btn" ${actionAttr("plus", item.id)} aria-label="Plus one episode">+1</button>` : ""}
            </div>`;
    });

    section.innerHTML = `
        <div class="section-head">
            <h2>Continue Watching</h2>
            <button class="see-all" onclick="seeAll('Watching')">See all →</button>
        </div>
        ${cards || `<p class="empty">Nothing in progress. Add something you're watching below.</p>`}`;
}

function renderMediaGenres(kind, items) {
    const slices = getGenreSlices(items, MediaCore.watchedMinutes);
    document.getElementById("genre-section").innerHTML = slices.length === 0 ? "" : `
        <div class="section-head">
            <h2>Your Stats</h2>
        </div>
        ${genreCardHtml(slices)}`;
}

function createMediaCard(item) {
    const statusClass = getStatusClass(item.status);
    const card = document.createElement("div");
    card.className = "card panel media-card " + statusClass;

    let details = "";
    let button = "";

    if (item.kind === "movie") {
        const parts = [formatTime(MediaCore.totalMinutes(item))];
        if (item.year) {
            parts.push(escapeHtml(item.year));
        }
        details = `<p class="info">🎬 Movie · ${parts.join(" · ")}</p>`;
        if (item.status === "Completed") {
            if (item.watchedDate) {
                details = details + `<p class="info">Watched ${shortDate(item.watchedDate)}</p>`;
            }
        } else {
            button = `<button class="plus-btn" ${actionAttr("watched", item.id)}>✓ Mark as watched</button>`;
        }
    } else if (item.episodes) {
        const total = MediaCore.totalMinutes(item);
        const left = total - MediaCore.watchedMinutes(item);
        const percent = Math.floor(item.watched / item.episodes * 100);
        details = `
            <p class="info">${positionText(item)} · ${MediaCore.minutesEach(item)} min each</p>
            <div class="bar"><div class="fill" style="width: ${percent}%"></div></div>
            <p class="info">${item.watched} / ${item.episodes} episodes · Total: ${formatTime(total)}${left > 0 ? " · Left: " + formatTime(left) : ""}</p>`;
        if (item.watched < item.episodes) {
            button = `<button class="plus-btn" ${actionAttr("plus", item.id)}>+1 Episode</button>`;
        }
    } else {
        details = `<p class="info">Episodes not known yet · add them with ✎</p>`;
    }

    card.innerHTML = `
        <div class="card-body">
            ${mediaPosterHtml(item, "poster")}
            <div class="card-main">
                <div class="card-top">
                    <h3>${escapeHtml(item.name)}</h3>
                    <div class="card-actions">
                        <span class="status ${statusClass}">${escapeHtml(statusLabel(item))}</span>
                        <button class="icon-btn" ${actionAttr("edit", item.id)}>✎</button>
                    </div>
                </div>
                ${mediaChipsHtml(item)}
                ${details}
                ${wishLinesHtml(item)}
                ${button}
            </div>
        </div>`;

    return card;
}

function createMediaShelfItem(item) {
    const element = document.createElement("div");
    element.className = "shelf-item media-item";
    element.dataset.action = "edit";
    element.dataset.id = item.id;

    let meta;
    if (item.kind === "movie") {
        meta = formatTime(MediaCore.totalMinutes(item));
        if (item.status === "Completed" && item.watchedDate) {
            meta = shortDate(item.watchedDate);
        }
    } else {
        const seasons = (item.seasons || []).length;
        meta = item.episodes + " eps" + (seasons > 1 ? " · " + seasons + " seasons" : "");
    }

    element.innerHTML = `
        ${mediaPosterHtml(item, "shelf-poster")}
        ${item.status === "Completed" ? `<span class="shelf-check">✓</span>` : ""}
        ${item.score ? `<span class="shelf-score">★ ${Number(item.score)}%</span>` : ""}
        <p class="shelf-name">${escapeHtml(item.name)}</p>
        <p class="shelf-meta">${meta}</p>`;

    return element;
}

function appendMediaSection(list, label, items, useGallery) {
    if (items.length === 0) {
        return false;
    }

    const title = document.createElement("h2");
    title.className = "section-title";
    title.textContent = label + " · " + items.length;
    list.appendChild(title);

    let holder = list;
    if (useGallery) {
        holder = document.createElement("div");
        holder.className = "shelf";
        list.appendChild(holder);
    }
    items.forEach(function (item) {
        holder.appendChild(useGallery ? createMediaShelfItem(item) : createMediaCard(item));
    });
    return true;
}

function mediaMatches(item, filter) {
    return filter === "All" || item.status === filter;
}

function nameMatches(item) {
    return searchText === "" || item.name.toLowerCase().includes(searchText);
}

function renderMediaLibrary(kind, items) {
    const list = document.getElementById("anime-list");
    list.innerHTML = "";

    const statuses = kind === "series" ? STATUS_ORDER : ["Plan to Watch", "Completed"];
    let anyShown = false;

    statuses.forEach(function (status) {
        // Same rule as anime: Continue Watching already shows these above.
        if (status === "Watching" && currentFilter === "All" && searchText === "") {
            return;
        }
        const group = items.filter(function (item) {
            return item.status === status && mediaMatches(item, currentFilter) && nameMatches(item);
        });
        // Watched movies: the most recent date first.
        if (kind === "movie" && status === "Completed") {
            group.sort(function (a, b) {
                return String(b.watchedDate || "").localeCompare(String(a.watchedDate || ""));
            });
        }
        const label = kind === "movie" && status === "Completed" ? "Watched" : status;
        const useGallery = status === "Completed" && completedView === "gallery";
        if (appendMediaSection(list, label, group, useGallery)) {
            anyShown = true;
        }
    });

    const shownAbove = currentFilter === "All" && searchText === ""
        && items.some(function (item) { return item.status === "Watching"; });
    if (!anyShown && !shownAbove) {
        const noun = kind === "series" ? "series" : "movies";
        list.innerHTML = `<p class="empty">No ${noun} ${items.length === 0 ? "yet" : "found"}.</p>`;
    }
}

function renderMediaTabs(kind, items) {
    const filters = kind === "series"
        ? ["All", "Watching", "Plan to Watch", "Completed"]
        : ["All", "Plan to Watch", "Completed"];

    renderTabButtons(filters.map(function (filter) {
        return {
            filter: filter,
            label: kind === "movie" && filter === "Completed" ? "Watched" : TAB_LABELS[filter],
            count: items.filter(function (item) { return mediaMatches(item, filter); }).length
        };
    }));
}

/* ---------- Edit popup ---------- */

let editingMediaId = null;

function setValue(id, value) {
    document.getElementById(id).value = value === undefined || value === null ? "" : value;
}

function readValue(id) {
    return document.getElementById(id).value.trim();
}

function openMediaEdit(id) {
    const item = findMedia(id);
    if (!item) {
        return;
    }
    editingMediaId = id;
    const film = item.kind === "movie";

    document.getElementById("media-title").textContent = film ? "Edit Movie" : "Edit Series";
    document.getElementById("media-series-fields").hidden = film;
    document.getElementById("media-film-fields").hidden = !film;

    const status = document.getElementById("media-status");
    const options = film
        ? [["Plan to Watch", "Plan to Watch"], ["Completed", "Watched"]]
        : [["Watching", "Watching"], ["Plan to Watch", "Plan to Watch"], ["Completed", "Completed"]];
    status.innerHTML = options.map(function (o) { return `<option value="${o[0]}">${o[1]}</option>`; }).join("");

    setValue("media-name", item.name);
    setValue("media-status", item.status);
    setValue("media-note", item.note);
    setValue("media-where", item.where);

    if (film) {
        setValue("media-minutes-film", item.minutes);
        setValue("media-date", item.watchedDate);
    } else {
        const at = MediaCore.positionOf(item.seasons, item.watched);
        setValue("media-seasons", (item.seasons || []).join(", "));
        setValue("media-season", at.season);
        setValue("media-episode", at.episode);
        setValue("media-minutes", item.minutesPerEpisode);
    }

    updateMediaFields();
    document.getElementById("media-dialog").showModal();
}

function updateMediaFields() {
    const item = findMedia(editingMediaId);
    const film = item && item.kind === "movie";
    const status = readValue("media-status");
    document.getElementById("media-date-label").hidden = !(film && status === "Completed");
    if (film && status === "Completed" && readValue("media-date") === "") {
        setValue("media-date", todayIST());
    }
}

function closeMediaEdit() {
    document.getElementById("media-dialog").close();
    editingMediaId = null;
}

// Minutes box: empty -> null (use the default). Returns undefined when invalid.
function readMinutes(id) {
    const text = readValue(id);
    if (text === "") {
        return null;
    }
    const minutes = parseInt(text, 10);
    return minutes > 0 ? minutes : undefined;
}

function saveMediaEdit() {
    const item = findMedia(editingMediaId);
    if (!item) {
        closeMediaEdit();
        showToast("That was deleted on another device");
        return;
    }

    const name = readValue("media-name");
    let status = readValue("media-status");
    if (name === "") {
        alert("Name can't be empty.");
        return;
    }

    const changes = { name: name, note: readValue("media-note"), where: readValue("media-where") };
    const wasCompleted = item.status === "Completed";
    let gained = 0;

    if (item.kind === "movie") {
        const minutes = readMinutes("media-minutes-film");
        if (minutes === undefined) {
            alert("Minutes must be more than 0 (or leave it empty).");
            return;
        }
        changes.minutes = minutes;
        changes.watchedDate = status === "Completed" ? readValue("media-date") : "";
    } else {
        const seasons = MediaCore.parseSeasons(readValue("media-seasons"));
        const minutes = readMinutes("media-minutes");
        if (seasons === null) {
            alert("Write the episodes of each season like this: 10, 10, 8");
            return;
        }
        if (minutes === undefined) {
            alert("Minutes must be more than 0 (or leave it empty).");
            return;
        }

        const episodes = MediaCore.totalEpisodes(seasons);
        let watched = 0;
        if (episodes === 0) {
            if (status !== "Plan to Watch") {
                alert("Add the episodes of each season first.");
                return;
            }
        } else if (status === "Completed") {
            watched = episodes;
        } else {
            watched = MediaCore.watchedUpTo(seasons,
                Number(readValue("media-season") || 1), Number(readValue("media-episode") || 0));
            if (watched === null) {
                alert("That season or episode doesn't exist. Check the numbers.");
                return;
            }
            if (watched === episodes) {
                status = "Completed";
            }
        }

        gained = watched - item.watched;
        changes.seasons = seasons;
        changes.episodes = episodes;
        changes.watched = watched;
        changes.minutesPerEpisode = minutes;
    }

    Object.assign(item, changes, { status: status });
    addWatchDate(item, gained);
    touch(item);
    if (!wasCompleted && status === "Completed") {
        mediaMoveToBottom(item);
    }

    saveMedia();
    closeMediaEdit();
    renderList();
}

function deleteMedia() {
    const item = findMedia(editingMediaId);
    if (!item) {
        closeMediaEdit();
        return;
    }
    if (!confirm(`Delete "${item.name}"? This can't be undone.`)) {
        return;
    }
    mediaDeleted[item.id] = Date.now();   // tombstone, so sync knows it was deleted
    noteUserChange();
    mediaList = mediaList.filter(function (other) { return other.id !== item.id; });
    saveMedia();
    closeMediaEdit();
    renderList();
}

// "Find poster & details": like changing an anime's poster.
async function findMediaDetails() {
    const item = findMedia(editingMediaId);
    if (!item) {
        return;
    }
    const query = prompt("Search for the right title:", item.name);
    if (!query) {
        return;
    }

    try {
        const results = await (item.kind === "movie" ? searchFilms(query) : searchSeries(query));
        if (results.length === 0) {
            alert(item.kind === "movie" && filmSearchProblem ? filmSearchProblem : "Nothing found for: " + query);
            return;
        }
        const details = await results[0].details();
        const current = findMedia(item.id);   // may have been re-synced while we waited
        if (!current) {
            return;
        }
        applyDetails(current, details, false);
        touch(current);
        saveMedia();
        closeMediaEdit();
        renderList();
        showToast("Updated from " + results[0].title);
    } catch (error) {
        console.log("Lookup failed", error);
        alert("Couldn't reach the search. Check your internet.");
    }
}

// Copies looked-up info onto an item without undoing what you typed.
// fillOnly = only fill what is still empty.
function applyDetails(item, details, fillOnly) {
    ["poster", "genres", "score", "year", "source", "sourceId", "minutes", "minutesPerEpisode"].forEach(function (key) {
        const value = details[key];
        const empty = item[key] === undefined || item[key] === null || item[key] === ""
            || (Array.isArray(item[key]) && item[key].length === 0);
        if (value !== undefined && value !== null && (!fillOnly || empty)) {
            item[key] = value;
        }
    });

    if (item.kind !== "series" || !details.seasons || details.seasons.length === 0) {
        return;
    }
    const total = MediaCore.totalEpisodes(details.seasons);
    // Never shrink below what you've watched.
    if ((fillOnly && item.episodes) || total < item.watched) {
        return;
    }
    const wasAll = item.episodes > 0 && item.watched === item.episodes;
    item.seasons = details.seasons;
    item.episodes = total;
    if (item.status === "Completed" && !wasAll) {
        item.watched = total;          // added as Completed before the count was known
    } else if (item.status === "Completed" && total > item.watched) {
        item.status = "Watching";      // a new season came out
    }
}

/* ---------- TVmaze (series; free, no key, CC BY-SA) ---------- */

async function getJson(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
        throw new Error("HTTP " + response.status);
    }
    return response.json();
}

function seriesFromShow(show) {
    const image = show.image ? String(show.image.medium || show.image.original || "") : "";
    const rating = show.rating && show.rating.average;
    return {
        poster: image ? image.replace(/^http:/, "https:") : null,
        genres: show.genres || [],
        score: rating ? Math.round(rating * 10) : null,
        year: show.premiered ? show.premiered.slice(0, 4) : "",
        minutesPerEpisode: show.averageRuntime || show.runtime || null,
        source: "tvmaze",
        sourceId: show.id
    };
}

async function seriesDetails(showId) {
    const show = await getJson(TVMAZE_URL + "/shows/" + encodeURIComponent(showId) + "?embed=episodes");
    const details = seriesFromShow(show);
    details.seasons = MediaCore.seasonsFromEpisodes(show._embedded && show._embedded.episodes, Date.now());
    return details;
}

async function searchSeries(text, signal) {
    const found = await getJson(TVMAZE_URL + "/search/shows?q=" + encodeURIComponent(text), { signal: signal });
    return found.slice(0, 6).map(function (entry) {
        const show = entry.show;
        const basic = seriesFromShow(show);
        const network = (show.network && show.network.name) || (show.webChannel && show.webChannel.name) || "";
        return {
            title: show.name,
            meta: [basic.year, network].filter(Boolean).join(" · "),
            poster: basic.poster,
            basic: basic,
            details: function () { return seriesDetails(show.id); }
        };
    });
}

const seriesInfoTried = new Set();

// Gets episode counts for series added from a suggestion before they arrived.
async function fillSeries(id) {
    const item = findMedia(id);
    if (!item || item.source !== "tvmaze" || !item.sourceId || item.episodes || seriesInfoTried.has(id)) {
        return;
    }
    seriesInfoTried.add(id);
    try {
        const details = await seriesDetails(item.sourceId);
        const current = findMedia(id);
        if (!current || current.episodes || details.seasons.length === 0) {
            return;
        }
        applyDetails(current, details, true);
        touch(current);
        saveMedia();
        renderList();
    } catch (error) {
        console.log("Series info failed for " + item.name, error);
        seriesInfoTried.delete(id);   // try again next time
    }
}

async function loadMediaInfo() {
    const missing = mediaList.filter(function (item) {
        return item.source === "tvmaze" && !item.episodes;
    });
    for (let i = 0; i < missing.length; i++) {
        await fillSeries(missing[i].id);
    }
}

/* ---------- TMDB (movies; through our own server, which holds the key) ---------- */

let filmSearchProblem = "";   // why poster search isn't available, if it isn't
let filmSearchGaveUp = false; // don't keep asking a server that can't help
let filmSearchWorks = false;

function filmProblem(message, giveUp) {
    filmSearchProblem = message;
    filmSearchGaveUp = filmSearchGaveUp || Boolean(giveUp);
    const hint = document.getElementById("movie-hint");
    hint.textContent = message;
    hint.hidden = message === "";
}

// Returns the server's answer, or null when search isn't available.
async function askMovieServer(query, signal) {
    const passphrase = getPassphrase();
    if (!passphrase) {
        filmProblem("Poster search needs sync set up on this device. Adding by hand works.");
        return null;
    }
    if (filmSearchGaveUp) {
        return null;
    }

    const response = await fetch("/api/movies?" + query, {
        headers: { "X-Sync-Passphrase": encodeURIComponent(passphrase) },
        cache: "no-store",
        signal: signal
    });

    if (response.status === 401) {
        // Same as sync: forget a wrong passphrase before it locks you out.
        localStorage.removeItem(PASS_KEY);
        setSyncState("needs-passphrase");
        filmProblem("Wrong sync passphrase. Adding by hand works.");
        return null;
    }
    if (response.status === 503 || response.status === 404) {
        filmProblem("Poster search is off (no TMDB key on the server). Adding by hand works.", true);
        return null;
    }
    if (!response.ok) {
        filmProblem("Movie search isn't answering. Adding by hand works.", response.status === 429);
        return null;
    }

    filmSearchWorks = true;
    filmProblem("");
    return response.json();
}

function filmFields(movie) {
    return {
        poster: movie.poster,
        score: movie.score,
        year: movie.year,
        genres: movie.genres,
        minutes: movie.minutes,
        source: "tmdb",
        sourceId: movie.id
    };
}

async function searchFilms(text, signal) {
    let found;
    try {
        found = await askMovieServer("q=" + encodeURIComponent(text), signal);
    } catch (error) {
        if (error.name !== "AbortError") {
            filmProblem("Couldn't reach movie search. Adding by hand works.");
        }
        throw error;
    }
    if (found === null) {
        return [];
    }
    return found.results.map(function (movie) {
        return {
            title: movie.title,
            meta: movie.year,
            poster: movie.poster,
            basic: filmFields(movie),
            details: async function () {
                const full = await askMovieServer("id=" + encodeURIComponent(movie.id));
                return full === null ? filmFields(movie) : filmFields(Object.assign({ id: movie.id }, full));
            }
        };
    });
}

/* ---------- Suggestions under a title box ---------- */

// search(text, signal) -> [{ title, meta, poster, ... }]
// Returns { picked(): the chosen suggestion (or null), clear() }.
function attachSuggest(input, box, search) {
    let timer = null;
    let abort = null;
    let results = [];
    let chosen = null;

    function hide() {
        box.classList.remove("show");
        box.innerHTML = "";
        results = [];
    }

    function show(found) {
        results = found;
        box.innerHTML = found.map(function (result, i) {
            const poster = safeImage(result.poster);
            const picture = poster
                ? `<img class="search-result-poster" src="${poster}" alt="">`
                : `<div class="search-result-poster placeholder">${escapeHtml(result.title.charAt(0))}</div>`;
            return `<div class="search-result" data-index="${i}">
                ${picture}
                <div class="search-result-info">
                    <p class="search-result-title">${escapeHtml(result.title)}</p>
                    <p class="search-result-meta">${escapeHtml(result.meta)}</p>
                </div>
            </div>`;
        }).join("");
        box.classList.toggle("show", found.length > 0);
    }

    input.addEventListener("input", function () {
        const text = input.value.trim();
        if (chosen && chosen.title !== text) {
            chosen = null;
        }
        clearTimeout(timer);
        if (abort) {
            abort.abort();
        }
        if (text.length < 3) {
            hide();
            return;
        }
        timer = setTimeout(async function () {
            abort = new AbortController();
            try {
                const found = await search(text, abort.signal);
                if (input.value.trim() === text) {
                    show(found);
                }
            } catch (error) {
                if (error.name !== "AbortError") {
                    console.log("Search failed", error);
                    hide();   // offline: adding by hand still works
                }
            }
        }, SEARCH_DEBOUNCE_MS);
    });

    box.addEventListener("mousedown", function (event) { event.preventDefault(); });
    box.addEventListener("click", function (event) {
        const row = event.target.closest(".search-result");
        if (!row) {
            return;
        }
        chosen = results[Number(row.dataset.index)];
        input.value = chosen.title;
        hide();
        if (chosen.onPick) {
            chosen.onPick();
        }
    });
    input.addEventListener("blur", function () { setTimeout(hide, 150); });
    input.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            hide();
        }
    });

    return {
        picked: function () {
            return chosen && chosen.title === input.value.trim() ? chosen : null;
        },
        clear: function () {
            clearTimeout(timer);
            chosen = null;
            input.value = "";
            hide();
        }
    };
}

/* ---------- Add forms ---------- */

let seriesSuggest = null;

function setUpSeriesAdd() {
    const seasonsInput = document.getElementById("series-seasons");
    let filledSeasons = "";   // what WE put in the box

    seriesSuggest = attachSuggest(
        document.getElementById("series-name"),
        document.getElementById("series-dropdown"),
        async function (text, signal) {
            const found = await searchSeries(text, signal);
            found.forEach(function (result) {
                // Show the season counts in the box as soon as they arrive.
                result.onPick = async function () {
                    try {
                        result.full = await result.details();
                        const free = seasonsInput.value === "" || seasonsInput.value === filledSeasons;
                        if (seriesSuggest.picked() === result && result.full.seasons.length > 0 && free) {
                            filledSeasons = result.full.seasons.join(", ");
                            seasonsInput.value = filledSeasons;
                        }
                    } catch (error) {
                        console.log("Episode lookup failed", error);
                    }
                };
            });
            return found;
        }
    );

    // A different title typed after picking one: drop the seasons we filled in.
    document.getElementById("series-name").addEventListener("input", function () {
        if (!seriesSuggest.picked() && filledSeasons !== "" && seasonsInput.value === filledSeasons) {
            seasonsInput.value = "";
            filledSeasons = "";
        }
    });

    document.getElementById("series-add-btn").addEventListener("click", function () {
        const name = readValue("series-name");
        const status = readValue("series-status");
        const seasons = MediaCore.parseSeasons(readValue("series-seasons"));
        const picked = seriesSuggest.picked();

        if (name === "") {
            showToast("Type a series name");
            return;
        }
        if (seasons === null) {
            showToast("Seasons look like this: 10, 10, 8");
            return;
        }
        if (seasons.length === 0 && !picked && status !== "Plan to Watch") {
            showToast("Add the episodes of each season");
            return;
        }
        if (hasSameName("series", name) && !confirm(`"${name}" is already in your series. Add it again?`)) {
            return;
        }

        const episodes = MediaCore.totalEpisodes(seasons);
        const info = picked ? (picked.full || picked.basic) : {};
        const item = addMediaItem(Object.assign({ minutesPerEpisode: null }, info, {
            kind: "series",
            name: name,
            status: status,
            seasons: seasons,
            episodes: episodes,
            watched: status === "Completed" ? episodes : 0
        }));

        seriesSuggest.clear();
        seasonsInput.value = "";
        renderList();
        showToast("Added " + name);
        fillSeries(item.id);
    });
}

let filmSuggest = null;

function updateFilmAdd() {
    document.getElementById("movie-date").hidden = readValue("movie-status") !== "Completed";
}

function setUpFilmAdd() {
    const minutesInput = document.getElementById("movie-minutes");
    let filledMinutes = "";   // what WE put in the box (so your own typing wins)

    filmSuggest = attachSuggest(
        document.getElementById("movie-name"),
        document.getElementById("movie-dropdown"),
        async function (text, signal) {
            const found = await searchFilms(text, signal);
            found.forEach(function (result) {
                result.onPick = async function () {
                    try {
                        result.full = await result.details();
                        const free = minutesInput.value === "" || minutesInput.value === filledMinutes;
                        if (filmSuggest.picked() === result && result.full.minutes && free) {
                            filledMinutes = String(result.full.minutes);
                            minutesInput.value = filledMinutes;
                        }
                    } catch (error) {
                        console.log("Movie lookup failed", error);
                    }
                };
            });
            return found;
        }
    );

    document.getElementById("movie-name").addEventListener("input", function () {
        if (!filmSuggest.picked() && filledMinutes !== "" && minutesInput.value === filledMinutes) {
            minutesInput.value = "";
            filledMinutes = "";
        }
    });

    setValue("movie-date", todayIST());
    updateFilmAdd();
    document.getElementById("movie-status").addEventListener("change", updateFilmAdd);

    document.getElementById("movie-add-btn").addEventListener("click", function () {
        const name = readValue("movie-name");
        const status = readValue("movie-status");
        const minutes = readMinutes("movie-minutes");
        const picked = filmSuggest.picked();

        if (name === "") {
            showToast("Type a movie name");
            return;
        }
        if (minutes === undefined) {
            showToast("Minutes must be more than 0");
            return;
        }
        if (hasSameName("movie", name) && !confirm(`"${name}" is already in your movies. Add it again?`)) {
            return;
        }

        const info = picked ? Object.assign({}, picked.full || picked.basic) : {};
        const typed = minutes !== null ? minutes : info.minutes || null;
        delete info.minutes;

        const item = addMediaItem(Object.assign(info, {
            kind: "movie",
            name: name,
            status: status,
            genres: info.genres || [],
            minutes: typed,
            watchedDate: status === "Completed" ? readValue("movie-date") || todayIST() : ""
        }));

        filmSuggest.clear();
        minutesInput.value = "";
        filledMinutes = "";
        renderList();
        showToast("Added " + name);

        // Added before the details arrived: fill them in when they do.
        if (picked && !picked.full) {
            fillFilm(item.id, picked);
        }
    });
}

async function fillFilm(id, result) {
    try {
        const details = await result.details();
        const item = findMedia(id);
        if (!item) {
            return;
        }
        applyDetails(item, details, true);
        touch(item);
        saveMedia();
        renderList();
    } catch (error) {
        console.log("Movie lookup failed", error);
    }
}

/* ---------- All three types together ---------- */

// One small line under the stat tiles. On the Anime page it only appears once
// you have a series or a movie (until then it would just repeat the tile).
function renderAllTotal() {
    const line = document.getElementById("all-total");
    line.hidden = currentType === "anime" && mediaList.length === 0;
    line.textContent = "Anime, series and movies together: "
        + Math.floor(allTypesMinutes() / 60) + "h watched";
}

// While searching: matches from the two types you are NOT looking at.
function renderOtherMatches() {
    const holder = document.getElementById("elsewhere");
    holder.innerHTML = "";
    if (searchText === "") {
        return;
    }

    function addGroup(type, label, elements) {
        if (type === currentType || elements.length === 0) {
            return;
        }
        const title = document.createElement("h2");
        title.className = "section-title";
        title.textContent = label + " · " + elements.length;
        const shelf = document.createElement("div");
        shelf.className = "shelf";
        elements.forEach(function (element) { shelf.appendChild(element); });
        holder.append(title, shelf);
    }

    const anime = [];
    animeList.forEach(function (item, index) {
        if (item.name.toLowerCase().includes(searchText)) {
            anime.push(createShelfItem(item, index));
        }
    });

    addGroup("anime", "In Anime", anime);
    addGroup("series", "In Series", mediaOfKind("series").filter(nameMatches).map(createMediaShelfItem));
    addGroup("movies", "In Movies", mediaOfKind("movie").filter(nameMatches).map(createMediaShelfItem));
}

/* ---------- Wishlist: quick add + "Pick for me" (all three types) ---------- */

let wishSuggest = null;
let lastPickId = null;

function wishlist() {
    const items = currentType === "anime" ? animeList : mediaOfKind(TYPE_KIND[currentType]);
    return items.filter(function (item) { return item.status === "Plan to Watch"; });
}

// Shown only on the "Plan" tab. The boxes are part of the page itself, so a
// sync redrawing the list never wipes what you're typing.
function renderWishlistTools() {
    document.getElementById("wishlist").hidden = currentFilter !== "Plan to Watch";
    const count = wishlist().length;
    const button = document.getElementById("pick-btn");
    button.textContent = count === 0 ? "🎲 Pick for me (list is empty)" : "🎲 Pick for me";
    button.disabled = count === 0;
}

function clearWishlistForm() {
    wishSuggest.clear();
    setValue("wish-note", "");
    setValue("wish-where", "");
}

async function searchWishTitles(text, signal) {
    if (currentType === "series") {
        return searchSeries(text, signal);
    }
    if (currentType === "movies") {
        return searchFilms(text, signal);
    }
    const found = await fetchAnimeSearch(text, signal);
    return found.map(function (media) {
        const year = media.startDate && media.startDate.year;
        const film = media.format === "MOVIE";
        return {
            title: media.title.romaji || "",
            meta: [film ? "Movie" : "TV", year, media.episodes ? media.episodes + " ep" : ""].filter(Boolean).join(" · "),
            poster: media.coverImage && media.coverImage.large,
            anime: media
        };
    });
}

function addAnimeWish(name, note, where, picked) {
    const media = picked && picked.anime;
    const film = Boolean(media) && media.format === "MOVIE";

    const anime = {
        id: makeId(),
        name: name,
        type: film ? "Movie" : "Series",
        episodes: film ? 1 : (media && media.episodes) || 0,   // 0 = not known yet
        watched: 0,
        status: "Plan to Watch",
        sortKey: Date.now()
    };
    if (note) {
        anime.note = note;
    }
    if (where) {
        anime.where = where;
    }
    if (media) {
        anime.poster = media.coverImage ? media.coverImage.large : null;
        anime.color = media.coverImage ? media.coverImage.color : null;
        anime.banner = media.bannerImage;
        anime.score = media.averageScore;
        anime.genres = media.genres || [];
        if (media.duration) {
            anime.minutesPerEpisode = media.duration;
        }
    }

    touch(anime);
    animeList.push(anime);
    saveData();
    renderList();
    loadAnimeInfo();   // poster and episode count, if it wasn't picked from the list
}

function addWish() {
    const name = readValue("wish-name");
    const note = readValue("wish-note");
    const where = readValue("wish-where");
    const picked = wishSuggest.picked();

    if (name === "") {
        showToast("Type a title first");
        return;
    }

    const everything = currentType === "anime" ? animeList : mediaOfKind(TYPE_KIND[currentType]);
    const same = everything.filter(function (item) {
        return AnimeSync.normalizeName(item.name) === AnimeSync.normalizeName(name);
    });
    if (same.some(function (item) { return item.status === "Plan to Watch"; })) {
        showToast("Already in your Plan to Watch");
        return;
    }
    if (same.length > 0 && !confirm(`"${name}" is already in your list. Add it to Plan to Watch too?`)) {
        return;
    }

    if (currentType === "anime") {
        addAnimeWish(name, note, where, picked);
    } else {
        const kind = TYPE_KIND[currentType];
        const info = picked ? Object.assign({}, picked.full || picked.basic) : {};
        const fields = { kind: kind, name: name, note: note, where: where, status: "Plan to Watch" };
        if (kind === "series") {
            const seasons = info.seasons || [];
            delete info.seasons;
            Object.assign(fields, { seasons: seasons, episodes: MediaCore.totalEpisodes(seasons), watched: 0, minutesPerEpisode: null });
        } else {
            Object.assign(fields, { minutes: null, watchedDate: "" });
        }
        const item = addMediaItem(Object.assign(fields, info));
        renderList();
        if (kind === "series") {
            fillSeries(item.id);
        } else if (picked && !picked.full) {
            fillFilm(item.id, picked);
        }
    }

    clearWishlistForm();
    showToast("Added to Plan to Watch");
}

function pickForMe() {
    const item = MediaCore.pickRandom(wishlist(), lastPickId);
    if (!item) {
        showToast("Your Plan to Watch list is empty");
        return;
    }
    lastPickId = item.id;

    const film = item.kind === "movie" || item.type === "Movie";
    let meta = "";
    if (item.kind === "movie") {
        meta = formatTime(MediaCore.totalMinutes(item));
    } else if (item.type === "Movie") {
        meta = "Anime movie";
    } else if (item.episodes) {
        meta = item.episodes + " episodes";
    }

    document.getElementById("pick-body").innerHTML = `
        ${mediaPosterHtml(item, "celebrate-poster")}
        <h2>${escapeHtml(item.name)}</h2>
        <p class="info">${meta}</p>
        ${wishLinesHtml(item)}`;
    document.getElementById("pick-go").textContent = film ? "✓ Watched it" : "▶ Start";

    const dialog = document.getElementById("pick-dialog");
    if (!dialog.open) {
        dialog.showModal();
    }
}

function closePick() {
    document.getElementById("pick-dialog").close();
}

function startPicked() {
    closePick();
    const item = wishlist().find(function (other) { return other.id === lastPickId; });
    if (!item) {
        return;
    }

    if (item.kind === "movie") {
        markFilmWatched(item.id);
        return;
    }
    if (item.type === "Movie") {
        addEpisode(animeList.indexOf(item));   // an anime movie: marks it watched
        return;
    }
    // Without an episode count there is nothing to track yet: ask for it.
    if (!item.episodes) {
        if (item.kind === "series") {
            openMediaEdit(item.id);
        } else {
            openEdit(animeList.indexOf(item));
        }
        showToast("Add the episodes to start watching");
        return;
    }

    item.status = "Watching";
    touch(item);
    if (item.kind === "series") {
        saveMedia();
    } else {
        saveData();
    }
    currentFilter = "All";
    renderList();
    scrollToSection("continue-section");
    showToast("▶ Now watching " + item.name);
}

function setUpWishlist() {
    wishSuggest = attachSuggest(
        document.getElementById("wish-name"),
        document.getElementById("wish-dropdown"),
        async function (text, signal) {
            const found = await searchWishTitles(text, signal);
            found.forEach(function (result) {
                if (result.details) {
                    result.onPick = async function () {
                        try {
                            result.full = await result.details();
                        } catch (error) {
                            console.log("Lookup failed", error);
                        }
                    };
                }
            });
            return found;
        }
    );

    document.getElementById("wish-add-btn").addEventListener("click", addWish);
    document.getElementById("wishlist").addEventListener("keydown", function (event) {
        if (event.key === "Enter" && event.target.tagName === "INPUT") {
            event.preventDefault();
            addWish();
        }
    });
}

/* ---------- One place for all taps on series and movies ---------- */

function setUpMedia() {
    setUpSeriesAdd();
    setUpFilmAdd();
    setUpWishlist();

    document.body.addEventListener("click", function (event) {
        const target = event.target.closest("[data-action]");
        if (!target) {
            return;
        }
        const id = target.dataset.id;
        const action = target.dataset.action;
        if (action === "plus") {
            plusEpisode(id);
        } else if (action === "watched") {
            markFilmWatched(id);
        } else if (action === "edit") {
            openMediaEdit(id);
        }
    });
}
