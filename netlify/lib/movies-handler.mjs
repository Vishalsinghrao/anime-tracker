/*
 * Movie search, done on the server so the TMDB key never reaches the browser.
 * (Called by netlify/functions/movies.mjs; kept separate for the tests.)
 *
 *   GET /api/movies?q=title  -> { results: [ { id, title, year, poster } ] }
 *   GET /api/movies?id=123   -> { title, year, minutes, genres, poster, score }
 *
 * It asks for the sync passphrase, so strangers can't use up your key, and it
 * counts wrong passphrases in the same daily lockout as sync.
 *
 * No TMDB_API_KEY set -> 503, and the app just lets you type movies by hand.
 */
import { checkAccess } from "./sync-handler.mjs";

const TMDB = "https://api.themoviedb.org/3";
const POSTERS = "https://image.tmdb.org/t/p/w342";
const TIMEOUT_MS = 8000;

function reply(status, body) {
    return new Response(JSON.stringify(body), {
        status: status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
}

// TMDB offers a short "API key" and a long "read access token". Either works.
async function askTmdb(path, params, apiKey, fetchImpl) {
    const url = new URL(TMDB + path);
    Object.keys(params).forEach(function (name) { url.searchParams.set(name, params[name]); });

    const headers = { "Accept": "application/json" };
    if (apiKey.length > 40) {
        headers["Authorization"] = "Bearer " + apiKey;
    } else {
        url.searchParams.set("api_key", apiKey);
    }

    const response = await fetchImpl(url.toString(), { headers: headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
        throw new Error("TMDB HTTP " + response.status);
    }
    return response.json();
}

function basics(movie) {
    return {
        title: String(movie.title || ""),
        year: String(movie.release_date || "").slice(0, 4),
        poster: /^\/[\w.-]+$/.test(movie.poster_path || "") ? POSTERS + movie.poster_path : null,
        score: movie.vote_average ? Math.round(movie.vote_average * 10) : null
    };
}

export async function handleMovies(req, options) {
    if (req.method !== "GET") {
        return reply(405, { error: "method-not-allowed" });
    }

    const refused = await checkAccess(req, options);
    if (refused !== null) {
        return refused;
    }

    const apiKey = (options.apiKey || "").trim();
    if (apiKey === "") {
        return reply(503, { error: "no-movie-key" });
    }

    const params = new URL(req.url).searchParams;
    const query = (params.get("q") || "").trim().slice(0, 100);
    const id = params.get("id") || "";
    const fetchImpl = options.fetch || fetch;

    try {
        if (query !== "") {
            const found = await askTmdb("/search/movie", { query: query, include_adult: "false" }, apiKey, fetchImpl);
            const results = (found.results || []).slice(0, 6).map(function (movie) {
                return Object.assign({ id: movie.id }, basics(movie));
            });
            return reply(200, { results: results });
        }

        if (/^\d{1,10}$/.test(id)) {
            const movie = await askTmdb("/movie/" + id, {}, apiKey, fetchImpl);
            return reply(200, Object.assign(basics(movie), {
                minutes: movie.runtime || null,
                genres: (movie.genres || []).map(function (genre) { return genre.name; })
            }));
        }
    } catch (error) {
        // Never pass the error text on: a request URL can contain the key.
        return reply(502, { error: "movie-service-failed" });
    }

    return reply(400, { error: "missing-q-or-id" });
}
