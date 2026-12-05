// Load one desk from its folder: orgs/<desk>/desk.config.json and its items.
//
// The folder layout keeps private data out of reach of the web server:
//   orgs/<desk>/desk.config.json   settings (public-safe; no secrets in it)
//   orgs/<desk>/demo-items.json    FAKE demo items, with readable answers (see below)
//   orgs/<desk>/public/            the only folder a web server may serve
//
// Secrets come from environment variables, never from files in the repository:
//   DESK_PEPPER   long random text used to hash answers (required when hosted)
//   STAFF_TOKEN   the staff page password (required for staff routes)
//   KV_REST_API_URL / KV_REST_API_TOKEN   the Upstash Redis store (when hosted)
import { readFile } from "node:fs/promises";
import path from "node:path";
import { makeSource } from "./adapters.mjs";
import { DeskService } from "./desk-service.mjs";
import { DeskHttpApi } from "./http-api.mjs";
import { Secrets } from "./secrets.mjs";
import { storeFromEnv } from "./stores.mjs";

/**
 * :param orgDir: The desk's folder, such as "orgs/sandline-taxi".
 * :param env: Environment variables (process.env).
 * :return: {config, service, api}
 */
export async function loadDesk(orgDir, env = process.env) {
  const config = JSON.parse(await readFile(path.join(orgDir, "desk.config.json"), "utf8"));
  return createDesk(config, await readDeskData(orgDir, config), env);
}

/**
 * Read the files the desk's adapter needs: demo-items.json (builtin) or the CSV (csv).
 * mock-vendor reads nothing here: it asks DemoVendor's API when the server runs.
 */
export async function readDeskData(orgDir, config) {
  const adapter = config.adapter || "builtin";
  if (adapter === "builtin") return { records: JSON.parse(await readFile(path.join(orgDir, "demo-items.json"), "utf8")).items };
  if (adapter === "csv") return { csvText: await readFile(path.join(orgDir, config.csvFile || "items.csv"), "utf8") };
  return {};
}

/**
 * Build a desk from already-loaded data (used when hosted, where the data is bundled).
 *
 * :param config: The desk config.
 * :param data: What readDeskData read: {records} or {csvText}; an array means {records}.
 * :param env: Environment variables.
 * :return: {config, service, api}
 */
export function createDesk(config, data, env = process.env) {
  const pepper = env.DESK_PEPPER || Secrets.DEV_PEPPER;
  if (!env.DESK_PEPPER && env.VERCEL) {
    throw new Error("DESK_PEPPER is not set. Set a long random value in the hosting dashboard.");
  }
  // The adapter hashes answers as soon as it reads them. The server keeps only hashes.
  const prepare = (records) => DeskService.prepareItems(records, pepper);
  const items = makeSource(config, Array.isArray(data) ? { records: data } : data, env, prepare);
  const store = storeFromEnv(env, config.id);
  // DEMO_RESET_MINUTES lets the host shorten the demo reset (say during judging) without a rebuild.
  const reset = Number(env.DEMO_RESET_MINUTES);
  const demoResetMinutes = reset > 0 ? reset : config.demoResetMinutes;
  const service = new DeskService({ ...config, pepper, demoResetMinutes }, items, store);
  const api = new DeskHttpApi(service, {
    staffToken: env.STAFF_TOKEN || "",
    claimOrigins: config.claimOrigins || [],
  });
  return { config, service, api };
}
