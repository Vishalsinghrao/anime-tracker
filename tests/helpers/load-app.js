// Loads the real app page into jsdom and runs its actual scripts (not a
// reimplementation). Nothing reaches the internet: window.fetch is replaced by
// whatever the test passes in, and by default every request fails.
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");

const PUBLIC = path.join(__dirname, "../../public");

function readPage() {
    let html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
    html = html.replace(/<style>[\s\S]*?<\/style>/, "");   // CSS is irrelevant here; some of it trips up jsdom's parser

    const scripts = [];
    // The head's tiny theme script has no src and is skipped; every other
    // script is taken out of the page and run by hand, in the same order.
    const body = html.slice(html.indexOf("<body"));
    const cleanBody = body.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, function (all, attributes, code) {
        const src = /\bsrc="([^"]+)"/.exec(attributes);
        scripts.push(src ? fs.readFileSync(path.join(PUBLIC, src[1]), "utf8") : code);
        return "";
    });

    return { html: html.slice(0, html.indexOf("<body")) + cleanBody, scripts: scripts };
}

/**
 * options.storage  { key: string }  what is already in localStorage
 * options.fetch    function         stands in for window.fetch
 */
function loadApp(options) {
    const settings = options || {};
    const page = readPage();
    const errors = [];

    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", function (error) { errors.push(error); });

    const dom = new JSDOM(page.html, {
        runScripts: "dangerously",
        url: "https://example.test/",
        virtualConsole: virtualConsole
    });
    const window = dom.window;

    Object.keys(settings.storage || {}).forEach(function (key) {
        window.localStorage.setItem(key, settings.storage[key]);
    });

    window.fetch = settings.fetch || function () {
        return Promise.reject(new Error("no network in tests"));
    };
    window.confirm = function () { return true; };
    window.alert = function () { };
    window.scrollTo = function () { };
    window.Element.prototype.scrollIntoView = function () { };
    // jsdom has no <dialog> behaviour.
    window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };

    page.scripts.forEach(function (code) {
        const element = window.document.createElement("script");
        element.textContent = code;
        window.document.body.appendChild(element);   // runs immediately
    });

    dom.errors = errors;
    return dom;
}

module.exports = { loadApp: loadApp };
