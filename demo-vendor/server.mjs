#!/usr/bin/env node
// Run DemoVendor locally:  node demo-vendor/server.mjs --port 8090
// The API key comes from DEMO_VENDOR_API_KEY, or a fixed development key.
import http from "node:http";
import { DemoVendorApi } from "./vendor-api.mjs";

const args = process.argv.slice(2);
const port = Number(args.includes("--port") ? args[args.indexOf("--port") + 1] : 8090);
const key = process.env.DEMO_VENDOR_API_KEY || "demo-vendor-dev-key";
const api = new DemoVendorApi(key);
http.createServer((req, res) => {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = String(v);
  const out = api.handle({ method: req.method, path: new URL(req.url, "http://x").pathname, headers });
  res.writeHead(out.status, out.headers).end(out.body);
  console.log(`${req.method} ${req.url} -> ${out.status}`);
}).listen(port, "127.0.0.1", () => console.log(`DemoVendor (fictional) API on http://127.0.0.1:${port}/`));
