#!/usr/bin/env node
// Start a new desk from a few answers. Writes orgs/<id>/desk.config.json and an empty
// item list, then builds the desk's site with the Desk Kit.
//
//   node kit/new-desk.mjs oasis-mall --name "Oasis Mall" --name-ar "واحة مول" \
//     --kind "Shopping mall" --covers "Items found anywhere in Oasis Mall." \
//     --prefix OM --colour "#0b6e4f" --port 8085
//
// Then edit desk.config.json (Arabic texts, limits), start it with
//   node kit/dev-server.mjs orgs/oasis-mall --port 8085
// and log items on its staff page.
import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { buildDesk } from "./build-desk.mjs";

const args = process.argv.slice(2);
const id = args[0];
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
if (!id || !/^[a-z0-9-]+$/.test(id)) {
  console.error("Usage: node kit/new-desk.mjs <id-with-dashes> --name \"Name\" --kind \"Kind\" --covers \"What it covers.\" [--name-ar ..] [--prefix XX] [--colour #hex] [--port 8085]");
  process.exit(2);
}
const orgDir = path.join("orgs", id);
try {
  await access(orgDir);
  console.error(`${orgDir} already exists. Edit its desk.config.json and run: node kit/build-desk.mjs ${orgDir}`);
  process.exit(2);
} catch { /* new desk */ }

const name = opt("name", id);
const snake = id.replace(/-/g, "_");
const config = {
  id,
  name: { en: name, ar: opt("name-ar", name) },
  kind: { en: opt("kind", "Venue"), ar: opt("kind-ar", opt("kind", "Venue")) },
  covers: { en: opt("covers", `Items found at ${name}.`), ar: opt("covers-ar", opt("covers", `Items found at ${name}.`)) },
  network: `${snake}_desk`,
  agent: `${snake}_desk_agent`,
  publicUrl: `http://localhost:${opt("port", "8085")}`,
  claimOrigins: ["http://127.0.0.1:8080"],
  itemPrefix: opt("prefix", id.slice(0, 2).toUpperCase()),
  theme: { primary: opt("colour", "#2f4858"), bg: "#f6f7f9" },
  limits: { attemptsPerSession: 3, attemptsPerItemPerDay: 10, lockAfterFailures: 3, searchesPerSession: 20 },
  matching: { minCorrect: 2 },
  claim: { verificationTtlMinutes: 30, codeTtlHours: 72 },
};
await mkdir(orgDir, { recursive: true });
await writeFile(path.join(orgDir, "desk.config.json"), `${JSON.stringify(config, null, 2)}\n`);
await writeFile(path.join(orgDir, "demo-items.json"), `${JSON.stringify({ _note: "Seed items. Real desks log items on the staff page instead.", items: [] }, null, 2)}\n`);
const { outDir } = await buildDesk({ orgDir });
console.log(`New desk ready in ${orgDir} (site in ${outDir}).`);
console.log(`Run it:   node kit/dev-server.mjs ${orgDir} --port ${opt("port", "8085")}`);
console.log("To let the home site search it, add it to home/desks.js and home/lost_and_found.hocon, then npm run build.");
