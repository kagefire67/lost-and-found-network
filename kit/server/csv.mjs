// CSV helpers shared by the CSV adapter (server side) and kit/csv-import.mjs (the
// command that loads a spreadsheet through the staff API).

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
    const item = { category: get(row, "category"), colour: get(row, "colour"), foundOn: get(row, "found_on") || undefined, area: get(row, "area"), questions };
    if (get(row, "id")) item.id = get(row, "id");
    if (get(row, "found_days_ago")) item.foundDaysAgo = Number(get(row, "found_days_ago"));
    return item;
  });
}
