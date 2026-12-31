#!/usr/bin/env node
// Try a browser build of the game on this computer, with the plan beside it. The build itself isn't touched: its page gets two lines on the way out, and those bring the place.
// Usage: serve.mjs OUT/Wasm [PORT]     then open http://127.0.0.1:8910/game/?watch in Chrome, and change the plan
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", webmanifest: "application/manifest+json", wasm: "application/wasm", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" };
export const LINES = `<script type="importmap">{"imports":{"three":"/lib/three-0.185.1/three.module.min.js","three/addons/":"/lib/three-0.185.1/addons/"}}</script>\n<script type="module" src="/place/page.js"></script>\n`;

/** folders: { "/game/": FOLDER, ... }. The longest that fits wins, and the site's own files are under everything. */
export function serve(folders, port = 0) {
  const mounts = Object.entries({ "/": PUBLIC, ...folders }).map(([at, dir]) => [at, path.resolve(dir)]).sort((a, b) => b[0].length - a[0].length);
  const server = createServer((ask, answer) => {
    const say = (status, headers = {}, body) => { answer.writeHead(status, headers); body?.pipe ? body.pipe(answer) : answer.end(body); };
    let at; try { at = path.posix.normalize(decodeURIComponent(new URL(ask.url, "http://here").pathname)); } catch { return say(400); }
    if (ask.method !== "GET" && ask.method !== "HEAD") return say(405);
    const [mount, dir] = mounts.find(([m]) => at.startsWith(m)); let file = path.join(dir, at.slice(mount.length), at.endsWith("/") ? "index.html" : "");
    if (!file.startsWith(dir + path.sep) || !existsSync(file) || !statSync(file).isFile()) return say(404);
    const about = statSync(file), tag = `"${about.size.toString(36)}-${Math.round(about.mtimeMs).toString(36)}"`, game = dir === path.resolve(folders["/game/"] ?? ".") && path.basename(file) === "index.html";
    // The game runs on threads, and a browser only allows those on a page that has cut itself off from other sites.
    const headers = { "Content-Type": TYPES[file.split(".").at(-1)] ?? "application/octet-stream", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "no-cache", "Accept-Ranges": "bytes", ETag: tag };
    if (game) {
      const page = readFileSync(file, "utf8"), head = page.search(/<head[^>]*>/i); if (head < 0) return say(500, {}, "This page has no <head>, so there's nowhere to put the place");
      const end = page.indexOf(">", head) + 1, body = Buffer.from(`${page.slice(0, end)}\n${LINES}${page.slice(end)}`); delete headers.ETag;
      return say(200, { ...headers, "Content-Length": body.length }, ask.method === "HEAD" ? undefined : body);
    }
    if (ask.headers["if-none-match"] === tag) return say(304, headers);
    const range = ask.headers.range?.match(/^bytes=(\d*)-(\d*)$/);          // the game reads its archives a slice at a time
    if (range && (range[1] || range[2])) {
      const from = range[1] ? Number(range[1]) : Math.max(0, about.size - Number(range[2])), to = range[1] && range[2] ? Math.min(Number(range[2]), about.size - 1) : about.size - 1;
      if (from > to) return say(416, { ...headers, "Content-Range": `bytes */${about.size}` });
      return say(206, { ...headers, "Content-Range": `bytes ${from}-${to}/${about.size}`, "Content-Length": to - from + 1 }, ask.method === "HEAD" ? undefined : createReadStream(file, { start: from, end: to }));
    }
    const small = existsSync(`${file}.br`) && /\bbr\b/.test(ask.headers["accept-encoding"] ?? "") ? `${file}.br` : null;   // squeezed ahead of time by Unreal's packager
    if (small) headers["Content-Encoding"] = "br";
    say(200, { ...headers, Vary: "Accept-Encoding", "Content-Length": small ? statSync(small).size : about.size }, ask.method === "HEAD" ? undefined : createReadStream(small ?? file));
  });
  return new Promise((go) => server.listen(port, "127.0.0.1", () => go({ url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const stage = process.argv[2]; if (!stage || !existsSync(path.join(stage, "index.html"))) { console.error("usage: serve.mjs OUT/Wasm [PORT]     a folder with the game's index.html in it"); process.exit(2); }
  console.log(`${(await serve({ "/game/": stage }, Number(process.argv[3] ?? 8910))).url}/game/?watch`);
}
