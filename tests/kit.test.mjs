// Desk Kit tests: a brand-new desk builds from one config file, passes the spec skill's
// checks, and its public files hold nothing private.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildDesk } from "../kit/build-desk.mjs";

async function newDeskConfig(dir, overrides = {}) {
  const config = {
    id: "oasis-mall",
    name: { en: "Oasis <Mall>", ar: "واحة مول" },
    kind: { en: "Shopping mall", ar: "مركز تسوق" },
    covers: { en: "Items found anywhere in Oasis Mall.", ar: "الأغراض الموجودة في أي مكان في واحة مول." },
    network: "oasis_mall_desk",
    agent: "oasis_mall_desk_agent",
    publicUrl: "http://localhost:8085",
    claimOrigins: ["http://127.0.0.1:8080"],
    itemPrefix: "OM",
    theme: { primary: "#0b6e4f" },
    ...overrides,
  };
  await writeFile(path.join(dir, "desk.config.json"), JSON.stringify(config));
  await writeFile(path.join(dir, "demo-items.json"), JSON.stringify({ items: [{ id: "OM-1", category: "wallet", colour: "black", foundDaysAgo: 1, area: "Food court table 12", questions: [{ id: "q1", text: { en: "Q" }, answers: ["secret-answer-xyz"] }] }] }));
  return config;
}

test("a new desk builds from one config file and passes the spec checks", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "desk-"));
  await newDeskConfig(dir);
  const { outDir } = await buildDesk({ orgDir: dir });
  const files = await readdir(outDir);
  for (const f of ["index.html", "staff.html", "agent-manifest.json", "oasis_mall_desk.hocon", "oasis_mall_desk.network.json", "links.json", "runtime", "desk-strings.json"]) {
    assert.ok(files.includes(f), `${f} missing`);
  }
  const manifest = JSON.parse(await readFile(path.join(outDir, "agent-manifest.json"), "utf8"));
  assert.equal(manifest.networks[0].name, "oasis_mall_desk");
  assert.deepEqual(manifest.allowed_peers, ["http://localhost:8085"]);
  const network = JSON.parse(await readFile(path.join(outDir, "oasis_mall_desk.network.json"), "utf8"));
  assert.equal(network.tools.length, 2, "front agent + ownership checker");
  assert.equal(network.tools[0].tools.find((t) => t.url).url, "http://localhost:8085/api/mcp-search");
  assert.equal(network.tools[1].tools[0].url, "http://localhost:8085/api/mcp-verify");
});

test("the same config builds a hosted copy with its https address", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "desk-"));
  await newDeskConfig(dir);
  const out = path.join(dir, "hosted");
  await buildDesk({ orgDir: dir, publicUrl: "https://oasis-desk.example", out });
  const manifest = JSON.parse(await readFile(path.join(out, "agent-manifest.json"), "utf8"));
  assert.deepEqual(manifest.allowed_peers, ["https://oasis-desk.example"]);
});

test("public files hold no item details, and names are HTML-escaped", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "desk-"));
  await newDeskConfig(dir);
  const { outDir } = await buildDesk({ orgDir: dir });
  for (const f of ["index.html", "staff.html", "agent-manifest.json", "oasis_mall_desk.network.json", "desk-strings.json", "site.js"]) {
    const text = await readFile(path.join(outDir, f), "utf8");
    assert.ok(!text.includes("secret-answer-xyz"), `${f} leaks an answer`);
    assert.ok(!text.includes("Food court table 12"), `${f} leaks an internal note`);
  }
  const html = await readFile(path.join(outDir, "index.html"), "utf8");
  assert.ok(html.includes("Oasis &lt;Mall&gt;") && !html.includes("Oasis <Mall>"));
});

test("a config missing a required field is refused", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "desk-"));
  await newDeskConfig(dir, { network: "" });
  await assert.rejects(buildDesk({ orgDir: dir }), /network/);
});
