// The desk server's HTTP API, written without a framework so the same code runs in the
// local dev server (kit/dev-server.mjs) and as a serverless function when hosted.
//
// Routes:
//   POST /api/mcp           MCP (JSON-RPC 2.0, protocol 2025-06-18) for agents: search_items,
//                           verify_ownership. Any site may call it (CORS *), because desk
//                           agents run in visitors' browsers on other sites.
//   POST /api/mcp-search    The same, offering ONLY search_items  (the desk's front agent).
//   POST /api/mcp-verify    The same, offering ONLY verify_ownership (the ownership checker).
//                           Least privilege enforced here, on the server: each agent can
//                           list and call only the tool its job needs.
//   POST /api/claim         Turn a verified match into a claim code. Called by a home site's
//                           page code (never by an agent), only from origins the desk lists.
//   POST /api/staff/redeem  Staff: redeem a claim code.       Needs the staff token.
//   GET  /api/staff/alerts  Staff: lockout alerts.             Needs the staff token.
//   GET  /api/staff/items   Staff: items and status, no answers. Needs the staff token.
//   POST /api/staff/items   Staff: log a found item.            Needs the staff token.
//   POST /api/staff/unlock  Staff: unlock an item.              Needs the staff token.
import { DeskService } from "./desk-service.mjs";
import { Secrets } from "./secrets.mjs";

const PROTOCOL_VERSION = "2025-06-18";
const MAX_BODY = 16 * 1024;

/** The MCP tools this desk offers agents. Descriptions are what the model reads. */
const TOOLS = [
  {
    name: "search_items",
    description: "Search this desk's found items using only general fields. Returns candidate item IDs, the date each was found, and the hidden-detail questions to ask the visitor. Never returns item details.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["category", "date_from", "date_to"],
      properties: {
        category: { type: "string", description: "What was lost, such as wallet, phone, bag, keys." },
        colour: { type: "string", description: "Main colour, if the visitor gave one." },
        date_from: { type: "string", description: "Earliest date it may have been lost, YYYY-MM-DD." },
        date_to: { type: "string", description: "Latest date it may have been lost, YYYY-MM-DD." },
        area: { type: "string", description: "Where it was lost, in general terms. Optional." },
        lang: { type: "string", enum: ["en", "ar"], description: "Language for the questions." },
      },
    },
  },
  {
    name: "verify_ownership",
    description: "Check the visitor's answers to one item's hidden-detail questions. The desk's server compares them privately and replies only match or no_match (or locked / no_attempts_left). Attempts are limited. Call it only with answers the visitor gave.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["item_id", "answers"],
      properties: {
        item_id: { type: "string", description: "The item_id from search_items." },
        answers: {
          type: "object",
          description: "The visitor's answers, keyed by the question id from search_items, such as {\"q1\": \"a gym card and a receipt\"}.",
          additionalProperties: { type: "string" },
        },
      },
    },
  },
];

export class DeskHttpApi {
  /**
   * :param service: A DeskService.
   * :param options: {staffToken, claimOrigins: [origins allowed to call /api/claim]}
   */
  constructor(service, options) {
    this.service = service;
    this.staffToken = options.staffToken || "";
    this.claimOrigins = new Set(options.claimOrigins || []);
  }

  /**
   * Handle one request.
   *
   * :param request: {method, path, headers (lower-case names), body (text)}
   * :return: {status, headers, body (text)}
   */
  async handle(request) {
    const { method, path } = request;
    try {
      if (path === "/api/mcp") return await this.mcp(request, ["search_items", "verify_ownership"]);
      if (path === "/api/mcp-search") return await this.mcp(request, ["search_items"]);
      if (path === "/api/mcp-verify") return await this.mcp(request, ["verify_ownership"]);
      if (path === "/api/claim") return await this.claim(request);
      if (path === "/api/staff/redeem" && method === "POST") return await this.staff(request, (b) => this.service.redeemClaim(b.code));
      if (path === "/api/staff/alerts" && method === "GET") return await this.staff(request, async () => ({ ok: true, alerts: await this.service.alerts() }));
      if (path === "/api/staff/items" && method === "GET") return await this.staff(request, async () => ({ ok: true, items: await this.service.staffItems() }));
      if (path === "/api/staff/items" && method === "POST") return await this.staff(request, (b) => this.service.logItem(b));
      if (path === "/api/staff/unlock" && method === "POST") return await this.staff(request, (b) => this.service.unlockItem(String(b.item_id || "")));
      return DeskHttpApi.json(404, { error: "Not found" });
    } catch (error) {
      // Never echo internals; log them on the server only.
      console.error("desk api error", error);
      return DeskHttpApi.json(500, { error: "Server error" });
    }
  }

  // ------------------------------------------------------------------ MCP

  /** CORS headers for the MCP endpoint: any origin, since agents run on other sites. */
  static mcpCors() {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
      // Without this the browser hides the session id from the MCP client.
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
      "Access-Control-Max-Age": "600",
    };
  }

  async mcp(request, allowed) {
    const cors = DeskHttpApi.mcpCors();
    if (request.method === "OPTIONS") return { status: 204, headers: cors, body: "" };
    if (request.method !== "POST") return DeskHttpApi.json(405, { error: "Use POST" }, cors);
    const msg = DeskHttpApi.parse(request.body);
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return DeskHttpApi.json(400, DeskHttpApi.rpcError(null, -32700, "Invalid JSON-RPC request"), cors);
    }
    const id = msg.id ?? null;
    // Notifications (no id) get an empty 202, as the MCP HTTP transport specifies.
    if (msg.id === undefined) return { status: 202, headers: cors, body: "" };

    if (msg.method === "initialize") {
      const sessionId = await this.service.startSession();
      return DeskHttpApi.json(200, DeskHttpApi.rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: `${this.service.config.id}-desk`, version: "1.0.0" },
        instructions: "Lost and found desk. Search with general fields only; ownership is checked privately on this server.",
      }), { ...cors, "Mcp-Session-Id": sessionId });
    }

    const sessionId = request.headers["mcp-session-id"];
    if (!(await this.service.hasSession(sessionId))) {
      // MCP clients start a new session when they see 404.
      return DeskHttpApi.json(404, DeskHttpApi.rpcError(id, -32001, "Unknown or expired session. Initialize again."), cors);
    }
    if (msg.method === "ping") return DeskHttpApi.json(200, DeskHttpApi.rpcResult(id, {}), cors);
    if (msg.method === "tools/list") return DeskHttpApi.json(200, DeskHttpApi.rpcResult(id, { tools: TOOLS.filter((t) => allowed.includes(t.name)) }), cors);
    if (msg.method === "tools/call") {
      const name = msg.params?.name;
      const args = msg.params?.arguments || {};
      if (!allowed.includes(name)) return DeskHttpApi.json(200, DeskHttpApi.rpcError(id, -32602, `Unknown tool: ${name}`), cors);
      let result;
      if (name === "search_items") result = await this.service.searchItems(sessionId, args, request.ip || "");
      else if (name === "verify_ownership") result = await this.service.verifyOwnership(sessionId, args, request.ip || "");
      else return DeskHttpApi.json(200, DeskHttpApi.rpcError(id, -32602, `Unknown tool: ${name}`), cors);
      const isError = result.ok === false;
      return DeskHttpApi.json(200, DeskHttpApi.rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(result) }],
        isError,
      }), cors);
    }
    return DeskHttpApi.json(200, DeskHttpApi.rpcError(id, -32601, `Method not found: ${msg.method}`), cors);
  }

  // ---------------------------------------------------------------- claim

  /** CORS for /api/claim: only the home sites this desk lists. */
  claimCors(origin) {
    if (!origin || !this.claimOrigins.has(origin)) return {};
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin",
    };
  }

  async claim(request) {
    const origin = request.headers.origin || "";
    const cors = this.claimCors(origin);
    if (request.method === "OPTIONS") return { status: 204, headers: cors, body: "" };
    if (request.method !== "POST") return DeskHttpApi.json(405, { error: "Use POST" }, cors);
    // Browsers always send Origin on cross-origin POSTs. Refuse unknown callers.
    if (origin && !this.claimOrigins.has(origin)) {
      return DeskHttpApi.json(403, { ok: false, reason: "This site may not create claims at this desk." });
    }
    const body = DeskHttpApi.parse(request.body);
    if (!body) return DeskHttpApi.json(400, { ok: false, reason: "Invalid JSON." }, cors);
    return DeskHttpApi.json(200, await this.service.createClaim(body), cors);
  }

  // ---------------------------------------------------------------- staff

  async staff(request, action) {
    const auth = request.headers.authorization || "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    // Compare hashes in constant time; refuse when no staff token is configured.
    if (!this.staffToken || !Secrets.sameHash(Secrets.sha256Exact(given), Secrets.sha256Exact(this.staffToken))) {
      return DeskHttpApi.json(401, { ok: false, reason: "Staff sign-in needed." });
    }
    const body = request.method === "POST" ? DeskHttpApi.parse(request.body) || {} : {};
    return DeskHttpApi.json(200, await action(body));
  }

  // ---------------------------------------------------------------- helpers

  static parse(text) {
    if (typeof text !== "string" || text.length > MAX_BODY) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  static json(status, value, headers = {}) {
    return {
      status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
      body: JSON.stringify(value),
    };
  }

  static rpcResult(id, result) {
    return { jsonrpc: "2.0", id, result };
  }

  static rpcError(id, code, message) {
    return { jsonrpc: "2.0", id, error: { code, message } };
  }
}

export { TOOLS };
