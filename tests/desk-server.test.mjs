// Desk server tests: the security rules the whole project depends on.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DeskService } from "../kit/server/desk-service.mjs";
import { DeskHttpApi } from "../kit/server/http-api.mjs";
import { MemoryStore } from "../kit/server/stores.mjs";

const CONFIG = JSON.parse(readFileSync("orgs/sandline-taxi/desk.config.json", "utf8"));
const RECORDS = JSON.parse(readFileSync("orgs/sandline-taxi/demo-items.json", "utf8")).items;
const PEPPER = "test-pepper";
const HOME = "http://127.0.0.1:8080";
const STAFF = "staff-secret-for-tests";

/** A fresh desk with an in-memory store, a fixed clock, and a log of every response body. */
function makeDesk() {
  const now = () => new Date("2026-11-27T10:00:00Z");
  const items = DeskService.prepareItems(RECORDS, PEPPER, now());
  const service = new DeskService({ ...CONFIG, pepper: PEPPER }, items, new MemoryStore(() => now().getTime()), now);
  const api = new DeskHttpApi(service, { staffToken: STAFF, claimOrigins: CONFIG.claimOrigins });
  const bodies = [];
  const call = async (path, { method = "POST", body = null, headers = {} } = {}) => {
    const out = await api.handle({ method, path, headers, body: body === null ? "" : JSON.stringify(body) });
    bodies.push(out.body);
    return out;
  };
  // An MCP client: initialize once, then call tools with the session header.
  const mcpSession = async () => {
    const init = await call("/api/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, headers: { origin: HOME } });
    const sid = init.headers["Mcp-Session-Id"];
    let id = 1;
    return async (name, args) => {
      id += 1;
      const out = await call("/api/mcp", { body: { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }, headers: { "mcp-session-id": sid } });
      return JSON.parse(JSON.parse(out.body).result.content[0].text);
    };
  };
  return { service, api, call, mcpSession, bodies };
}

const WALLET_SEARCH = { category: "black leather wallet", colour: "اسود", date_from: "2026-11-24", date_to: "2026-11-25" };
const OWNER = { q1: "There's my gym card and a receipt", q2: "my initials MS are embossed", q3: "I think the inside is red" };
const SCAMMER = { q1: "a bank card", q2: "no marks", q3: "black" };

test("MCP: initialize returns a session id the browser is allowed to read", async () => {
  const { call } = makeDesk();
  const out = await call("/api/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } });
  assert.equal(out.status, 200);
  assert.ok(out.headers["Mcp-Session-Id"]);
  assert.match(out.headers["Access-Control-Expose-Headers"], /Mcp-Session-Id/);
  assert.equal(out.headers["Access-Control-Allow-Origin"], "*");
  assert.equal(JSON.parse(out.body).result.protocolVersion, "2025-06-18");
});

test("MCP: calls without a server-issued session are refused", async () => {
  const { call } = makeDesk();
  const out = await call("/api/mcp", { body: { jsonrpc: "2.0", id: 2, method: "tools/list" }, headers: { "mcp-session-id": "made-up" } });
  assert.equal(out.status, 404);
});

test("MCP: preflight allows the headers the runtime sends", async () => {
  const { call } = makeDesk();
  const out = await call("/api/mcp", { method: "OPTIONS" });
  assert.equal(out.status, 204);
  assert.match(out.headers["Access-Control-Allow-Headers"], /MCP-Protocol-Version/);
  assert.match(out.headers["Access-Control-Allow-Headers"], /Mcp-Session-Id/);
});

test("least privilege: each narrow MCP address lists and runs only its own tool", async () => {
  const { call } = makeDesk();
  for (const [path, own, other] of [["/api/mcp-search", "search_items", "verify_ownership"], ["/api/mcp-verify", "verify_ownership", "search_items"]]) {
    const init = await call(path, { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } });
    const sid = init.headers["Mcp-Session-Id"];
    const list = JSON.parse((await call(path, { body: { jsonrpc: "2.0", id: 2, method: "tools/list" }, headers: { "mcp-session-id": sid } })).body);
    assert.deepEqual(list.result.tools.map((t) => t.name), [own]);
    const refused = JSON.parse((await call(path, { body: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: other, arguments: {} } }, headers: { "mcp-session-id": sid } })).body);
    assert.equal(refused.error.code, -32602);
  }
});

test("search finds the wallet from general fields (English and Arabic) and returns no details", async () => {
  const { mcpSession } = makeDesk();
  const tool = await mcpSession();
  const result = await tool("search_items", WALLET_SEARCH);
  assert.equal(result.ok, true);
  assert.deepEqual(result.candidates.map((c) => c.item_id), ["ST-1042"]);
  const candidate = result.candidates[0];
  assert.deepEqual(Object.keys(candidate).sort(), ["category", "found_on", "item_id", "questions", "status"]);
  assert.equal(candidate.questions.length, 3);
});

test("search refuses missing dates and over-wide ranges", async () => {
  const { mcpSession } = makeDesk();
  const tool = await mcpSession();
  assert.equal((await tool("search_items", { category: "wallet" })).ok, false);
  assert.equal((await tool("search_items", { category: "wallet", date_from: "2026-01-01", date_to: "2026-11-27" })).ok, false);
});

test("the real owner gets a match with 2 of 3 details, even phrased loosely", async () => {
  const { mcpSession } = makeDesk();
  const tool = await mcpSession();
  const result = await tool("verify_ownership", { item_id: "ST-1042", answers: { q1: OWNER.q1, q3: "أحمر" } });
  assert.equal(result.result, "match");
  assert.ok(result.verification_token.length > 20);
});

test("a wrong answer says only no_match, never which detail was wrong", async () => {
  const { mcpSession } = makeDesk();
  const tool = await mcpSession();
  const result = await tool("verify_ownership", { item_id: "ST-1042", answers: { q1: OWNER.q1, q2: "none", q3: "black" } });
  assert.deepEqual(Object.keys(result).sort(), ["attempts_left", "message", "result"]);
  assert.equal(result.result, "no_match");
  assert.equal(result.attempts_left, 2);
});

test("scammer: no match twice, then the item locks and staff get an alert", async () => {
  const { mcpSession, call } = makeDesk();
  const tool = await mcpSession();
  assert.equal((await tool("verify_ownership", { item_id: "ST-1042", answers: SCAMMER })).result, "no_match");
  assert.equal((await tool("verify_ownership", { item_id: "ST-1042", answers: SCAMMER })).result, "no_match");
  assert.equal((await tool("verify_ownership", { item_id: "ST-1042", answers: SCAMMER })).result, "locked");
  // Even the right answers do not work on a locked item, from any session.
  const owner = await mcpSession();
  assert.equal((await owner("verify_ownership", { item_id: "ST-1042", answers: OWNER })).result, "locked");
  const alerts = JSON.parse((await call("/api/staff/alerts", { method: "GET", headers: { authorization: `Bearer ${STAFF}` } })).body).alerts;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].item_id, "ST-1042");
});

test("new sessions cannot get around the per-item daily limit", async () => {
  // Spread wrong guesses on the phone over 11 new sessions, 1 each. The lockout would
  // stop them first (3 failures), so raise it here to reach the daily limit (10).
  const desk = makeDesk();
  desk.service.config.limits.lockAfterFailures = 100;
  let last;
  for (let i = 0; i < 11; i += 1) {
    const tool = await desk.mcpSession();
    last = await tool("verify_ownership", { item_id: "ST-1043", answers: { q1: "dog" } });
  }
  assert.equal(last.result, "no_attempts_left");
});

test("claim: a match gives one claim code, single use, redeemed once by staff", async () => {
  const { mcpSession, call } = makeDesk();
  const tool = await mcpSession();
  const match = await tool("verify_ownership", { item_id: "ST-1042", answers: OWNER });
  const claimBody = { item_id: "ST-1042", verification_token: match.verification_token, name: "Test Owner", phone: "+971 50 000 0000" };
  const first = JSON.parse((await call("/api/claim", { body: claimBody, headers: { origin: HOME } })).body);
  assert.equal(first.ok, true);
  assert.match(first.claim_code, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  // The token is single use.
  const second = JSON.parse((await call("/api/claim", { body: claimBody, headers: { origin: HOME } })).body);
  assert.equal(second.ok, false);
  // The claimed item no longer shows up in searches.
  assert.equal((await tool("search_items", WALLET_SEARCH)).candidates.length, 0);
  // Staff redeem it once; the second time it is refused.
  const staff = { authorization: `Bearer ${STAFF}` };
  const redeemed = JSON.parse((await call("/api/staff/redeem", { body: { code: first.claim_code.toLowerCase() }, headers: staff })).body);
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.name, "Test Owner");
  assert.equal(JSON.parse((await call("/api/staff/redeem", { body: { code: first.claim_code }, headers: staff })).body).ok, false);
});

test("claim: only the listed home sites may create claims", async () => {
  const { call } = makeDesk();
  const out = await call("/api/claim", { body: { item_id: "ST-1042", verification_token: "x", name: "A", phone: "0500000000" }, headers: { origin: "https://evil.example" } });
  assert.equal(out.status, 403);
  assert.equal(out.headers["Access-Control-Allow-Origin"], undefined);
});

test("staff routes need the staff token", async () => {
  const { call } = makeDesk();
  assert.equal((await call("/api/staff/alerts", { method: "GET" })).status, 401);
  assert.equal((await call("/api/staff/alerts", { method: "GET", headers: { authorization: "Bearer wrong" } })).status, 401);
});

test("no response ever contains a hidden answer or the internal item notes", async () => {
  const desk = makeDesk();
  const tool = await desk.mcpSession();
  await tool("search_items", WALLET_SEARCH);
  await tool("search_items", { category: "phone", date_from: "2026-11-20", date_to: "2026-11-27" });
  await tool("search_items", { category: "bag", date_from: "2026-11-20", date_to: "2026-11-27" });
  await tool("verify_ownership", { item_id: "ST-1043", answers: { q1: "dog" } });
  await desk.call("/api/mcp", { body: { jsonrpc: "2.0", id: 9, method: "tools/list" }, headers: {} });
  const all = desk.bodies.join("\n").toLowerCase();
  for (const record of RECORDS) {
    assert.ok(!all.includes(record.area.toLowerCase()), `area of ${record.id} leaked`);
    for (const q of record.questions) {
      for (const answer of q.answers) {
        // Skip words that also appear in questions or tool text by coincidence.
        if (answer.length < 5) continue;
        assert.ok(!all.includes(answer.toLowerCase()), `answer "${answer}" leaked`);
      }
    }
  }
});

test("the prepared items keep only hashes, never readable answers", () => {
  const items = DeskService.prepareItems(RECORDS, PEPPER);
  const text = JSON.stringify(items);
  assert.ok(!text.includes("gym card"));
  assert.ok(!text.includes("falcon"));
});

test("staff log a found item; it is searchable and verifiable, and stored only as hashes", async () => {
  const { call, mcpSession, service } = makeDesk();
  const staff = { authorization: `Bearer ${STAFF}` };
  const logged = JSON.parse((await call("/api/staff/items", { headers: staff, body: {
    category: "keys", colour: "silver", foundOn: "2026-11-26", area: "Cab 300",
    questions: [
      { text: { en: "What is on the key ring?", ar: "ماذا يوجد في الميدالية؟" }, answers: ["tiny football", "football"] },
      { text: "How many keys are there?", answers: "three|3" },
    ],
  } })).body);
  assert.equal(logged.ok, true);
  assert.match(logged.item_id, /^ST-\d+$/);
  const stored = JSON.stringify(await service.store.get(`item:${logged.item_id}`));
  assert.ok(!stored.includes("football"), "answers must be stored hashed");
  const tool = await mcpSession();
  const found = await tool("search_items", { category: "key", date_from: "2026-11-25", date_to: "2026-11-26" });
  assert.deepEqual(found.candidates.map((c) => c.item_id), [logged.item_id]);
  const ar = await tool("search_items", { category: "مفاتيح", date_from: "2026-11-25", date_to: "2026-11-26", lang: "ar" });
  assert.equal(ar.candidates[0].questions[0].text, "ماذا يوجد في الميدالية؟");
  assert.equal((await tool("verify_ownership", { item_id: logged.item_id, answers: { q1: "a tiny football", q2: "3" } })).result, "match");
});

test("staff: logging refuses items without enough hidden-detail questions", async () => {
  const { call } = makeDesk();
  const out = JSON.parse((await call("/api/staff/items", { headers: { authorization: `Bearer ${STAFF}` }, body: { category: "bag", questions: [{ text: "Colour?", answers: ["red"] }] } })).body);
  assert.equal(out.ok, false);
});

test("staff: the item list never contains answers, and unlock reopens a locked item", async () => {
  const { call, mcpSession } = makeDesk();
  const staff = { authorization: `Bearer ${STAFF}` };
  const tool = await mcpSession();
  for (let i = 0; i < 3; i += 1) await tool("verify_ownership", { item_id: "ST-1042", answers: SCAMMER });
  const list = (await call("/api/staff/items", { method: "GET", headers: staff })).body;
  assert.ok(!list.toLowerCase().includes("gym card") && !list.includes("maroon"));
  assert.equal(JSON.parse(list).items.find((i) => i.item_id === "ST-1042").status, "locked");
  assert.equal(JSON.parse((await call("/api/staff/unlock", { headers: staff, body: { item_id: "ST-1042" } })).body).ok, true);
  const owner = await mcpSession();
  assert.equal((await owner("verify_ownership", { item_id: "ST-1042", answers: OWNER })).result, "match");
});

test("demo items reset themselves after demoResetMinutes; staff-logged items never do", async () => {
  let t = new Date("2026-11-27T10:00:00Z").getTime();
  const now = () => new Date(t);
  const items = DeskService.prepareItems(RECORDS, PEPPER, now());
  const service = new DeskService({ ...CONFIG, pepper: PEPPER, demoResetMinutes: 60 }, items, new MemoryStore(() => t), now);
  const sid = await service.startSession();
  for (let i = 0; i < 3; i += 1) await service.verifyOwnership(sid, { item_id: "ST-1042", answers: SCAMMER });
  assert.equal(await service.itemStatus("ST-1042"), "locked");
  const logged = await service.logItem({ category: "keys", questions: [{ text: "a", answers: ["x"] }, { text: "b", answers: ["y"] }] });
  const sid2 = await service.startSession();
  for (let i = 0; i < 3; i += 1) await service.verifyOwnership(sid2, { item_id: logged.item_id, answers: { q1: "no", q2: "no" } });
  assert.equal(await service.itemStatus(logged.item_id), "locked");
  t += 61 * 60 * 1000;
  assert.equal(await service.itemStatus("ST-1042"), "held", "the demo item is back for the next tester");
  assert.equal(await service.itemStatus(logged.item_id), "locked", "a real item stays locked until staff unlock it");
});

test("each visitor gets their own copy of the demo items; staff-logged items are shared", async () => {
  const now = () => new Date("2026-11-27T10:00:00Z");
  const items = DeskService.prepareItems(RECORDS, PEPPER, now());
  const service = new DeskService({ ...CONFIG, pepper: PEPPER, demoResetMinutes: 10 }, items, new MemoryStore(() => now().getTime()), now);
  const A = "203.0.113.5";
  const B = "198.51.100.7";
  const search = { category: "wallet", date_from: "2026-11-20", date_to: "2026-11-27" };
  const ids = async (ip) => (await service.searchItems(await service.startSession(), search, ip)).candidates.map((c) => c.item_id);

  // Visitor A claims ST-1042.
  const sid = await service.startSession();
  const match = await service.verifyOwnership(sid, { item_id: "ST-1042", answers: OWNER }, A);
  assert.equal(match.result, "match");
  const claim = await service.createClaim({ item_id: "ST-1042", verification_token: match.verification_token, name: "Test", phone: "+971500000000" });
  assert.equal(claim.ok, true);
  assert.ok(!(await ids(A)).includes("ST-1042"), "A's copy is claimed");
  assert.ok((await ids(B)).includes("ST-1042"), "B still sees the item");
  const sidB = await service.startSession();
  assert.equal((await service.verifyOwnership(sidB, { item_id: "ST-1042", answers: OWNER }, B)).result, "match", "B can still claim it");

  // Visitor A locks their copy of ST-1043; B's copy is untouched.
  for (let i = 0; i < 2; i += 1) {
    const s = await service.startSession();
    for (let j = 0; j < 3; j += 1) await service.verifyOwnership(s, { item_id: "ST-1043", answers: SCAMMER }, A);
  }
  assert.equal(await service.itemStatus(service.scopeFor("ST-1043", A)), "locked");
  assert.equal(await service.itemStatus(service.scopeFor("ST-1043", B)), "held");
  // Staff see the lock and can unlock it.
  const staffRow = (await service.staffItems()).find((r) => r.item_id === "ST-1043");
  assert.equal(staffRow.status, "locked");
  await service.unlockItem("ST-1043");
  assert.equal(await service.itemStatus(service.scopeFor("ST-1043", A)), "held");

  // A real item has one state for everyone.
  const logged = await service.logItem({ category: "keys", questions: [{ text: "a", answers: ["x"] }, { text: "b", answers: ["y"] }] });
  assert.equal(service.scopeFor(logged.item_id, A), logged.item_id);
});
