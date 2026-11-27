// Small key-value stores for the desk server: attempt counters, locks, tokens, claim
// codes, staff alerts and staff-logged items.
//
// Both stores have the same async methods, so the desk code does not care which it uses:
//   get(key) -> value or null          set(key, value, ttlSeconds?)
//   incr(key, ttlSeconds?) -> number    del(key)
//   push(key, value, max) (newest first) list(key, count) -> values
// Values are JSON-serialisable.

/**
 * In-process store for local development and tests. Everything is lost on restart, and
 * each serverless instance would have its own copy, so never use it when deployed.
 */
export class MemoryStore {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.data = new Map();
  }

  /** Drop the entry if its time is up, and return it otherwise. */
  live(key) {
    const entry = this.data.get(key);
    if (entry && entry.expires !== null && entry.expires <= this.now()) {
      this.data.delete(key);
      return null;
    }
    return entry || null;
  }

  async get(key) {
    const entry = this.live(key);
    return entry ? structuredClone(entry.value) : null;
  }

  async set(key, value, ttlSeconds = null) {
    this.data.set(key, {
      value: structuredClone(value),
      expires: ttlSeconds ? this.now() + ttlSeconds * 1000 : null,
    });
  }

  async incr(key, ttlSeconds = null) {
    const entry = this.live(key);
    if (entry) {
      entry.value += 1;
      return entry.value;
    }
    await this.set(key, 1, ttlSeconds);
    return 1;
  }

  async del(key) {
    this.data.delete(key);
  }

  async push(key, value, max = 100) {
    const entry = this.live(key);
    const list = entry ? entry.value : [];
    list.unshift(structuredClone(value));
    list.length = Math.min(list.length, max);
    await this.set(key, list);
  }

  async list(key, count = 50) {
    const entry = this.live(key);
    return entry ? structuredClone(entry.value.slice(0, count)) : [];
  }
}

/**
 * Upstash Redis over its REST API (what Vercel's Redis/KV integration provides).
 * Plain fetch, no SDK, so no dependency. Credentials come from environment variables
 * set in the hosting dashboard, never from the repository.
 */
export class UpstashStore {
  /**
   * :param url: The REST URL (env KV_REST_API_URL or UPSTASH_REDIS_REST_URL).
   * :param token: The REST token (env KV_REST_API_TOKEN or UPSTASH_REDIS_REST_TOKEN).
   * :param prefix: A key prefix, so several desks can share one database safely.
   */
  constructor(url, token, prefix) {
    this.url = url.replace(/\/$/, "");
    this.token = token;
    this.prefix = prefix;
  }

  /** Run one Redis command and return its result. */
  async command(...args) {
    const response = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const json = await response.json();
    if (!response.ok || json.error) {
      throw new Error(`Store error: ${json.error || response.status}`);
    }
    return json.result;
  }

  k(key) {
    return `${this.prefix}:${key}`;
  }

  async get(key) {
    const raw = await this.command("GET", this.k(key));
    return raw === null ? null : JSON.parse(raw);
  }

  async set(key, value, ttlSeconds = null) {
    const args = ["SET", this.k(key), JSON.stringify(value)];
    if (ttlSeconds) {
      args.push("EX", String(ttlSeconds));
    }
    await this.command(...args);
  }

  async incr(key, ttlSeconds = null) {
    const value = await this.command("INCR", this.k(key));
    if (value === 1 && ttlSeconds) {
      await this.command("EXPIRE", this.k(key), String(ttlSeconds));
    }
    return value;
  }

  async del(key) {
    await this.command("DEL", this.k(key));
  }

  async push(key, value, max = 100) {
    await this.command("LPUSH", this.k(key), JSON.stringify(value));
    await this.command("LTRIM", this.k(key), "0", String(max - 1));
  }

  async list(key, count = 50) {
    const raw = await this.command("LRANGE", this.k(key), "0", String(count - 1));
    return raw.map((item) => JSON.parse(item));
  }
}

/**
 * Pick the store from the environment: Upstash when its variables are set, else memory.
 *
 * :param env: The environment variables.
 * :param prefix: The key prefix, usually the desk id.
 * :return: A store.
 */
export function storeFromEnv(env, prefix) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return new UpstashStore(url, token, prefix);
  }
  return new MemoryStore();
}
