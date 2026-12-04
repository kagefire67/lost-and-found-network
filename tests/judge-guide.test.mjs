// The judge guide: data-source labels agree everywhere, and the demo answers shown in the
// home page's judge panel appear NOWHERE else: not in any agent network file, manifest,
// desk page or the agents' get_desks data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DATA_SOURCE_LABELS } from "../kit/build-desk.mjs";
import { csvRecords } from "../kit/server/adapters.mjs";
import { ITEMS as VENDOR_ITEMS } from "../demo-vendor/vendor-data.mjs";
import { Desks } from "../home/desks.js";

const read = (p) => readFileSync(p, "utf8");

/** Every accepted answer of every demo item, from all three adapters. */
function allAnswers() {
  const out = [];
  for (const it of JSON.parse(read("orgs/sandline-taxi/demo-items.json")).items) for (const q of it.questions) out.push(...q.answers);
  for (const it of csvRecords(read("orgs/creekline-metro/items.csv"), "CM")) for (const q of it.questions) out.push(...q.answers);
  for (const it of VENDOR_ITEMS) for (const a of it.hidden_attributes) out.push(...a.values);
  // Single common words ("red", "sticker") also appear in ordinary instructions, so check
  // the distinctive answers: every multi-word phrase, plus unusual single words.
  const distinctive = new Set(["falcon", "unicorn", "kitten", "maroon", "crayons", "camel", "polka"]);
  return [...new Set(out)].filter((a) => (a.trim().includes(" ") && a.length >= 6) || distinctive.has(a.toLowerCase()));
}

test("data-source labels match each desk's adapter, on its page and on the home site", () => {
  for (const desk of Desks.LIST) {
    const config = JSON.parse(read(`orgs/${desk.id}/desk.config.json`));
    assert.equal(desk.adapter, config.adapter, `${desk.id}: home and config disagree`);
    assert.deepEqual(Desks.DATA_SOURCE[desk.adapter], DATA_SOURCE_LABELS[config.adapter]);
    const strings = JSON.parse(read(`orgs/${desk.id}/public/desk-strings.json`));
    assert.equal(strings.en.data_source, DATA_SOURCE_LABELS[config.adapter].en);
    assert.equal(strings.ar.data_source, DATA_SOURCE_LABELS[config.adapter].ar);
  }
  const adapters = Desks.LIST.map((d) => d.adapter).sort();
  assert.deepEqual(adapters, ["builtin", "csv", "mock-vendor"], "three places, three adapters");
});

test("demo answers are in no agent network file, manifest, desk page or get_desks data", () => {
  const answers = allAnswers();
  assert.ok(answers.length > 20);
  const files = ["home/lost_and_found.network.json", "home/lost_and_found.hocon", "home/agent-manifest.json", "home/desks.js"];
  for (const desk of Desks.LIST) {
    const dir = `orgs/${desk.id}/public`;
    for (const f of readdirSync(dir)) if (/\.(json|hocon|html|js)$/.test(f)) files.push(path.join(dir, f));
  }
  const getDesks = JSON.stringify(Desks.state());
  for (const answer of answers) {
    const a = answer.toLowerCase();
    assert.ok(!getDesks.toLowerCase().includes(a), `get_desks leaks "${answer}"`);
    for (const f of files) assert.ok(!read(f).toLowerCase().includes(a), `${f} contains "${answer}"`);
  }
});

test("on the home page, demo answers appear only in the judges section, labelled as demo", () => {
  const html = read("home/index.html");
  const start = html.indexOf('<section class="section" id="judges"');
  const end = html.indexOf("</section>", start);
  assert.ok(start > 0 && end > start);
  const outside = (html.slice(0, start) + html.slice(end)).toLowerCase();
  for (const answer of ["gym card", "student card", "cinema ticket", "broken zip", "football club"]) {
    assert.ok(html.slice(start, end).toLowerCase().includes(answer), `${answer} missing from the judges section`);
    assert.ok(!outside.includes(answer), `${answer} appears outside the judges section`);
  }
  assert.match(html.slice(start, end), /Demo items only\. Real desks never publish answers\./);
  const ar = JSON.parse(read("home/home-strings.json")).ar;
  assert.ok(ar.judge_warning && ar.judge_title && ar.sys_title, "Arabic strings for the new boxes");
});
