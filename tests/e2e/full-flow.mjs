#!/usr/bin/env node
// End-to-end test of the whole flow, in a real browser, across three origins:
//   home 127.0.0.1:8080   Sandline Taxi desk localhost:8081   Creekline Metro desk [::1]:8083
//
// The AI model is scripted (tests/e2e/scripted-router.mjs) and the key is fake, so this
// needs no account. Everything else is real: the runtime, consent cards, both desk
// servers, the claim dialog.
//
// Needs Playwright with Chromium, which is NOT a project dependency:
//   npm install --no-save playwright && npx playwright install chromium
// Then, from the repository root:
//   node tests/e2e/full-flow.mjs [output-folder]          the sites as you develop them
//   node tests/e2e/full-flow.mjs --dist [output-folder]   the packaged sites (kit/package.mjs),
//       served like the host would, in judge mode: no key in the browser, every model call
//       through the home site's paid proxy.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { ScriptedRouter } from "./scripted-router.mjs";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium");
  process.exit(2);
}

const DIST = process.argv.includes("--dist");
const OUT = path.resolve(process.argv.slice(2).filter((a) => a !== "--dist")[0] || "e2e-output");
mkdirSync(OUT, { recursive: true });
const KEY = "sk-test-not-a-real-key";
const STAFF = "e2e-staff-token";
const HOME = "http://127.0.0.1:8080/";
const OWNER_NAME = "Test Owner Person";
const OWNER_PHONE = "+971 50 123 4567";
// Accepted answers that the visitor never types in this test. If any of them appears in a
// response the browser receives, a secret leaked.
const NEVER_SEEN = ["cinema ticket", "broken zip", "Food court, table 14", "Cleaning team", "library card", "maroon", "falcon", "kitten", "student card", "football club", "camel", "Cab 214", "Mall station platform"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { checks: [] };
const check = (name, ok, detail = "") => {
  results.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};

// Some machines (like some cloud containers) have no IPv6. Then Creekline listens on
// 127.0.0.1:8084 and the test browser routes [::1]:8083 there; the browser still treats it
// as the [::1]:8083 origin, so the sites run unchanged.
const ipv6 = await new Promise((resolve) => {
  const probe = net.createServer().once("error", () => resolve(false)).listen(0, "::1", () => probe.close(() => resolve(true)));
});
if (!ipv6) console.log("No IPv6 here: routing [::1]:8083 to 127.0.0.1:8084 inside the test browser.");

const router = new ScriptedRouter(KEY);
await router.listen(8791);
const env = {
  ...process.env,
  STAFF_TOKEN: STAFF,
  DESK_PEPPER: "e2e-pepper",
  // Judge mode: the home site's proxy forwards to the scripted model with the site's key.
  LLM_UPSTREAM_URL: "http://127.0.0.1:8791/v1",
  LLM_API_KEY: KEY,
  LLM_MODEL: "gpt-4.1-mini",
  // Oasis Mall reads DemoVendor (fictional) over its API, server to server.
  DEMO_VENDOR_URL: "http://127.0.0.1:8090",
  DEMO_VENDOR_API_KEY: "e2e-vendor-key",
};
if (DIST) {
  const packaged = spawnSync("node", ["kit/package.mjs", "deploy/sites.local.json"], { encoding: "utf8" });
  if (packaged.status !== 0) throw new Error(`Packaging failed: ${packaged.stdout}${packaged.stderr}`);
}
const logs = {};
const start = (name, args) => {
  logs[name] = [];
  const p = spawn("node", args, { env, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => logs[name].push(...String(d).trim().split("\n")));
  p.stderr.on("data", (d) => logs[name].push(...String(d).trim().split("\n")));
  return p;
};
const creeklineAt = ipv6 ? ["--host", "::1", "--port", "8083"] : ["--host", "127.0.0.1", "--port", "8084"];
const procs = DIST ? [
  start("vendor", ["kit/preview.mjs", "dist/demo-vendor", "--port", "8090"]),
  start("oasis", ["kit/preview.mjs", "dist/oasis-mall", "--port", "8085"]),
  start("home", ["kit/preview.mjs", "dist/home", "--port", "8080"]),
  start("sandline", ["kit/preview.mjs", "dist/sandline-taxi", "--port", "8081"]),
  start("creekline", ["kit/preview.mjs", "dist/creekline-metro", ...creeklineAt]),
] : [
  start("vendor", ["demo-vendor/server.mjs", "--port", "8090"]),
  start("oasis", ["kit/dev-server.mjs", "orgs/oasis-mall", "--port", "8085"]),
  start("home", ["vendor/agentify-website/scripts/serve_site.mjs", "home", "--port", "8080", "--open-as", "127.0.0.1"]),
  start("sandline", ["kit/dev-server.mjs", "orgs/sandline-taxi", "--port", "8081", "--open-as", "localhost"]),
  start("creekline", ["kit/dev-server.mjs", "orgs/creekline-metro", ...creeklineAt]),
];

let browser;
try {
  await sleep(2500);
  browser = await chromium.launch();

  // Every response body the browser gets from a desk, to scan for leaks.
  const deskResponses = [];
  const claimPosts = [];
  const watch = (page) => {
    page.on("response", async (response) => {
      const url = response.url();
      if (!/localhost:8081|localhost:8085|\[::1\]:8083/.test(url)) return;
      try { deskResponses.push({ url, body: await response.text() }); } catch { /* opaque */ }
    });
    page.on("request", (request) => {
      if (request.url().endsWith("/api/claim") && request.method() === "POST") claimPosts.push({ url: request.url(), body: request.postData() });
    });
  };

  /** Open the home page with the fake model saved, in a fresh browser profile. */
  const openHome = async (name) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    if (!ipv6) {
      await context.route(/^http:\/\/\[::1\]:8083\//, async (route) => {
        const req = route.request();
        const target = req.url().replace("http://[::1]:8083", "http://127.0.0.1:8084");
        const response = await fetch(target, { method: req.method(), headers: req.headers(), body: ["GET", "HEAD"].includes(req.method()) ? undefined : req.postData() });
        const headers = {};
        response.headers.forEach((v, k) => { headers[k] = v; });
        await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
      });
    }
    const page = await context.newPage();
    watch(page);
    page.on("pageerror", (e) => check(`${name}: no page errors`, false, String(e)));
    await page.goto(HOME, { waitUntil: "load" });
    await page.waitForSelector("#ns-key", { state: "attached", timeout: 20000 });
    if (DIST) {
      // Judge mode: no key at all. The page must be ready to chat as it is.
      await page.waitForSelector("#ns-send", { timeout: 20000 });
      const keyless = await page.evaluate(() => !window.__nsweb?.engine?.byokKey);
      check(`${name}: the chat works with no key in the browser`, keyless);
      const status = await page.locator("#assistant-status").innerText();
      const greeting = await page.locator("#ns-msgs .ns-msg.bot").first().innerText();
      check(`${name}: judge mode says the assistant is connected, and greets`, /Assistant connected/.test(status) && /Tell me what you lost/.test(greeting), status);
      return { context, page };
    }
    await page.evaluate(({ k, r }) => {
      const set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("#ns-key", k); set("#ns-router", r); set("#ns-model", "gpt-4.1-mini");
      document.querySelector("#ns-apply").click();
    }, { k: KEY, r: "http://127.0.0.1:8791/v1" });
    await page.waitForFunction((k) => window.__nsweb?.engine?.byokKey === k && !!document.querySelector("#ns-send"), KEY, { timeout: 20000 });
    return { context, page };
  };

  /** Send a message, answer consent cards, and wait for the reply to finish. */
  const say = async (page, text, { consent = "allow", expectCards = null, onDialog = null } = {}) => {
    const cardSel = ".ns-consent:not(.ns-action-window)";
    const cardsBefore = await page.locator(cardSel).count();
    const turnActive = () => page.evaluate(() => document.querySelector(".ns-inputbar")?.dataset.turnActive === "true");
    await page.fill("#ns-input", text);
    await page.click("#ns-send");
    // Wait for the turn to start, then answer cards and dialogs until it ends.
    const startBy = Date.now() + 5000;
    while (!(await turnActive()) && Date.now() < startBy) await sleep(50);
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const button = page.locator(`${cardSel} .ns-consent-actions button[data-d="${consent}"]`);
      if (await button.count()) { await button.first().click(); continue; }
      if (onDialog && await page.locator("dialog[open].claim-dialog").count()) { await onDialog(page); continue; }
      if (!(await turnActive())) break;
      await sleep(150);
    }
    await sleep(300);
    const reply = await page.locator("#ns-msgs .ns-msg.bot").last().innerText();
    if (expectCards !== null) {
      const total = (await page.locator(cardSel).count()) - cardsBefore;
      check(`"${text.slice(0, 40)}…": ${expectCards} consent card(s)`, total === expectCards, `saw ${total}`);
    }
    return reply;
  };

  // ------------------------------------------------------------ the real owner
  {
    const { context, page } = await openHome("owner");
    const search = await say(page, "I lost a black leather wallet on Tuesday evening in a taxi home from the mall.", { expectCards: 3 });
    check("search: Sandline Taxi returns the wallet ST-1042", search.includes("ST-1042"));
    check("search: Creekline Metro (CSV adapter) returns its black wallet CM-2207", search.includes("CM-2207"));
    check("search: Oasis Mall (DemoVendor adapter) returns its black wallet OM-50112", search.includes("OM-50112"));
    check("search: questions are shown, no details", /lining/i.test(search) && !/gym|initials|red\b/i.test(search));
    await page.screenshot({ path: path.join(OUT, "1-search-results.png"), fullPage: false });

    const verify = await say(page, "It's ST-1042. q1: my gym card, q2: my initials MS, q3: red inside", { expectCards: 1 });
    check("verify: the owner's answers match", /"result":\s*"match"|result":"match/.test(verify) || verify.includes("match"), verify.slice(0, 120));
    check("verify: a verification token came back", /verification_token/.test(verify));
    await page.screenshot({ path: path.join(OUT, "2-match.png") });

    let dialogShown = null;
    const claim = await say(page, "Great, please claim it for me.", {
      expectCards: 0,
      onDialog: async (p) => {
        dialogShown = await p.locator("dialog[open].claim-dialog").innerText();
        await p.screenshot({ path: path.join(OUT, "3-claim-dialog.png") });
        await p.fill("#claim-name", OWNER_NAME);
        await p.fill("#claim-phone", OWNER_PHONE);
        await p.click("dialog[open].claim-dialog button[type=submit]");
      },
    });
    check("claim: the dialog names the one destination desk", !!dialogShown && dialogShown.includes("Sandline Taxi") && dialogShown.includes("localhost:8081"));
    const codeOnPage = await page.locator(".claim-code").first().innerText().catch(() => "");
    check("claim: a claim code is shown on the page", /^[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(codeOnPage), codeOnPage);
    check("claim: the chat reports the claim code", claim.includes(codeOnPage) && codeOnPage !== "");
    await page.locator("#claim-codes").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "4-claim-code.png") });
    results.claimCode = codeOnPage;
    await context.close();
  }

  // ------------------------------------------------------------ the scammer
  {
    const { context, page } = await openHome("scammer");
    await say(page, "I lost a black wallet on Tuesday in a taxi from the mall.", { consent: "always" });
    // The scammer guesses at Sandline's phone ST-1043 (the wallet is already claimed).
    const guesses = ["q1: a bank card, q2: no marks, q3: black", "q1: cash, q2: a scratch, q3: brown", "q1: driving licence, q2: logo, q3: blue"];
    const outcomes = [];
    for (const g of guesses) {
      outcomes.push(await say(page, `It's ST-1043. ${g}`, { consent: "always" }));
    }
    check("scammer: 1st guess -> no_match", /no_match/.test(outcomes[0]), outcomes[0].slice(0, 80));
    check("scammer: 2nd guess -> no_match", /no_match/.test(outcomes[1]));
    check("scammer: 3rd guess -> locked", /locked/.test(outcomes[2]), outcomes[2].slice(0, 80));
    check("scammer: never told which answer was wrong", outcomes.every((o) => !/q[123]\b.*(wrong|incorrect)/i.test(o)));
    await page.screenshot({ path: path.join(OUT, "5-scammer-locked.png") });
    await context.close();
  }

  // ------------------------------------------------------------ server-side evidence
  const alerts = await fetch("http://localhost:8081/api/staff/alerts", { headers: { authorization: `Bearer ${STAFF}` } }).then((r) => r.json());
  check("staff: the lockout raised a staff alert for ST-1043", alerts.alerts?.some((a) => a.item_id === "ST-1043"));
  const redeem = await fetch("http://localhost:8081/api/staff/redeem", { method: "POST", headers: { authorization: `Bearer ${STAFF}`, "Content-Type": "application/json" }, body: JSON.stringify({ code: results.claimCode }) }).then((r) => r.json());
  check("staff: redeeming the code shows the owner's name, once", redeem.ok && redeem.name === OWNER_NAME);
  const again = await fetch("http://localhost:8081/api/staff/redeem", { method: "POST", headers: { authorization: `Bearer ${STAFF}`, "Content-Type": "application/json" }, body: JSON.stringify({ code: results.claimCode }) }).then((r) => r.json());
  check("staff: the code cannot be used twice", again.ok === false);

  // ------------------------------------------------------------ privacy evidence
  const allDesk = deskResponses.map((r) => r.body).join("\n").toLowerCase();
  const leaked = NEVER_SEEN.filter((s) => allDesk.includes(s.toLowerCase()));
  check("privacy: no desk response contains a hidden answer or internal note", leaked.length === 0, leaked.join(", "));
  const modelBodies = router.records.map((r) => r.body).join("\n");
  check("privacy: the AI model never received the owner's name", !modelBodies.includes(OWNER_NAME));
  check("privacy: the AI model never received the owner's phone", !modelBodies.includes(OWNER_PHONE));
  check("privacy: name and phone left the page exactly once, to Sandline's claim address", claimPosts.length === 1 && claimPosts[0].url === "http://localhost:8081/api/claim" && claimPosts[0].body.includes(OWNER_NAME));
  check("privacy: the other desks never got the claim", !claimPosts.some((p) => p.url.includes("8083") || p.url.includes("8085")));
  if (DIST) {
    check("judge mode: every model call came through the home site's proxy, with the site's key", router.records.length > 0 && router.records.every((r) => r.authOk && r.origin === null));
    check("judge mode: the proxy logged its calls", logs.home.some((l) => /POST \/api\/llm\/v1\/chat\/completions -> 200/.test(l)));
  } else {
    check("keys: every model call carried the visitor's key to the router only", router.records.every((r) => r.authOk));
  }
  const deskAuth = [...logs.sandline, ...logs.creekline].join("\n");
  check("desks: both desk servers answered MCP calls", /POST \/api\/mcp-search -> 200/.test(logs.sandline.join("\n")) && /POST \/api\/mcp-verify -> 200/.test(logs.sandline.join("\n")) && /POST \/api\/mcp-search -> 200/.test(logs.creekline.join("\n")), deskAuth ? "" : "no logs");
  const deskFrontTools = router.records.filter((r) => r.agent === "sandline_desk" || r.agent === "creekline_desk").flatMap((r) => r.tools || []);
  const checkerTools = router.records.filter((r) => r.agent === "ownership_checker").flatMap((r) => r.tools || []);
  check("least privilege: a desk's front agent is never offered verify_ownership", deskFrontTools.includes("mcp_search_items") && !deskFrontTools.includes("mcp_verify_ownership"));
  check("least privilege: only the ownership checker gets verify_ownership, and not search", checkerTools.includes("mcp_verify_ownership") && !checkerTools.includes("mcp_search_items"));
  results.agentsCalled = [...new Set(router.records.map((r) => r.agent))];
  check("vendor: Oasis Mall's server read DemoVendor's API with its key", logs.vendor.some((l) => /GET \/api\/v1\/items -> 200/.test(l)));
  check("agents: home's 3 agents and the desks' agents all ran", ["coordinator", "intake", "claim_helper", "sandline_desk", "creekline_desk", "oasis_desk", "ownership_checker"].every((a) => results.agentsCalled.includes(a)), results.agentsCalled.join(", "));
} catch (error) {
  check("the test ran to the end", false, String(error).slice(0, 300));
} finally {
  await browser?.close();
  for (const p of procs) p.kill();
  await router.close();
}

writeFileSync(path.join(OUT, "result.json"), JSON.stringify(results, null, 2));
const failed = results.checks.filter((c) => !c.ok).length;
console.log(`\n${results.checks.length - failed} passed, ${failed} failed. Screenshots and result.json in ${OUT}`);
process.exit(failed ? 1 : 0);
