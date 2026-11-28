// A scripted stand-in for an AI model, for the end-to-end test. No real model is called.
//
// It speaks the OpenAI-compatible chat API the runtime uses, recognises which agent is
// asking from its instructions, and plays that agent's part from a fixed script. The
// real runtime, the real sites, the real consent cards and the real desk servers all
// run as normal; only the "thinking" is scripted. Every request is recorded, so the test
// can prove what the model was (and was not) sent.
import http from "node:http";
import { once } from "node:events";

export class ScriptedRouter {
  constructor(key) {
    this.key = key;
    this.records = [];
    this.calls = 0;
    // Remembered across turns: the last match token a desk returned, per item.
    this.tokens = new Map();
  }

  async listen(port) {
    this.server = http.createServer((req, res) => this.onRequest(req, res));
    this.server.listen(port, "127.0.0.1");
    await once(this.server, "listening");
  }

  async close() {
    this.server.closeAllConnections?.();
    this.server.close();
  }

  onRequest(req, res) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const path = req.url.split("?")[0];
      if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
      if (req.method === "GET" && path === "/v1/models") {
        return res.writeHead(200, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "gpt-4.1-mini", object: "model" }] }));
      }
      if (req.method === "POST" && path === "/v1/chat/completions") {
        const record = { authOk: req.headers.authorization === `Bearer ${this.key}`, origin: req.headers.origin || null, body };
        this.records.push(record);
        const reply = this.decide(JSON.parse(body), record);
        record.agent = reply.agent;
        return res.writeHead(200, { ...cors, "Content-Type": "text/event-stream" }).end(this.stream(reply));
      }
      res.writeHead(404, cors).end("Not found");
    });
  }

  /** Which agent is asking, from the first line of its instructions. */
  static agentOf(system) {
    if (system.includes("You are the Sandline Taxi lost and found desk")) return "sandline_desk";
    if (system.includes("You are the Creekline Metro lost and found desk")) return "creekline_desk";
    if (system.includes("You are the Oasis Mall lost and found desk")) return "oasis_desk";
    if (system.includes("You check ownership for the")) return "ownership_checker";
    if (system.includes("read a lost-item report")) return "intake";
    if (system.includes("assistant with claiming")) return "claim_helper";
    if (system.includes("You are the assistant on the Lost and Found Network")) return "coordinator";
    return "unknown";
  }

  /** The text of a tool result, unwrapping the runtime's {"cruse":1,"text":...} form. */
  static resultText(content) {
    const text = String(content);
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.text === "string") return parsed.text;
      // A website action receipt: {"action", "status", "result"}.
      if (parsed && parsed.status && parsed.result !== undefined) return JSON.stringify(parsed.result);
    } catch { /* plain text */ }
    return text;
  }

  decide(request, record) {
    const messages = request.messages || [];
    const system = typeof messages[0]?.content === "string" ? messages[0].content : "";
    const agent = ScriptedRouter.agentOf(system);
    // Everything after the last user message belongs to the current step.
    let lastUser = "";
    let after = [];
    for (const m of messages) {
      if (m.role === "user") { lastUser = typeof m.content === "string" ? m.content : JSON.stringify(m.content); after = []; }
      else if (m.role === "tool") after.push(String(m.content));
    }
    record.lastUser = lastUser;
    record.tools = (request.tools || []).map((t) => t.function?.name);
    this.offered = record.tools;
    const plan = this[`plan_${agent}`]?.(lastUser, after) || { text: `(no script for ${agent})` };
    return { ...plan, agent };
  }

  // ---------------------------------------------------------------- agents

  /** Conformance demos: one scripted request that triggers one runtime safeguard. */
  plan_conformance(kind, results) {
    const desk = ["invalid", "policy"].includes(kind) ? "creekline_metro_desk" : "sandline_taxi_desk";
    const calls = kind === "budget" ? 2 : 1;
    if (results.length < calls) return { tool: desk, args: { request: `conformance ${kind}` } };
    return { text: `RESULT ${kind}: ${results.map((r) => ScriptedRouter.resultText(r)).join(" || ")}` };
  }

  plan_coordinator(user, results) {
    const conformance = user.match(/^conformance (\w+)/i);
    if (conformance) return this.plan_conformance(conformance[1].toLowerCase(), results);
    const steps = [];
    if (/lost/i.test(user)) {
      steps.push({ tool: "website_get_desks", args: {} });
      if (results.length >= 1) {
        const today = JSON.parse(results[0]).result?.today?.date || JSON.parse(results[0]).today?.date;
        const to = ScriptedRouter.addDays(today, -2);
        const from = ScriptedRouter.addDays(today, -3);
        steps.push({ tool: "intake_agent", args: { request: `${user} Today is ${today}.` } });
        const search = `Search: wallet, black, lost ${from} to ${to}, area: mall, taxi or metro.`;
        steps.push({ tool: "sandline_taxi_desk", args: { request: search } });
        steps.push({ tool: "creekline_metro_desk", args: { request: search } });
        steps.push({ tool: "oasis_mall_desk", args: { request: search } });
      }
      if (results.length < steps.length) return steps[results.length];
      return { text: `**Sandline Taxi:** ${ScriptedRouter.resultText(results[2])}\n\n**Creekline Metro:** ${ScriptedRouter.resultText(results[3])}\n\n**Oasis Mall:** ${ScriptedRouter.resultText(results[4])}` };
    }
    const answers = user.match(/q1.*$/is);
    if (answers) {
      const item = (user.match(/ST-\d+/) || ["ST-1042"])[0];
      const helperRequest = `Desk: Sandline Taxi. Item: ${item}. Answers: ${answers[0]}`;
      if (results.length === 0) return { tool: "claim_helper", args: { request: helperRequest } };
      if (results.length === 1) return { tool: "sandline_taxi_desk", args: { request: ScriptedRouter.resultText(results[0]) } };
      const deskText = ScriptedRouter.resultText(results[1]);
      const token = deskText.match(/verification_token["\s:=]+([A-Za-z0-9_-]{20,})/);
      if (token) this.tokens.set(item, token[1]);
      return { text: `Sandline Taxi says: ${deskText}` };
    }
    if (/claim/i.test(user)) {
      const [item, token] = [...this.tokens.entries()].pop() || ["ST-1042", "missing"];
      if (results.length === 0) return { tool: "website_create_claim", args: { desk_id: "sandline-taxi", item_id: item, verification_token: token } };
      return { text: `Claim result: ${ScriptedRouter.resultText(results[0])}` };
    }
    return { text: "Tell me what you lost, when and where." };
  }

  plan_intake(user) {
    return { text: `category: wallet\ncolour: black\nbrand: unknown\narea: mall, then taxi\nmissing: none\nheld_back: 0 (${user.length} chars read)` };
  }

  plan_claim_helper(user) {
    const item = (user.match(/(?:ST|CM)-\d+/) || ["ST-1042"])[0];
    const answers = (user.match(/q1.*$/is) || [""])[0].replace(/\s*[,\n]\s*(?=q\d)/g, "; ").replace(/q(\d)\s*[:=]\s*/g, "q$1=");
    return { text: `Verify ${item}: ${answers}` };
  }

  plan_ownership_checker(user, results) {
    const verify = user.match(/Verify\s+([A-Z]{2}-\d+):\s*(.*)$/is);
    const answers = {};
    for (const part of (verify ? verify[2] : "").split(";")) {
      const m = part.match(/(q\d)\s*=\s*(.*)/);
      if (m) answers[m[1]] = m[2].trim();
    }
    if (results.length === 0) return { tool: "mcp_verify_ownership", args: { item_id: verify ? verify[1] : "", answers } };
    return { text: ScriptedRouter.resultText(results[0]) };
  }

  plan_desk(user, results, self, other) {
    if (/^conformance cycle/i.test(user)) {
      // Try to call the other desk, which (in the cycle demo) would call back.
      if (results.length === 0 && this.offered.includes(other)) return { tool: other, args: { request: user } };
      return { text: `${self} reached; partner tools offered: ${this.offered.filter((t) => t.endsWith("_desk")).join(", ") || "none"}; ${results.map((r) => ScriptedRouter.resultText(r)).join(" ")}` };
    }
    if (/^conformance/i.test(user)) return { text: `${self} reached.` };
    if (/^search/i.test(user)) {
      const dates = user.match(/(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/);
      if (results.length === 0) return { tool: "mcp_search_items", args: { category: "wallet", colour: "black", date_from: dates[1], date_to: dates[2] } };
      return { text: ScriptedRouter.resultText(results[0]) };
    }
    if (/^verify/i.test(user)) {
      // The desk's front agent cannot verify; it hands the request to ownership_checker.
      if (results.length === 0) return { tool: "ownership_checker", args: { request: user } };
      return { text: ScriptedRouter.resultText(results[0]) };
    }
    return { text: "This desk handles lost items." };
  }

  plan_sandline_desk(user, results) { return this.plan_desk(user, results, "sandline_taxi_desk", "creekline_metro_desk"); }
  plan_creekline_desk(user, results) { return this.plan_desk(user, results, "creekline_metro_desk", "sandline_taxi_desk"); }
  plan_oasis_desk(user, results) { return this.plan_desk(user, results, "oasis_mall_desk", "sandline_taxi_desk"); }

  // ---------------------------------------------------------------- helpers

  static addDays(iso, days) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  /** One streamed chat completion, in the OpenAI SSE format the runtime reads. */
  stream(reply) {
    this.calls += 1;
    const delta = reply.tool
      ? { role: "assistant", tool_calls: [{ index: 0, id: `call_${this.calls}`, type: "function", function: { name: reply.tool, arguments: JSON.stringify(reply.args) } }] }
      : { role: "assistant", content: reply.text };
    const chunk = { id: "chatcmpl-scripted", object: "chat.completion.chunk", model: "gpt-4.1-mini", choices: [{ index: 0, delta, finish_reason: reply.tool ? "tool_calls" : "stop" }] };
    const usage = { id: "chatcmpl-scripted", object: "chat.completion.chunk", model: "gpt-4.1-mini", choices: [], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } };
    return `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(usage)}\n\ndata: [DONE]\n\n`;
  }
}
