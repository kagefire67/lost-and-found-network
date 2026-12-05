#!/usr/bin/env node
// Local server for one desk: its public site AND its private API on the same origin.
//
//   node kit/dev-server.mjs orgs/sandline-taxi --port 8081 --open-as localhost
//
// Same origin matters: the runtime asks the visitor before contacting any other origin,
// but a desk agent calling its own desk's server needs no extra card.
//
// Only <desk>/public/ is served as files. desk.config.json and demo-items.json sit
// outside it, so they can never be downloaded.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { loadDesk } from "./server/load-desk.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function parseArgs(argv) {
  const options = { orgDir: null, port: 8081, host: "127.0.0.1", openAs: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--port") options.port = Number(argv[++i]);
    else if (a === "--host") options.host = argv[++i];
    else if (a === "--open-as") options.openAs = argv[++i];
    else options.orgDir = a;
  }
  if (!options.orgDir) {
    console.error("Usage: node kit/dev-server.mjs <orgs/desk-folder> [--port 8081] [--open-as localhost]");
    process.exit(2);
  }
  return options;
}

/** Read a request body, refusing anything over 16 KB. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 16 * 1024) {
        reject(new Error("Body too large"));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Serve one file from the public folder, or 404. Never leaves that folder. */
async function serveFile(publicDir, urlPath, res) {
  let rel = decodeURIComponent(urlPath.split("?")[0]);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.resolve(publicDir, `.${rel}`);
  if (!file.startsWith(publicDir + path.sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
      // Every public file of a desk is meant to be read by other agent sites.
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}

const options = parseArgs(process.argv.slice(2));
const orgDir = path.resolve(options.orgDir);
const publicDir = path.join(orgDir, "public");
const env = { ...process.env };
if (!env.STAFF_TOKEN) {
  // A fresh staff password each run, printed below, so dev never ships a fixed one.
  env.STAFF_TOKEN = randomBytes(9).toString("base64url");
}
const { config, api } = await loadDesk(orgDir, env);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://local");
  if (url.pathname.startsWith("/api/")) {
    let body = "";
    try {
      body = req.method === "POST" ? await readBody(req) : "";
    } catch {
      res.writeHead(413).end("Too large");
      return;
    }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = String(v);
    const out = await api.handle({ method: req.method, path: url.pathname, headers, body, ip: req.socket.remoteAddress || "" });
    res.writeHead(out.status, out.headers).end(out.body);
    console.log(`${req.method} ${url.pathname} -> ${out.status}`);
    return;
  }
  await serveFile(publicDir, url.pathname, res);
});

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? `Port ${options.port} is in use. Stop the other server or pass another --port.` : error.message);
  process.exit(2);
});
server.listen(options.port, options.host, () => {
  const host = options.openAs || options.host;
  console.log(`${config.name.en} desk: open http://${host}:${options.port}/`);
  console.log(`Staff page password for this run: ${env.STAFF_TOKEN}`);
  if (!process.env.DESK_PEPPER) console.log("Using the development pepper and an in-memory store (data resets on restart).");
});
