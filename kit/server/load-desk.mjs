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
  const records = JSON.parse(await readFile(path.join(orgDir, "demo-items.json"), "utf8")).items;
  return createDesk(config, records, env);
}

/**
 * Build a desk from already-loaded data (used when hosted, where the data is bundled).
 *
 * :param config: The desk config.
 * :param records: The seed items.
 * :param env: Environment variables.
 * :return: {config, service, api}
 */
export function createDesk(config, records, env = process.env) {
  const pepper = env.DESK_PEPPER || Secrets.DEV_PEPPER;
  if (!env.DESK_PEPPER && env.VERCEL) {
    throw new Error("DESK_PEPPER is not set. Set a long random value in the hosting dashboard.");
  }
  // Answers are hashed here, at load time. From now on the server keeps only hashes.
  const items = DeskService.prepareItems(records, pepper);
  const store = storeFromEnv(env, config.id);
  const service = new DeskService({ ...config, pepper }, items, store);
  const api = new DeskHttpApi(service, {
    staffToken: env.STAFF_TOKEN || "",
    claimOrigins: config.claimOrigins || [],
  });
  return { config, service, api };
}
