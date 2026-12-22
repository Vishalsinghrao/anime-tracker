// Netlify Function: answers at https://vii-anime.netlify.app/api/movies
// The TMDB key comes ONLY from the environment variable TMDB_API_KEY
// (set with: netlify env:set TMDB_API_KEY "..."). Never put it in code.
import { getStore } from "@netlify/blobs";
import { handleMovies } from "../lib/movies-handler.mjs";

export default async function (req) {
    // Same store as sync, so the wrong-passphrase lockout is shared.
    const store = getStore({ name: "anime-sync", consistency: "strong" });
    return handleMovies(req, {
        store: store,
        passphrase: process.env.ANIME_PASSPHRASE,
        apiKey: process.env.TMDB_API_KEY
    });
}

export const config = {
    path: "/api/movies"
};
