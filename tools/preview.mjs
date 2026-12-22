// Local preview:  node tools/preview.mjs      then open http://localhost:5199
//
// Serves public/ with a PRETEND sync server that only keeps things in memory,
// so nothing here can reach your real synced data. A browser keeps separate
// storage for localhost:5199, so it starts empty; /sample fills it with
// made-up titles.
//
// Sync passphrase for the preview: preview
// Movie search: set TMDB_API_KEY in the environment first (optional).
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleSync } from "../netlify/lib/sync-handler.mjs";
import { handleMovies } from "../netlify/lib/movies-handler.mjs";
import { sampleData } from "./sample-data.mjs";
import { fakeStore } from "../tests/helpers/fake-store.mjs";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const PORT = Number(process.env.PORT) || 5199;
const PASSPHRASE = "preview";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };

const store = fakeStore();

function samplePage() {
    const data = JSON.stringify(sampleData(Date.now())).replace(/</g, "\\u003c");
    return `<!DOCTYPE html><meta charset="utf-8"><title>Sample data</title><script>
        const data = ${data};
        if (!localStorage.getItem("animeList") || localStorage.getItem("animeList") === "[]"
                || confirm("Replace what is in this PREVIEW with sample data?")) {
            localStorage.setItem("animeList", JSON.stringify(data.animeList));
            localStorage.setItem("mediaList", JSON.stringify(data.mediaList));
            localStorage.removeItem("deletedItems");
            localStorage.removeItem("mediaDeleted");
        }
        location.replace("/");
    </script>`;
}

async function api(req, res, handler) {
    const chunks = [];
    for await (const chunk of req) {
        chunks.push(chunk);
    }
    const request = new Request("http://localhost" + req.url, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" ? undefined : Buffer.concat(chunks)
    });
    const response = await handler(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
}

http.createServer(async function (req, res) {
    try {
        const url = new URL(req.url, "http://localhost");

        if (url.pathname === "/api/sync") {
            return await api(req, res, function (request) {
                return handleSync(request, { store: store, passphrase: PASSPHRASE });
            });
        }
        if (url.pathname === "/api/movies") {
            return await api(req, res, function (request) {
                return handleMovies(request, { store: store, passphrase: PASSPHRASE, apiKey: process.env.TMDB_API_KEY });
            });
        }
        if (url.pathname === "/sample") {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            return res.end(samplePage());
        }

        const name = url.pathname === "/" ? "index.html" : path.basename(url.pathname);
        const body = await readFile(path.join(PUBLIC, name));
        res.writeHead(200, { "Content-Type": (TYPES[path.extname(name)] || "application/octet-stream") + "; charset=utf-8" });
        res.end(body);
    } catch (error) {
        res.writeHead(404);
        res.end("Not found");
    }
}).listen(PORT, "127.0.0.1", function () {
    console.log("Preview:     http://localhost:" + PORT);
    console.log("Sample data: http://localhost:" + PORT + "/sample");
    console.log("Sync passphrase for this preview only: " + PASSPHRASE);
});
