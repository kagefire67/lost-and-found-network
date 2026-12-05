// create_claim: a claim request that fails or hangs gives an "unknown" outcome, telling the
// visitor to check with the desk instead of trying again.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ContactVault } from "../home/contact-vault.js";
import { Desks } from "../home/desks.js";
import { SiteActions } from "../home/site-actions.js";

const realFetch = globalThis.fetch;
const desk = Desks.LIST[0];
const ARGS = { desk_id: desk.id, item_id: "ST-1042", verification_token: "token-0123456789" };
const approve = () => ContactVault.hold({ name: "Test Owner", phone: "+000", deskId: desk.id, itemId: "ST-1042" });

afterEach(() => {
  globalThis.fetch = realFetch;
  SiteActions.CLAIM_TIMEOUT_MS = 15000;
});

test("the claim request waits 15 seconds at most", () => {
  assert.equal(SiteActions.CLAIM_TIMEOUT_MS, 15000);
});

test("a claim request that times out after sending is reported as unknown, not to retry", async () => {
  SiteActions.CLAIM_TIMEOUT_MS = 50;
  // Node does not keep running for AbortSignal.timeout alone; a browser tab does.
  const keepAlive = setInterval(() => {}, 1000);
  let sent = 0;
  globalThis.fetch = (url, init) => {
    sent += 1;
    return new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  };
  approve();
  const result = await SiteActions.createClaim(ARGS).finally(() => clearInterval(keepAlive));
  assert.equal(sent, 1);
  assert.equal(result.ok, false);
  assert.equal(result.outcome, "unknown");
  assert.match(result.message, /may have gone through/);
  assert.match(result.message, /don't try again/);
  assert.ok(result.message.includes(desk.name) && result.message.includes("ST-1042"));
  assert.ok(!JSON.stringify(result).includes("Test Owner"), "no personal details in the result");
});

test("a claim request that fails is reported as unknown", async () => {
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  approve();
  const result = await SiteActions.createClaim(ARGS);
  assert.deepEqual([result.ok, result.outcome], [false, "unknown"]);
});

test("an answer from the desk is still reported as before", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, reason: "Expired" }), { status: 400 });
  approve();
  assert.deepEqual(await SiteActions.createClaim(ARGS), { ok: false, reason: "Expired" });
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, claim_code: "ABCD-EFGH", item_id: "ST-1042" }));
  approve();
  const result = await SiteActions.createClaim(ARGS);
  assert.equal(result.ok, true);
  assert.equal(result.claim_code, "ABCD-EFGH");
});
