// Adapters: builtin, csv and mock-vendor (DemoVendor) all follow the same rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { csvRecords, MockVendorSource } from "../kit/server/adapters.mjs";
import { DeskService } from "../kit/server/desk-service.mjs";
import { DeskHttpApi } from "../kit/server/http-api.mjs";
import { MemoryStore } from "../kit/server/stores.mjs";
import { DemoVendorApi } from "../demo-vendor/vendor-api.mjs";

const PEPPER = "test-pepper";
const prepare = (records) => DeskService.prepareItems(records, PEPPER);
const OASIS = JSON.parse(readFileSync("orgs/oasis-mall/desk.config.json", "utf8"));
const vendor = new DemoVendorApi("vendor-key");
// A fetch that reaches DemoVendor's API in-process, as the desk's server would over HTTP.
const vendorFetch = async (url, init) => {
  const out = vendor.handle({ method: "GET", path: new URL(url).pathname, headers: { authorization: init.headers.Authorization } });
  return new Response(out.body, { status: out.status, headers: out.headers });
};

test("DemoVendor: read-only, needs its key, and sends no CORS header (server-to-server only)", () => {
  assert.equal(vendor.handle({ method: "GET", path: "/api/v1/items", headers: {} }).status, 401);
  assert.equal(vendor.handle({ method: "POST", path: "/api/v1/items", headers: { authorization: "Bearer vendor-key" } }).status, 405);
  const ok = vendor.handle({ method: "GET", path: "/api/v1/items", headers: { authorization: "Bearer vendor-key" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers["Access-Control-Allow-Origin"], undefined);
});

test("csv adapter: the Creekline spreadsheet becomes items with question ids", () => {
  const records = csvRecords(readFileSync("orgs/creekline-metro/items.csv", "utf8"), "CM");
  const wallet = records.find((r) => r.id === "CM-2207");
  assert.equal(wallet.foundDaysAgo, 2);
  assert.deepEqual(wallet.questions.map((q) => q.id), ["q1", "q2", "q3"]);
  assert.equal(wallet.questions[2].text.ar, "ما لون البطانة من الداخل؟");
});

test("mock-vendor adapter: maps DemoVendor's format, skips returned items, keeps only hashes", async () => {
  const source = new MockVendorSource({ url: "http://vendor.test", apiKey: "vendor-key", questionMap: OASIS.mockVendor.questionMap, prepare, fetchImpl: vendorFetch });
  const items = await source.getItems();
  assert.deepEqual([...items.keys()].sort(), ["OM-50108", "OM-50112", "OM-50120"]);
  const text = JSON.stringify([...items.values()]);
  assert.ok(!text.includes("cinema ticket") && !text.includes("Cleaning team"), "no readable answers or vendor-only fields");
  assert.equal(items.get("OM-50112").category, "wallet");
});

test("mock-vendor adapter: fails closed with a wrong key (no items, no error to visitors)", async () => {
  const source = new MockVendorSource({ url: "http://vendor.test", apiKey: "wrong", questionMap: OASIS.mockVendor.questionMap, prepare, fetchImpl: vendorFetch });
  assert.equal((await source.getItems()).size, 0);
});

test("mock-vendor adapter: keeps the last good list if DemoVendor goes down", async () => {
  let up = true;
  let t = 0;
  const fetchImpl = async (url, init) => (up ? vendorFetch(url, init) : Promise.reject(new Error("down")));
  const source = new MockVendorSource({ url: "http://vendor.test", apiKey: "vendor-key", questionMap: OASIS.mockVendor.questionMap, prepare, fetchImpl, now: () => t, refreshSeconds: 60 });
  assert.equal((await source.getItems()).size, 3);
  up = false;
  t += 120000;
  assert.equal((await source.getItems()).size, 3);
});

test("a desk on DemoVendor: search shows IDs and questions only; the owner matches; nothing leaks", async () => {
  const source = new MockVendorSource({ url: "http://vendor.test", apiKey: "vendor-key", questionMap: OASIS.mockVendor.questionMap, prepare, fetchImpl: vendorFetch });
  const service = new DeskService({ ...OASIS, pepper: PEPPER }, source, new MemoryStore());
  const api = new DeskHttpApi(service, { staffToken: "s", claimOrigins: [] });
  const bodies = [];
  const call = async (path, sid, method, params) => {
    const out = await api.handle({ method: "POST", path, headers: sid ? { "mcp-session-id": sid } : {}, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    bodies.push(out.body);
    return out;
  };
  const today = new Date();
  const day = (n) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const sid = (await call("/api/mcp-search", null, "initialize", {})).headers["Mcp-Session-Id"];
  const found = JSON.parse(JSON.parse((await call("/api/mcp-search", sid, "tools/call", { name: "search_items", arguments: { category: "wallet", colour: "black", date_from: day(3), date_to: day(2) } })).body).result.content[0].text);
  assert.deepEqual(found.candidates.map((c) => c.item_id), ["OM-50112"]);
  const vsid = (await call("/api/mcp-verify", null, "initialize", {})).headers["Mcp-Session-Id"];
  const match = JSON.parse(JSON.parse((await call("/api/mcp-verify", vsid, "tools/call", { name: "verify_ownership", arguments: { item_id: "OM-50112", answers: { q1: "a movie ticket", q2: "the zip is broken" } } })).body).result.content[0].text);
  assert.equal(match.result, "match");
  const all = bodies.join("\n").toLowerCase();
  for (const secret of ["cinema ticket", "broken zip", "food court", "cleaning team", "unicorn"]) assert.ok(!all.includes(secret), `${secret} leaked`);
});
