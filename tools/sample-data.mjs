// Made-up titles and drawn posters, for previews and screenshots only.

function poster(title, hue) {
    const words = title.split(" ");
    const lines = words.map(function (word, i) {
        return `<text x="100" y="${190 + i * 30}" font-family="Arial" font-weight="700" font-size="26" fill="white" text-anchor="middle">${word}</text>`;
    }).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300" width="200" height="300">`
        + `<rect width="200" height="300" fill="hsl(${hue},55%,28%)"/>`
        + `<circle cx="140" cy="80" r="58" fill="hsl(${(hue + 40) % 360},70%,55%)"/>`
        + `<path d="M0 190 L70 100 L140 190 Z" fill="hsl(${(hue + 300) % 360},45%,40%)"/>`
        + lines + `</svg>`;
    return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

const DAY = 86400000;

export function sampleData(now) {
    const ago = function (days) { return now - days * DAY; };

    function anime(n, name, hue, fields) {
        return Object.assign({
            id: "sample-a" + n, name: name, type: "Series", episodes: 12, watched: 0, status: "Plan to Watch",
            updatedAt: ago(30), sortKey: ago(100 - n), poster: poster(name, hue), banner: null, color: null,
            score: 70 + n, genres: ["Action"], minutesPerEpisode: 24
        }, fields);
    }

    const animeList = [
        anime(1, "Sky Harbor", 200, { status: "Watching", episodes: 24, watched: 9, genres: ["Adventure", "Fantasy"] }),
        anime(2, "Paper Ronin", 10, { status: "Watching", watched: 5, genres: ["Action", "Drama"] }),
        anime(3, "Moon Bakery", 45, { status: "Completed", watched: 12, genres: ["Comedy", "Slice of Life"] }),
        anime(4, "Iron Orchid", 320, { status: "Completed", episodes: 25, watched: 25, genres: ["Action", "Sci-Fi"] }),
        anime(5, "Tide Letters", 180, { status: "Completed", watched: 12, genres: ["Drama", "Romance"] }),
        anime(6, "Ember Guild", 25, { status: "Completed", episodes: 50, watched: 50, genres: ["Action", "Adventure"] }),
        anime(7, "Glass Comet", 260, { note: "Harsh told me", where: "Crunchyroll", genres: ["Sci-Fi"] }),
        anime(8, "Winter Signal", 215, { genres: ["Mystery"] }),
        anime(9, "Lantern Festival", 0, { status: "Completed", type: "Movie", episodes: 1, watched: 1, minutesPerEpisode: 105, genres: ["Fantasy"] })
    ];

    function series(n, name, hue, fields) {
        const item = Object.assign({
            id: "sample-s" + n, kind: "series", name: name, status: "Plan to Watch", seasons: [10], watched: 0,
            minutesPerEpisode: 45, note: "", where: "", poster: poster(name, hue), genres: ["Drama"],
            score: 75 + n, year: "2022", source: "manual", updatedAt: ago(20), sortKey: ago(50 - n)
        }, fields);
        item.episodes = item.seasons.reduce(function (a, b) { return a + b; }, 0);
        return item;
    }

    function film(n, name, hue, fields) {
        return Object.assign({
            id: "sample-m" + n, kind: "movie", name: name, status: "Plan to Watch", minutes: 115, watchedDate: "",
            note: "", where: "", poster: poster(name, hue), genres: ["Drama"], score: 70 + n, year: "2021",
            source: "manual", updatedAt: ago(10), sortKey: ago(40 - n)
        }, fields);
    }

    const day = function (days) { return new Date(ago(days)).toISOString().slice(0, 10); };

    const mediaList = [
        series(1, "Harbor Street", 150, { status: "Watching", seasons: [10, 10, 8], watched: 13, genres: ["Crime", "Drama"] }),
        series(2, "The Long Orbit", 230, { status: "Watching", seasons: [8], watched: 2, genres: ["Science-Fiction"] }),
        series(3, "Small Town Radio", 30, { status: "Completed", seasons: [6, 6], watched: 12, genres: ["Comedy"] }),
        series(4, "Cold Ledger", 290, { status: "Completed", seasons: [10], watched: 10, genres: ["Thriller", "Crime"] }),
        series(5, "Night Gardeners", 100, { seasons: [8, 8], note: "Priya said season 2 is great", where: "Netflix" }),
        film(1, "Last Bus Home", 340, { status: "Completed", watchedDate: day(3), genres: ["Drama"] }),
        film(2, "Orchard Heist", 60, { status: "Completed", watchedDate: day(20), minutes: 128, genres: ["Crime", "Comedy"] }),
        film(3, "Blue Meridian", 210, { status: "Completed", watchedDate: day(45), minutes: 142, genres: ["Adventure"] }),
        film(4, "The Quiet Engine", 270, { status: "Completed", watchedDate: day(80), genres: ["Science Fiction"] }),
        film(5, "Kite Season", 170, { note: "Harsh told me", where: "Prime Video" }),
        film(6, "Salt And Stars", 250, { where: "In cinemas" }),
        film(7, "Paper Moons", 15, {})
    ];

    return { animeList: animeList, mediaList: mediaList };
}
