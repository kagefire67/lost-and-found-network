#!/usr/bin/env node
// The CSV adapter: load found items from a spreadsheet into a desk, for organisations
// that already keep a list. It uses the desk's own staff API, so the answers are hashed
// by the server like any item logged on the staff page; this script never stores them.
//
//   STAFF_TOKEN=... node kit/csv-import.mjs http://localhost:8081 kit/examples/items.example.csv
//
// Columns (first row is the header):
//   category, colour, found_on (YYYY-MM-DD), area,
//   q1, q1_ar, q1_answers, q2, q2_ar, q2_answers, q3, q3_ar, q3_answers
// Accepted answers are separated by "|", such as "gym card|gym membership".
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv, rowsToItems } from "./server/csv.mjs";

export { parseCsv, rowsToItems };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [deskUrl, file] = process.argv.slice(2);
  const token = process.env.STAFF_TOKEN;
  if (!deskUrl || !file || !token) {
    console.error("Usage: STAFF_TOKEN=... node kit/csv-import.mjs <desk URL> <items.csv>");
    process.exit(2);
  }
  const items = rowsToItems(parseCsv(await readFile(file, "utf8")));
  let ok = 0;
  for (const [i, item] of items.entries()) {
    const response = await fetch(`${deskUrl.replace(/\/$/, "")}/api/staff/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    const result = await response.json().catch(() => ({ ok: false, reason: `HTTP ${response.status}` }));
    if (result.ok) ok += 1;
    console.log(`Row ${i + 2}: ${result.ok ? `logged as ${result.item_id}` : `skipped: ${result.reason}`}`);
  }
  console.log(`${ok} of ${items.length} items logged.`);
}
