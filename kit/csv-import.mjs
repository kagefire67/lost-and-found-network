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

/**
 * Parse CSV text (RFC 4180: quoted fields, "" for a quote, commas and newlines in quotes).
 *
 * :param text: The CSV text.
 * :return: An array of rows, each an array of strings.
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/**
 * Turn CSV rows into the staff API's item payloads.
 *
 * :param rows: Parsed rows, header first.
 * :return: An array of {category, colour, foundOn, area, questions}.
 */
export function rowsToItems(rows) {
  const [header, ...data] = rows;
  const col = Object.fromEntries(header.map((h, i) => [h.trim().toLowerCase(), i]));
  const get = (row, name) => (col[name] === undefined ? "" : String(row[col[name]] || "").trim());
  return data.map((row) => {
    const questions = [];
    for (const n of [1, 2, 3, 4]) {
      const en = get(row, `q${n}`);
      const answers = get(row, `q${n}_answers`);
      if (en && answers) questions.push({ text: { en, ar: get(row, `q${n}_ar`) }, answers: answers.split("|").map((a) => a.trim()).filter(Boolean) });
    }
    return { category: get(row, "category"), colour: get(row, "colour"), foundOn: get(row, "found_on") || undefined, area: get(row, "area"), questions };
  });
}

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
