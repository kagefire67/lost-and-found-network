// The paid model route: it adds the site's key, picks the model, caps replies, and limits use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LlmProxy } from "../kit/server/llm-proxy.mjs";
import { MemoryStore } from "../kit/server/stores.mjs";

const HOME = "https://home.example";

function makeProxy(overrides = {}) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, init, body: JSON.parse(init.body) });
    return new Response("data: {}\n\ndata: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  const proxy = new LlmProxy({ upstreamUrl: "https://provider.example/v1", apiKey: "site-secret-key", model: "cheap-model", store: new MemoryStore(), allowedOrigins: [HOME], perIpHour: 3, perDay: 5, maxTokens: 800, fetchImpl, ...overrides });
  const chat = (body, headers = {}, ip = "1.1.1.1") => proxy.handle({ method: "POST", path: "/api/llm/v1/chat/completions", headers: { origin: HOME, ...headers }, body: JSON.stringify(body), ip });
  return { proxy, sent, chat };
}

test("it forwards with the site's key, its own model and a capped max_tokens", async () => {
  const { sent, chat } = makeProxy();
  const out = await chat({ model: "expensive-model", max_tokens: 99999, stream: true, messages: [{ role: "user", content: "hi" }] }, { authorization: "Bearer visitor-key" });
  assert.equal(out.status, 200);
  assert.ok(out.stream);
  assert.equal(sent[0].url, "https://provider.example/v1/chat/completions");
  assert.equal(sent[0].init.headers.Authorization, "Bearer site-secret-key");
  assert.equal(sent[0].body.model, "cheap-model");
  assert.equal(sent[0].body.max_tokens, 800);
  assert.equal(out.headers["Access-Control-Allow-Origin"], HOME);
});

test("other web pages are refused", async () => {
  const { chat, sent } = makeProxy();
  const out = await chat({ messages: [] }, { origin: "https://evil.example" });
  assert.equal(out.status, 403);
  assert.equal(sent.length, 0);
});

test("a visitor over the hourly limit gets a plain 429 message", async () => {
  const { chat } = makeProxy();
  for (let i = 0; i < 3; i += 1) assert.equal((await chat({ messages: [] })).status, 200);
  const out = await chat({ messages: [] });
  assert.equal(out.status, 429);
  assert.match(out.headers["Content-Type"], /text\/plain/);
  assert.match(out.body, /add your own key/);
  assert.equal(out.headers["Access-Control-Allow-Origin"], HOME);
});

test("the site-wide daily cap stops everyone", async () => {
  const { chat } = makeProxy({ perIpHour: 100 });
  for (let i = 0; i < 5; i += 1) await chat({ messages: [] }, {}, `ip-${i}`);
  const out = await chat({ messages: [] }, {}, "ip-new");
  assert.equal(out.status, 429);
  assert.match(out.body, /allowance on this site is used up/);
});

test("without a configured key it says so instead of failing silently", async () => {
  const { chat } = makeProxy({ apiKey: "" });
  const out = await chat({ messages: [] });
  assert.equal(out.status, 503);
  assert.match(out.body, /own key/);
});

test("oversized requests are refused", async () => {
  const { chat } = makeProxy();
  const out = await chat({ messages: [{ role: "user", content: "x".repeat(LlmProxy.MAX_BODY) }] });
  assert.equal(out.status, 413);
});
