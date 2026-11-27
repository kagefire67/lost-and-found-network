#!/usr/bin/env node
// Run a packaged site (from kit/package.mjs) locally, the way Vercel would serve it:
// files from public/, and each api/<route>.mjs as a function answering Web Requests.
//
//   node kit/preview.mjs dist/sandline-taxi --port 8081 [--host 127.0.0.1]
//
// Environment variables are passed through, like the host's dashboard settings.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };

const args = process.argv.slice(2);
const siteDir = path.resolve(args[0] || ".");
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const port = Number(opt("port", "8080"));
const host = opt("host", "127.0.0.1");
const publicDir = path.join(siteDir, "public");
const routes = new Map();

async function route(pathname) {
  if (!routes.has(pathname)) {
    const file = path.join(siteDir, `${pathname}.mjs`);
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
    const fn = mod && mod[req.method];
    if (!fn) {
      res.writeHead(mod ? 405 : 404).end(mod ? "Method not allowed" : "Not found");
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) headers.set(k, String(v));
    if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", req.socket.remoteAddress || "unknown");
    const request = new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const response = await fn(request);
    const out = {};
    response.headers.forEach((v, k) => { out[k] = v; });
    res.writeHead(response.status, out);
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
    console.log(`${req.method} ${url.pathname} -> ${response.status}`);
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
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" });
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
