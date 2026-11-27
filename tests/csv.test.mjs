// The CSV adapter turns a spreadsheet into staff API payloads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCsv, rowsToItems } from "../kit/csv-import.mjs";

test("parses quoted fields, commas inside quotes, and escaped quotes", () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","say ""hi"""\n'), [["a", "b"], ["x, y", 'say "hi"']]);
});

test("the example file becomes valid items with 2-3 questions each", () => {
  const items = rowsToItems(parseCsv(readFileSync("kit/examples/items.example.csv", "utf8")));
  assert.equal(items.length, 2);
  assert.equal(items[0].category, "umbrella");
  assert.equal(items[0].questions.length, 2);
  assert.deepEqual(items[0].questions[0].answers, ["ducks", "duck"]);
  assert.equal(items[0].questions[0].text.ar, "ماذا يوجد مطبوعًا عليها؟");
  assert.equal(items[1].area, "Lounge 2, near the window");
  assert.equal(items[1].questions.length, 3);
});
