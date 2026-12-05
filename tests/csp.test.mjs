// The Content-Security-Policy the packager writes into each vercel.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pageCsp, SETTINGS_ORIGINS } from "../kit/package.mjs";

const runtime = (f) => readFileSync(new URL(`../vendor/agentify-website/runtime/${f}`, import.meta.url), "utf8");

test("every address the runtime's settings panel calls is allowed", () => {
  const urls = [
    ...[...runtime("ui.js").matchAll(/router:\s*"(https:\/\/[^"]+)"/g)].map((m) => m[1]),
    ...[...runtime("otari-connect.js").matchAll(/static (?:ROUTER|EU_ROUTER|TOKEN_URL) = "([^"]+)"/g)].map((m) => m[1]),
    ...[...runtime("openrouter-connect.js").matchAll(/static (?:ROUTER|KEYS_URL) = "([^"]+)"/g)].map((m) => m[1]),
  ];
  assert.ok(urls.length >= 7, `found ${urls.length}`);
  for (const url of urls) assert.ok(SETTINGS_ORIGINS.includes(new URL(url).origin), `${url} is not allowed`);
});

test("pages run only their own scripts and listed inline ones, and are not framed", () => {
  const csp = pageCsp({ scriptHashes: ["'sha256-abc='"], connect: ["https://desk.example"], frames: ["https://desk.example"] });
  const directive = (name) => csp.split("; ").find((d) => d.startsWith(`${name} `));
  assert.equal(directive("script-src"), "script-src 'self' 'sha256-abc='");
  assert.ok(!/unsafe-eval/.test(csp));
  assert.match(directive("connect-src"), /'self' https:\/\/desk\.example/);
  assert.equal(directive("object-src"), "object-src 'none'");
  assert.equal(directive("frame-ancestors"), "frame-ancestors 'none'");
  const bridge = pageCsp({ scriptHashes: [], connect: [], frames: [], framed: true });
  assert.ok(!bridge.includes("frame-ancestors"), "other agent sites can frame the action bridge");
});

test("the real deployment's policy names each desk exactly", async () => {
  const { execFileSync } = await import("node:child_process");
  execFileSync("node", ["kit/package.mjs", "deploy/sites.json"], { cwd: new URL("..", import.meta.url) });
  const sites = JSON.parse(readFileSync(new URL("../deploy/sites.json", import.meta.url), "utf8"));
  const home = JSON.parse(readFileSync(new URL("../dist/home/vercel.json", import.meta.url), "utf8"));
  const csp = home.headers.find((h) => h.source.includes("(?!api/|bridge/")).headers[0].value;
  const connect = csp.split("; ").find((d) => d.startsWith("connect-src ")).split(" ");
  for (const desk of Object.values(sites.desks)) assert.ok(connect.includes(new URL(desk.url).origin), desk.url);
  assert.ok(!connect.includes("http:") && !connect.includes("https:"), "no whole-scheme sources when hosted");
  for (const id of Object.keys(sites.desks)) {
    const desk = JSON.parse(readFileSync(new URL(`../dist/${id}/vercel.json`, import.meta.url), "utf8"));
    assert.ok(desk.headers.some((h) => h.headers.some((x) => x.key === "Content-Security-Policy" && x.value.includes("frame-ancestors 'none'"))), id);
  }
});
