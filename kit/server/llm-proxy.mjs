// The home site's paid model route, so judges and visitors can chat without their own key
// (spec section 4, "Default inference"; the agent manifest marks it publisher_funded).
//
// The browser calls POST /api/llm/v1/chat/completions with NO key. This proxy adds the
// site's key (a server secret) and forwards to an OpenAI-compatible provider. Because the
// URL is public, it enforces its own limits:
//   - one fixed model, chosen here, whatever the browser asks for;
//   - a max_tokens it sets itself, and a limit on request size;
//   - a limit per visitor IP per hour, and a daily cap for the whole site;
//   - a hard spending cap should ALSO be set on the provider key itself.
// A visitor who adds their own key in the settings goes to the runtime's BYOK router
// instead, and their key never comes here.
//
// Settings (environment variables on the home site's host):
//   LLM_UPSTREAM_URL   e.g. https://openrouter.ai/api/v1  or  https://api.otari.ai/api/v1
//   LLM_API_KEY        the provider key (secret)
//   LLM_MODEL          the model every call uses, e.g. a small, cheap tool-calling model
//   LLM_PER_IP_HOUR    requests per visitor IP per hour (default 60)
//   LLM_PER_DAY        requests per day for the whole site (default 3000)
//   LLM_MAX_TOKENS     reply cap per call (default 1200)

export class LlmProxy {
  static MAX_BODY = 300 * 1024;
  static LIMIT_MESSAGE = "Today's free allowance on this site is used up. To keep going, add your own key in ⚙ AI model settings.";
  static BUSY_MESSAGE = "You're sending requests faster than this free demo allows. Wait a few minutes, or add your own key in ⚙ AI model settings.";

  /**
   * :param options: {upstreamUrl, apiKey, model, store, allowedOrigins, perIpHour, perDay, maxTokens, fetchImpl, now}
   */
  constructor(options) {
    this.upstreamUrl = (options.upstreamUrl || "").replace(/\/$/, "");
    this.apiKey = options.apiKey || "";
    this.model = options.model || "";
    this.store = options.store;
    this.allowedOrigins = new Set(options.allowedOrigins || []);
    this.perIpHour = options.perIpHour || 60;
    this.perDay = options.perDay || 3000;
    this.maxTokens = options.maxTokens || 1200;
    this.fetch = options.fetchImpl || fetch;
    this.now = options.now || (() => new Date());
  }

  static fromEnv(env, store, allowedOrigins) {
    return new LlmProxy({
      upstreamUrl: env.LLM_UPSTREAM_URL,
      apiKey: env.LLM_API_KEY,
      model: env.LLM_MODEL,
      store,
      allowedOrigins,
      perIpHour: Number(env.LLM_PER_IP_HOUR) || undefined,
      perDay: Number(env.LLM_PER_DAY) || undefined,
      maxTokens: Number(env.LLM_MAX_TOKENS) || undefined,
    });
  }

  /** CORS for the home site's own origin(s). Sent on every reply, errors included. */
  cors(origin) {
    const allow = origin && this.allowedOrigins.has(origin) ? origin : [...this.allowedOrigins][0] || "null";
    return {
      "Access-Control-Allow-Origin": allow,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin",
    };
  }

  text(status, message, origin) {
    return { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...this.cors(origin) }, body: message };
  }

  /**
   * :param request: {method, path, headers, body, ip}
   * :return: {status, headers, body} or {status, headers, stream} for a streamed reply.
   */
  async handle(request) {
    const origin = request.headers.origin || "";
    if (request.method === "OPTIONS") return { status: 204, headers: this.cors(origin), body: "" };
    if (origin && !this.allowedOrigins.has(origin)) return this.text(403, "This model route is only for this site's own pages.", origin);
    if (!this.upstreamUrl || !this.apiKey || !this.model) {
      return this.text(503, "This site has no free model set up right now. Add your own key in ⚙ AI model settings.", origin);
    }
    if (request.method === "GET" && request.path.endsWith("/models")) {
      return { status: 200, headers: { "Content-Type": "application/json", ...this.cors(origin) }, body: JSON.stringify({ object: "list", data: [{ id: this.model, object: "model" }] }) };
    }
    if (request.method !== "POST" || !request.path.endsWith("/chat/completions")) return this.text(404, "Not found", origin);
    if (typeof request.body !== "string" || request.body.length > LlmProxy.MAX_BODY) return this.text(413, "That request is too large for this free demo.", origin);

    let payload;
    try {
      payload = JSON.parse(request.body);
    } catch {
      return this.text(400, "Invalid JSON.", origin);
    }

    // Limits: per IP per hour, then the site-wide daily cap.
    const hour = this.now().toISOString().slice(0, 13);
    const day = hour.slice(0, 10);
    const ip = String(request.ip || "unknown").slice(0, 64);
    if ((await this.store.incr(`llm:ip:${ip}:${hour}`, 3600)) > this.perIpHour) return this.text(429, LlmProxy.BUSY_MESSAGE, origin);
    if ((await this.store.incr(`llm:day:${day}`, 26 * 3600)) > this.perDay) return this.text(429, LlmProxy.LIMIT_MESSAGE, origin);

    // The proxy, not the browser, decides the model and the reply length.
    const forwarded = {
      ...payload,
      model: this.model,
      max_tokens: Math.min(Number(payload.max_tokens) || this.maxTokens, this.maxTokens),
    };
    delete forwarded.max_completion_tokens;

    const upstream = await this.fetch(`${this.upstreamUrl}/chat/completions`, {
      method: "POST",
      // Only the site's key. Any Authorization header from the browser is never forwarded.
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(forwarded),
    });
    const headers = {
      "Content-Type": upstream.headers.get("content-type") || "application/json",
      "Cache-Control": "no-store",
      ...this.cors(origin),
    };
    if (!upstream.ok) {
      // Don't echo provider details; log them on the server.
      console.error("llm upstream error", upstream.status, (await upstream.text()).slice(0, 300));
      return this.text(502, "The free model is not answering right now. Try again, or add your own key in ⚙ AI model settings.", origin);
    }
    // Stream the provider's reply back unchanged.
    return { status: 200, headers, stream: upstream.body };
  }
}
