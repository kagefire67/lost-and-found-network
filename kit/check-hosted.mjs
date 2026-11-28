#!/usr/bin/env node
// After deploying: check every hosted site the way another site's browser would.
//   node kit/check-hosted.mjs deploy/sites.json
// Runs the spec skill's check_partner.mjs on each desk (as called from the home site) and
// on the home site, then pings each desk's MCP server and the home site's model route.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const sites = JSON.parse(await readFile(process.argv[2] || "deploy/sites.json", "utf8"));
const home = sites.home.url.replace(/\/$/, "");
let failed = 0;
const run = (args) => {
  const out = spawnSync("node", ["vendor/agentify-website/scripts/check_partner.mjs", ...args], { encoding: "utf8" });
  const last = `${out.stdout}${out.stderr}`.trim().split("\n").pop();
  console.log(`${out.status === 0 ? "OK  " : "FAIL"} ${last}`);
  if (out.status !== 0) failed += 1;
};
const networks = { "sandline-taxi": "sandline_taxi_desk", "creekline-metro": "creekline_metro_desk", "oasis-mall": "oasis_mall_desk" };
for (const [id, desk] of Object.entries(sites.desks)) {
  const url = desk.url.replace(/\/$/, "");
  run([`${url}/${networks[id] || `${id.replace(/-/g, "_")}_desk`}`, "--origin", new URL(home).origin]);
  const init = await fetch(`${url}/api/mcp-search`, { method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(home).origin }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) }).catch((e) => ({ ok: false, status: e.message, headers: new Headers() }));
  const ok = init.ok && init.headers.get("mcp-session-id");
  console.log(`${ok ? "OK  " : "FAIL"} ${id} MCP server: ${ok ? "answers initialize with a session id" : `HTTP ${init.status}`}`);
  if (!ok) failed += 1;
}
run([`${home}/lost_and_found`]);
const models = await fetch(`${home}/api/llm/v1/models`, { headers: { Origin: new URL(home).origin } }).catch(() => null);
const modelsOk = models && models.ok;
console.log(`${modelsOk ? "OK  " : "FAIL"} home model route: ${modelsOk ? "configured" : `HTTP ${models ? models.status : "unreachable"} (check the LLM_* settings)`}`);
if (!modelsOk) failed += 1;
console.log(failed ? `${failed} problem(s).` : "All hosted sites look right.");
process.exit(failed ? 1 : 0);
