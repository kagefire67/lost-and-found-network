// Adapters: the "plug" between a desk and wherever its found items already live.
//
// Each place picks one in desk.config.json:   "adapter": "builtin" | "csv" | "mock-vendor"
//
//   builtin      items in the desk's own data file, plus items staff log on the staff page
//   csv          a spreadsheet the place exports (items.csv next to desk.config.json)
//   mock-vendor  DemoVendor, a FICTIONAL lost and found software, read over its API
//
// Every adapter runs on the place's own server, next to its data, and follows the same
// rules:
//   - it only READS the place's system; nothing is written back;
//   - it turns each item into the kit's item record, and the hidden answers are hashed
//     straight away (DeskService.prepareItems); readable answers are never kept or sent;
//   - search still returns only item IDs and questions; the browser never sees details.
//
// An adapter is anything with   async getItems() -> Map(itemId -> prepared item).
import { parseCsv, rowsToItems } from "./csv.mjs";

/** Items that never change while the server runs: builtin seed items, or a CSV file. */
export class StaticSource {
  constructor(preparedItems) {
    this.items = new Map(preparedItems.map((item) => [item.id, item]));
  }

  async getItems() {
    return this.items;
  }
}

/**
 * CSV adapter: rows to item records. Columns as in kit/examples/items.example.csv, plus
 * "id" (the place's own item number) and optional "found_days_ago" for demo data.
 *
 * :param text: The CSV text.
 * :param prefix: The desk's item prefix, for rows without an id.
 * :return: Item records (readable answers; hash them before keeping).
 */
export function csvRecords(text, prefix) {
  return rowsToItems(parseCsv(text)).map((item, index) => ({
    ...item,
    id: item.id || `${prefix}-${1000 + index + 1}`,
    questions: item.questions.map((q, i) => ({ id: `q${i + 1}`, text: q.text, answers: q.answers })),
  }));
}

/**
 * mock-vendor adapter: reads DemoVendor's API (read-only) and maps its schema to ours.
 *
 * DemoVendor's own format (different on purpose, like a real product's would be):
 *   { ref, item_type, colour, logged_at, found_location, status,
 *     hidden_attributes: [{ label: "contents", values: ["..."] }, ...] }
 * desk.config.json says which vendor labels become which questions ("questionMap").
 */
export class MockVendorSource {
  /**
   * :param options: {url, apiKey, questionMap, prepare(records) -> prepared items, refreshSeconds, fetchImpl, now}
   */
  constructor(options) {
    this.url = String(options.url || "").replace(/\/$/, "");
    this.apiKey = options.apiKey || "";
    this.questionMap = options.questionMap || {};
    this.prepare = options.prepare;
    this.refreshMs = (options.refreshSeconds || 60) * 1000;
    this.fetch = options.fetchImpl || fetch;
    this.now = options.now || (() => Date.now());
    this.items = new Map();
    this.loadedAt = 0;
  }

  /** Map one DemoVendor item to the kit's record, or null to skip it. */
  toRecord(v) {
    if (!v || v.status !== "in_storage") return null;
    const questions = [];
    for (const attribute of v.hidden_attributes || []) {
      const text = this.questionMap[attribute.label];
      const answers = (attribute.values || []).map(String).filter(Boolean);
      if (text && answers.length) questions.push({ id: `q${questions.length + 1}`, text, answers });
    }
    if (questions.length < 2) return null; // not enough to check ownership safely
    return {
      id: String(v.ref),
      category: String(v.item_type || ""),
      colour: String(v.colour || ""),
      foundOn: String(v.logged_at || "").slice(0, 10),
      area: String(v.found_location || ""),
      questions,
    };
  }

  async getItems() {
    if (this.loadedAt && this.now() - this.loadedAt < this.refreshMs) return this.items;
    try {
      // Server-to-server, with the vendor's key. This never happens in a browser.
      const response = await this.fetch(`${this.url}/api/v1/items`, { headers: { Authorization: `Bearer ${this.apiKey}`, Accept: "application/json" } });
      if (!response.ok) throw new Error(`DemoVendor answered HTTP ${response.status}`);
      const body = await response.json();
      const records = (body.items || []).map((v) => this.toRecord(v)).filter(Boolean);
      this.items = new Map(this.prepare(records).map((item) => [item.id, item]));
      this.loadedAt = this.now();
    } catch (error) {
      // Fail closed: keep the last good list (or none). Never invent items.
      console.error("mock-vendor adapter:", error.message);
      this.loadedAt = this.now() - this.refreshMs + 10000; // retry in about 10 s
    }
    return this.items;
  }
}

/**
 * Build the adapter a desk.config.json asks for.
 *
 * :param config: The desk config.
 * :param data: What the loader read for it: {records} for builtin, {csvText} for csv.
 * :param env: Environment variables (the vendor's URL and key come from here).
 * :param prepare: records -> prepared items (hashes the answers).
 * :return: An adapter with getItems().
 */
export function makeSource(config, data, env, prepare) {
  const adapter = config.adapter || "builtin";
  if (adapter === "builtin") return new StaticSource(prepare(data.records || []));
  if (adapter === "csv") return new StaticSource(prepare(csvRecords(data.csvText || "", config.itemPrefix || "IT")));
  if (adapter === "mock-vendor") {
    const opts = config.mockVendor || {};
    return new MockVendorSource({
      url: env.DEMO_VENDOR_URL || opts.url,
      apiKey: env.DEMO_VENDOR_API_KEY || opts.devApiKey || "",
      questionMap: opts.questionMap,
      refreshSeconds: opts.refreshSeconds,
      prepare,
    });
  }
  throw new Error(`Unknown adapter "${adapter}" in desk.config.json`);
}
