// Netlify Function: answers at https://vii-anime.netlify.app/api/sync
// Data is stored in Netlify Blobs (store "anime-sync").
// The passphrase comes ONLY from the environment variable ANIME_PASSPHRASE
// (set with: netlify env:set ANIME_PASSPHRASE "..."). Never put it in code.
import { getStore } from "@netlify/blobs";
import { handleSync } from "../lib/sync-handler.mjs";

export default async function (req) {
    const store = getStore({ name: "anime-sync", consistency: "strong" });
    return handleSync(req, {
        store: store,
        passphrase: process.env.ANIME_PASSPHRASE
    });
}

export const config = {
    path: "/api/sync"
};
