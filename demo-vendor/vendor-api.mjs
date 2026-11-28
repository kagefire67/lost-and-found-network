// DemoVendor's API, framework-free so it runs locally and as a serverless function.
// FICTIONAL product. Its item format is its own, deliberately different from the Desk Kit's.
import { timingSafeEqual, createHash } from "node:crypto";
import { ITEMS } from "./vendor-data.mjs";

const sha = (v) => createHash("sha256").update(String(v)).digest();

/** Dates in the demo data are "days ago", so the demo stays fresh. */
function withDates(now) {
  return ITEMS.map(({ daysAgo, ...item }) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - daysAgo);
    return { ...item, logged_at: d.toISOString() };
  });
}

export class DemoVendorApi {
  constructor(apiKey, now = () => Date.now()) {
    this.apiKey = apiKey || "";
    this.now = now;
  }

  /** :param request: {method, path, headers} -> {status, headers, body} */
  handle(request) {
    const json = (status, value) => ({ status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(value) });
    if (request.path === "/api/v1/items") {
      if (request.method !== "GET") return json(405, { error: "DemoVendor's API is read-only here." });
      const auth = request.headers.authorization || "";
      const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!this.apiKey || !timingSafeEqual(sha(given), sha(this.apiKey))) return json(401, { error: "Invalid API key." });
      return json(200, { vendor: "DemoVendor", version: "1.0", items: withDates(this.now()) });
    }
    if (request.path === "/" || request.path === "/index.html") {
      return { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" }, body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DemoVendor</title><style>body{font:17px/1.5 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px;color:#222}code{background:#f2f2f2;padding:2px 5px;border-radius:4px}</style></head><body><h1>DemoVendor</h1><p><strong>A fictional lost and found software product</strong>, made up for the Lost and Found Network demo. It is not a real company.</p><p>Places that run DemoVendor can join the network with the Desk Kit's <code>mock-vendor</code> adapter, which reads <code>/api/v1/items</code> with the place's API key. Item details never leave the place's servers.</p></body></html>` };
    }
    return json(404, { error: "Not found" });
  }
}
