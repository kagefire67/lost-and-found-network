// M1 tests: both sites build cleanly, the home site is linked to the Sandline desk
// consistently everywhere, and the home site's one action returns what agents need.
// Run with: npm test   (Node's built-in test runner, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Desks } from "../home/desks.js";
import { registerActions } from "../home/site-actions.js";

const BUILD = "vendor/agentify-website/scripts/build_network.mjs";
const SITES = [
  ["home/lost_and_found.hocon", "home/agent-manifest.json"],
  ["orgs/sandline-taxi/public/sandline_taxi_desk.hocon", "orgs/sandline-taxi/public/agent-manifest.json"],
  ["orgs/creekline-metro/public/creekline_metro_desk.hocon", "orgs/creekline-metro/public/agent-manifest.json"],
];

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

for (const [hocon, manifest] of SITES) {
  test(`${hocon} passes the skill's build check with no warnings`, () => {
    // execFileSync throws if the check exits with an error.
    const out = execFileSync("node", [BUILD, hocon, "--manifest", manifest, "--check"], { encoding: "utf8" });
    assert.doesNotMatch(out, /WARNING|ERROR/);
  });
}

test("the home network has at least 2 agents (a conformance check)", () => {
  const network = readJson("home/lost_and_found.network.json");
  assert.ok(network.tools.length >= 2);
});

test("every desk URL matches the hocon tools, link_labels and allowed_peers", () => {
  const network = readJson("home/lost_and_found.network.json");
  const manifest = readJson("home/agent-manifest.json");
  const front = network.tools.find((agent) => agent.name === "search_coordinator");
  for (const desk of Desks.LIST) {
    assert.ok(front.tools.includes(desk.networkUrl), `${desk.networkUrl} not in the coordinator's tools`);
    assert.ok(network.link_labels[desk.networkUrl], `${desk.networkUrl} has no consent-card label`);
    assert.ok(manifest.allowed_peers.includes(new URL(desk.networkUrl).origin), `${desk.networkUrl} origin not allowed`);
  }
});

test("each desk publishes the exact network name the home site asks for, and lists the home site for claims", () => {
  for (const desk of Desks.LIST) {
    const manifest = readJson(`orgs/${desk.id}/public/agent-manifest.json`);
    const config = readJson(`orgs/${desk.id}/desk.config.json`);
    assert.deepEqual(manifest.networks.map((n) => n.name), [new URL(desk.networkUrl).pathname.slice(1)]);
    assert.equal(config.id, desk.id);
    assert.equal(new URL(desk.claimUrl).origin, new URL(desk.networkUrl).origin);
    assert.ok(config.claimOrigins.includes("http://127.0.0.1:8080"));
  }
});

test("today's date comes in both forms the agents need", () => {
  // 24 Nov 2026 is a Tuesday. Months are 0-based in JavaScript.
  assert.deepEqual(Desks.today(new Date(2026, 10, 24)), { date: "2026-11-24", label: "Tue, Nov 24, 2026" });
});

test("website_get_desks is a read action that returns copies, without the page-only claim address", async () => {
  const registered = [];
  registerActions({ register: (definition) => registered.push(definition) });
  assert.deepEqual(registered.map((a) => `${a.name}:${a.effect}`), ["get_desks:read", "create_claim:irreversible"]);
  const action = registered[0];
  assert.equal(action.name, "get_desks");
  assert.equal(action.effect, "read");
  const result = await action.execute({});
  assert.match(result.today.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(result.desks.length, Desks.LIST.length);
  assert.equal(result.desks[0].claimUrl, undefined);
  result.desks[0].name = "changed";
  assert.notEqual(Desks.LIST[0].name, "changed", "the action must return copies, not live data");
});

test("create_claim never takes personal details as arguments", () => {
  const registered = [];
  registerActions({ register: (definition) => registered.push(definition) });
  const claim = registered.find((a) => a.name === "create_claim");
  assert.deepEqual(Object.keys(claim.inputSchema.properties).sort(), ["desk_id", "item_id", "verification_token"]);
  assert.equal(claim.inputSchema.additionalProperties, false);
});

test("agents are told never to send hidden details or personal data to a desk", () => {
  const home = readJson("home/lost_and_found.network.json");
  const coordinator = home.tools.find((agent) => agent.name === "search_coordinator").instructions;
  assert.match(home.commondefs.replacement_strings.privacy_rules, /Never put them in a search/);
  assert.match(home.commondefs.replacement_strings.privacy_rules, /Never ask for or send a name, phone/);
  assert.match(coordinator, /\{privacy_rules\}/);
  assert.match(coordinator, /\{partner_rules\}/);
});
