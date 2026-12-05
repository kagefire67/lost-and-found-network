#!/usr/bin/env node
// Run a packaged site (from kit/package.mjs) locally, the way Vercel would serve it:
// files from public/, and each api/<route>.js as a function: export default (req, res).
//
//   node kit/preview.mjs dist/sandline-taxi --port 8081 [--host 127.0.0.1]
//
// Environment variables are passed through, like the host's dashboard settings.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

const args = process.argv.slice(2);
const siteDir = path.resolve(args[0] || ".");
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const port = Number(opt("port", "8080"));
const host = opt("host", "127.0.0.1");
const publicDir = path.join(siteDir, "public");
const routes = new Map();
// vercel.json's header rules, applied in order: a later rule replaces an earlier one's header.
let headerRules = [];
try {
  const settings = JSON.parse(await readFile(path.join(siteDir, "vercel.json"), "utf8"));
  headerRules = (settings.headers || []).map((rule) => ({ test: new RegExp(`^${rule.source}$`), headers: rule.headers }));
} catch { /* no vercel.json: no extra headers */ }

/** The vercel.json headers for one path. */
function headersFor(pathname) {
  const out = {};
  for (const rule of headerRules) {
    if (rule.test.test(pathname)) for (const { key, value } of rule.headers) out[key] = value;
  }
  return out;
}

async function route(pathname) {
  if (!routes.has(pathname)) {
    const file = path.join(siteDir, `${pathname}.js`);
    if (!file.startsWith(path.join(siteDir, "api") + path.sep)) return null;
    try {
      routes.set(pathname, await import(pathToFileURL(file).href));
    } catch {
      routes.set(pathname, null);
    }
  }
  return routes.get(pathname);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    const mod = await route(url.pathname);
    if (!mod || typeof mod.default !== "function") {
      res.writeHead(404).end("Not found");
      return;
    }
    if (!req.headers["x-forwarded-for"]) req.headers["x-forwarded-for"] = req.socket.remoteAddress || "unknown";
    res.on("finish", () => console.log(`${req.method} ${url.pathname} -> ${res.statusCode}`));
    await mod.default(req, res);
    return;
  }
  // Static files, with the vercel.json headers (CORS on everything outside /api/).
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.resolve(publicDir, `.${rel}`);
  if (!file.startsWith(publicDir + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", ...headersFor(url.pathname) });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
});

server.on("error", (error) => {
  console.error(error.message);
  process.exit(2);
});
server.listen(port, host, () => console.log(`Preview of ${path.basename(siteDir)} on http://${host}:${port}/`));
