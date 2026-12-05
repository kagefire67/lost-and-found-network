#!/usr/bin/env node
// Package every site for hosting, one folder per site, ready to deploy on Vercel.
//
//   node kit/package.mjs deploy/sites.json        (real https addresses)
//   node kit/package.mjs deploy/sites.local.json  (local addresses, to try the packages)
//
// sites.json says where each site lives:
//   { "home": {"url": "https://..."}, "desks": {"<desk id>": {"url": "https://..."}},
//     "demoVendor": {"url": "https://..."}, "publisherFunded": true }
//
// For each site it writes dist/<site>/:
//   public/            the static site, built for its real address (served as files)
//   api/**.js          one small serverless function per API route (export default (req, res))
//   lib/               the shared server code and, for a desk, its bundled data
//   vercel.json        hosting settings: serve public/, CORS on public agent files
// Secrets are NOT in any of these: they are environment variables in the host's dashboard.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDesk } from "./build-desk.mjs";
import { readDeskData } from "./server/load-desk.mjs";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(KIT);
const DIST = path.join(ROOT, "dist");
const VENDOR = path.join(ROOT, "vendor", "agentify-website");

const DESK_ROUTES = {
  mcp: ["POST", "GET", "OPTIONS"],
  "mcp-search": ["POST", "GET", "OPTIONS"],
  "mcp-verify": ["POST", "GET", "OPTIONS"],
  claim: ["POST", "OPTIONS"],
  "staff/redeem": ["POST"],
  "staff/alerts": ["GET"],
  "staff/items": ["GET", "POST"],
  "staff/unlock": ["POST"],
};
const HOME_ROUTES = {
  "llm/v1/chat/completions": ["POST", "OPTIONS"],
  "llm/v1/models": ["GET", "OPTIONS"],
};

/**
 * The addresses the assistant's own settings panel can call, besides the site's router:
 * Otari and OpenRouter sign-in (runtime/otari-connect.js, runtime/openrouter-connect.js)
 * and the provider presets in runtime/ui.js. tests/csp.test.mjs checks the list still
 * covers the runtime. A router typed by hand under Advanced settings is not on it.
 */
export const SETTINGS_ORIGINS = [
  "https://otari.ai",
  "https://api.otari.ai",
  "https://eu.api.otari.ai",
  "https://openrouter.ai",
  "https://generativelanguage.googleapis.com",
  "https://api.groq.com",
  "https://api.openai.com",
  "https://api.anthropic.com",
];

/** The policy for the coded-tool worker, as the runtime requires (runtime/sandbox-worker.js). */
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

/**
 * The sha256 sources for every inline <script> in the site's HTML files, so script-src
 * can stay without 'unsafe-inline'.
 *
 * :param dir: The site's public folder.
 * :return: Sources like 'sha256-...', sorted and without repeats.
 */
async function inlineScriptHashes(dir) {
  const hashes = new Set();
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
    const html = await readFile(path.join(entry.parentPath ?? entry.path, entry.name), "utf8");
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/\bsrc\s*=/i.test(match[1]) || !match[2]) continue;
      hashes.add(`'sha256-${createHash("sha256").update(match[2], "utf8").digest("base64")}'`);
    }
  }
  return [...hashes].sort();
}

/**
 * A restrictive Content-Security-Policy for a site's pages.
 *
 * :param scriptHashes: The inline scripts' sha256 sources.
 * :param connect: Origins the page calls: desks, the model router, sign-in services.
 * :param frames: Origins the page may load in a hidden frame (partners' action bridges).
 * :param framed: True for the action bridge, which other agent sites must be able to frame.
 * :return: The header value.
 */
export function pageCsp({ scriptHashes, connect, frames, framed = false }) {
  const list = (items) => [...new Set(items)].join(" ");
  return [
    "default-src 'self'",
    `script-src ${list(["'self'", ...scriptHashes])}`,
    // The runtime and the page set inline styles; styles cannot run code.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    `connect-src ${list(["'self'", ...connect])}`,
    `frame-src ${list(["'self'", ...frames])}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(framed ? [] : ["frame-ancestors 'none'"]),
  ].join("; ");
}

/**
 * A URL's origin as a CSP source, or null when it is not a URL. CSP cannot name an IPv6
 * address, which only the local packages use (Creekline on [::1]); there the source is
 * the bare scheme. Real deployments use host names and keep exact origins.
 */
function originOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.startsWith("[") ? `${parsed.protocol}` : parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Vercel settings: serve public/ as files; CORS on everything except the API routes; the
 * page policy everywhere else, a frameable one for the action bridge, and the worker's own.
 *
 * :param dir: The site's public folder, already built.
 * :param connect: Origins its pages call.
 * :param frames: Origins its pages may frame.
 * :return: The vercel.json object.
 */
async function vercelJson(dir, connect, frames) {
  const manifest = JSON.parse(await readFile(path.join(dir, "agent-manifest.json"), "utf8"));
  const routers = [manifest.llm_router?.base_url, manifest.llm_router?.byok_router].map(originOf).filter(Boolean);
  const policy = { scriptHashes: await inlineScriptHashes(dir), connect: [...connect, ...routers, ...SETTINGS_ORIGINS], frames };
  const csp = (value) => [{ key: "Content-Security-Policy", value }];
  return {
    outputDirectory: "public",
    headers: [
      {
        source: "/((?!api/).*)",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cache-Control", value: "no-cache" },
        ],
      },
      { source: "/((?!api/|bridge/|runtime/sandbox-worker\\.js).*)", headers: csp(pageCsp(policy)) },
      { source: "/bridge/(.*)", headers: csp(pageCsp({ ...policy, framed: true })) },
      { source: "/runtime/sandbox-worker.js", headers: csp(WORKER_CSP) },
    ],
  };
}

/** One API route file: Vercel's classic Node.js function, export default (req, res). */
function routeFile(route, methods) {
  const depth = route.split("/").length;
  const up = "../".repeat(depth);
  return `// Generated by kit/package.mjs. One serverless function for one API route.
import { handle } from "${up}lib/handler.mjs";

const PATH = "/api/${route}";
const METHODS = ${JSON.stringify(methods)};

export default async function handler(req, res) {
  return handle(req, res, PATH, METHODS);
}
`;
}

/** The adapter between Node's req/res and the framework-free handlers. */
function handlerFile(kind) {
  const common = `import { Readable } from "node:stream";

/** The raw body text. Works whether or not the host already parsed req.body. */
async function readBody(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return "";
  let parsed;
  try {
    parsed = req.body;
  } catch {
    return "{invalid json";
  }
  if (typeof parsed === "string") return parsed;
  if (Buffer.isBuffer(parsed)) return parsed.toString("utf8");
  if (parsed && typeof parsed === "object") return JSON.stringify(parsed);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function toInput(req, path) {
  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) headers[key.toLowerCase()] = String(value);
  const ip = (headers["x-forwarded-for"] || headers["x-real-ip"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  return { method: req.method, path, headers, ip, body: await readBody(req) };
}

function send(res, out) {
  res.statusCode = out.status;
  for (const [key, value] of Object.entries(out.headers || {})) res.setHeader(key, value);
  if (out.stream) {
    Readable.fromWeb(out.stream).pipe(res);
  } else {
    res.end(out.status === 204 ? undefined : out.body);
  }
}
`;
  if (kind === "desk") {
    return `// Generated by kit/package.mjs. Loads the desk once per server instance.
import { createDesk } from "./server/load-desk.mjs";
import { config, data } from "./desk-data.mjs";
${common}
let desk = null;

export async function handle(req, res, path, methods) {
  if (!methods.includes(req.method)) return send(res, { status: 405, headers: { "Content-Type": "text/plain" }, body: "Method not allowed" });
  desk = desk || createDesk(config, data, process.env);
  return send(res, await desk.api.handle(await toInput(req, path)));
}
`;
  }
  return `// Generated by kit/package.mjs. The home site's paid model route.
import { LlmProxy } from "./server/llm-proxy.mjs";
import { storeFromEnv } from "./server/stores.mjs";
import { homeOrigin } from "./home-data.mjs";
${common}
let proxy = null;

export async function handle(req, res, path, methods) {
  if (!methods.includes(req.method)) return send(res, { status: 405, headers: { "Content-Type": "text/plain" }, body: "Method not allowed" });
  proxy = proxy || LlmProxy.fromEnv(process.env, storeFromEnv(process.env, "home"), [homeOrigin]);
  try {
    return send(res, await proxy.handle(await toInput(req, path)));
  } catch (error) {
    console.error("llm proxy error", error);
    return send(res, { status: 502, headers: { "Content-Type": "text/plain", "Access-Control-Allow-Origin": homeOrigin }, body: "The free model is not answering right now. Add your own key in ⚙ AI model settings." });
  }
}
`;
}

async function writeCommon(outDir, kind, routes, { connect = [], frames = [] } = {}) {
  await cp(path.join(KIT, "server"), path.join(outDir, "lib", "server"), { recursive: true });
  await writeFile(path.join(outDir, "lib", "handler.mjs"), handlerFile(kind));
  for (const [route, methods] of Object.entries(routes)) {
    const file = path.join(outDir, "api", `${route}.js`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, routeFile(route, methods));
  }
  const settings = await vercelJson(path.join(outDir, "public"), connect, frames);
  await writeFile(path.join(outDir, "vercel.json"), `${JSON.stringify(settings, null, 2)}\n`);
  await writeFile(path.join(outDir, "package.json"), `${JSON.stringify({ private: true, type: "module", engines: { node: "22.x" } }, null, 2)}\n`);
}

/**
 * Empty a site's package folder but keep its .vercel link, so redeploys go to the same
 * Vercel project without asking the setup questions again.
 */
async function cleanSite(outDir) {
  await mkdir(outDir, { recursive: true });
  for (const entry of await readdir(outDir)) {
    if (entry !== ".vercel") await rm(path.join(outDir, entry), { recursive: true, force: true });
  }
}

function replaceAll(text, map) {
  let out = text;
  for (const [from, to] of map) out = out.split(from).join(to);
  return out;
}

async function packageDesk(id, url, homeOrigin, vendorUrl) {
  const orgDir = path.join(ROOT, "orgs", id);
  const outDir = path.join(DIST, id);
  const config = JSON.parse(await readFile(path.join(orgDir, "desk.config.json"), "utf8"));
  // What the desk's adapter needs: {records} for builtin, {csvText} for csv, nothing for mock-vendor.
  const data = await readDeskData(orgDir, config);
  await cleanSite(outDir);
  await buildDesk({ orgDir, publicUrl: url, out: path.join(outDir, "public") });
  await writeCommon(outDir, "desk", DESK_ROUTES, { connect: [originOf(url)] });
  const hosted = { ...config, publicUrl: url, claimOrigins: [homeOrigin] };
  if (hosted.mockVendor) {
    // Hosted: the vendor's address from sites.json; its key only from DEMO_VENDOR_API_KEY.
    hosted.mockVendor = { ...hosted.mockVendor, url: vendorUrl || hosted.mockVendor.url };
    delete hosted.mockVendor.devApiKey;
  }
  await writeFile(path.join(outDir, "lib", "desk-data.mjs"),
    `// Generated by kit/package.mjs. This desk's config and its adapter's data. It sits in\n// lib/, never in public/, so it is not served as a file. Answers are hashed when loaded.\nexport const config = ${JSON.stringify(hosted, null, 2)};\nexport const data = ${JSON.stringify(data, null, 2)};\n`);
  return { id, url, localOrigin: new URL(config.publicUrl).origin, hostedOrigin: new URL(url).origin };
}

/** DemoVendor, the fictional vendor, as its own small project: a landing page and its API. */
async function packageVendor() {
  const outDir = path.join(DIST, "demo-vendor");
  await cleanSite(outDir);
  await mkdir(path.join(outDir, "public"), { recursive: true });
  await mkdir(path.join(outDir, "api", "v1"), { recursive: true });
  await mkdir(path.join(outDir, "lib"), { recursive: true });
  for (const f of ["vendor-api.mjs", "vendor-data.mjs"]) await cp(path.join(ROOT, "demo-vendor", f), path.join(outDir, "lib", f));
  const { DemoVendorApi } = await import(new URL("../demo-vendor/vendor-api.mjs", import.meta.url));
  await writeFile(path.join(outDir, "public", "index.html"), new DemoVendorApi("x").handle({ method: "GET", path: "/", headers: {} }).body);
  await writeFile(path.join(outDir, "api", "v1", "items.js"), `// Generated by kit/package.mjs. DemoVendor's read-only API (fictional vendor).
import { DemoVendorApi } from "../../lib/vendor-api.mjs";

export default function handler(req, res) {
  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) headers[key.toLowerCase()] = String(value);
  const out = new DemoVendorApi(process.env.DEMO_VENDOR_API_KEY).handle({ method: req.method, path: "/api/v1/items", headers });
  res.statusCode = out.status;
  for (const [key, value] of Object.entries(out.headers)) res.setHeader(key, value);
  res.end(out.body);
}
`);
  // No CORS headers here: only desk servers call this API, never browsers.
  await writeFile(path.join(outDir, "vercel.json"), `${JSON.stringify({ outputDirectory: "public" }, null, 2)}\n`);
  await writeFile(path.join(outDir, "package.json"), `${JSON.stringify({ private: true, type: "module", engines: { node: "22.x" } }, null, 2)}\n`);
}

async function packageHome(url, desks, publisherFunded) {
  const outDir = path.join(DIST, "home");
  const pub = path.join(outDir, "public");
  await cleanSite(outDir);
  // The design kit's working folder (.taste-skill: checker shots, history) is never published.
  await cp(path.join(ROOT, "home"), pub, { recursive: true, filter: (src) => !src.split(path.sep).includes(".taste-skill") });
  const origins = desks.map((d) => [d.localOrigin, d.hostedOrigin]);
  for (const file of ["desks.js", "lost_and_found.hocon", "agent-manifest.json"]) {
    const p = path.join(pub, file);
    await writeFile(p, replaceAll(await readFile(p, "utf8"), origins));
  }
  const manifestPath = path.join(pub, "agent-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (publisherFunded) {
    manifest.llm_router = {
      base_url: `${url}/api/llm/v1`,
      publisher_funded: true,
      mock: false,
      byok_router: "https://api.otari.ai/api/v1",
    };
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const build = spawnSync("node", [path.join(VENDOR, "scripts", "build_network.mjs"), path.join(pub, "lost_and_found.hocon"), "--manifest", manifestPath], { encoding: "utf8" });
  const output = `${build.stdout}${build.stderr}`;
  if (build.status !== 0 || /WARNING|ERROR/.test(output)) throw new Error(`Home build reported problems:\n${output}`);
  const deskOrigins = desks.map((d) => originOf(d.hostedOrigin));
  await writeCommon(outDir, "home", HOME_ROUTES, { connect: [originOf(url), ...deskOrigins], frames: deskOrigins });
  await writeFile(path.join(outDir, "lib", "home-data.mjs"), `// Generated by kit/package.mjs.\nexport const homeOrigin = ${JSON.stringify(new URL(url).origin)};\n`);
}

export async function packageAll(sitesFile) {
  const sites = JSON.parse(await readFile(sitesFile, "utf8"));
  const homeUrl = sites.home.url.replace(/\/$/, "");
  const homeOrigin = new URL(homeUrl).origin;
  const desks = [];
  const vendorUrl = sites.demoVendor ? sites.demoVendor.url.replace(/\/$/, "") : null;
  for (const [id, desk] of Object.entries(sites.desks)) {
    desks.push(await packageDesk(id, desk.url.replace(/\/$/, ""), homeOrigin, vendorUrl));
  }
  if (vendorUrl) await packageVendor();
  await packageHome(homeUrl, desks, sites.publisherFunded !== false);
  return { homeUrl, desks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(ROOT, "deploy", "sites.json");
  const { homeUrl, desks } = await packageAll(file);
  console.log(`Packaged into dist/: home (${homeUrl})${desks.map((d) => `, ${d.id} (${d.url})`).join("")}`);
}
