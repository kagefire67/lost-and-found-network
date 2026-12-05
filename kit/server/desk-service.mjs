// The desk's private business logic: search, ownership check, claim codes.
//
// This code runs ONLY on the organisation's server. Agents reach it through the MCP
// handler (mcp-handler.mjs). Nothing here uses an AI model: every decision is plain,
// deterministic code, so it cannot be talked into anything by a clever message.
//
// What leaves this file:
//   search_items     -> item IDs, the found date, a status and generic questions. Never details.
//   verify_ownership -> only "match" / "no_match" / "locked" / ... Never which answer was wrong.
//   create_claim     -> a one-time claim code. The contact details stay here.
//   redeem_claim     -> (staff only) who the claim belongs to, so staff can check their ID.
import { Normalize } from "./normalize.mjs";
import { Secrets } from "./secrets.mjs";

/** An ISO date "YYYY-MM-DD" for a Date, in UTC. */
function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

/** True for a real calendar date written as YYYY-MM-DD. */
function isIsoDate(text) {
  return typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text) && isoDate(new Date(`${text}T00:00:00Z`)) === text;
}

/** Add whole days to a YYYY-MM-DD date. */
function addDays(text, days) {
  const date = new Date(`${text}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

export class DeskService {
  /**
   * Defaults for every setting a desk.config.json may leave out.
   */
  static DEFAULTS = {
    limits: {
      attemptsPerSession: 3,     // ownership attempts per item per claimant session
      attemptsPerItemPerDay: 10, // across everyone
      lockAfterFailures: 5,      // wrong attempts in total before the item locks
      searchesPerSession: 20,
    },
    matching: { minCorrect: 2 }, // hidden details that must match (capped at the number asked)
    claim: { verificationTtlMinutes: 30, codeTtlHours: 72 },
    search: { maxCandidates: 3, foundUpToDaysAfterLoss: 3, maxRangeDays: 31 },
  };

  static SESSION_TTL = 2 * 60 * 60; // seconds

  /**
   * For an item from the adapter (demo data), how long a lock, failures or a claim last, so the public demo
   * resets itself for the next tester. Null for real, staff-logged items: those never reset.
   *
   * :param itemId: An item id.
   * :return: Seconds, or null.
   */
  demoTtl(itemId) {
    const minutes = Number(this.config.demoResetMinutes) || 0;
    return minutes > 0 && this.seedIds.has(itemId) ? minutes * 60 : null;
  }

  /**
   * The store key part for an item's state. Demo items get one copy per visitor, so one
   * judge claiming or locking a demo item never spoils the tour for the next. Real,
   * staff-logged items have one shared state.
   *
   * :param itemId: An item id.
   * :param ip: The visitor's IP address, or "" when unknown.
   * :return: The item id, or "<id>@<visitor hash>" for a demo item.
   */
  scopeFor(itemId, ip) {
    if (!ip || !this.seedIds.has(itemId)) return itemId;
    return `${itemId}@${Secrets.sha256Exact(`${this.config.pepper}|visitor|${ip}`).slice(0, 16)}`;
  }

  /** For staff: the demo copy that was last locked or claimed, else the item itself. */
  async staffScope(itemId) {
    return (this.seedIds.has(itemId) && (await this.store.get(`lastscope:${itemId}`))) || itemId;
  }

  /**
   * :param config: The desk's desk.config.json.
   * :param items: The desk's items, already prepared with prepareItems().
   * :param store: A store from stores.mjs.
   * :param now: A clock, so tests can fix the time.
   */
  constructor(config, items, store, now = () => new Date()) {
    this.config = {
      ...config,
      limits: { ...DeskService.DEFAULTS.limits, ...(config.limits || {}) },
      matching: { ...DeskService.DEFAULTS.matching, ...(config.matching || {}) },
      claim: { ...DeskService.DEFAULTS.claim, ...(config.claim || {}) },
      search: { ...DeskService.DEFAULTS.search, ...(config.search || {}) },
    };
    // Items from the desk's adapter (builtin, csv or mock-vendor). A plain array of
    // prepared items also works. Items staff log on the staff page live in the store.
    this.source = Array.isArray(items) ? { getItems: async () => new Map(items.map((i) => [i.id, i])) } : items;
    this.seedIds = new Set();
    this.store = store;
    this.now = now;
  }

  /**
   * Turn a desk's item records (with readable answers) into the form the server keeps:
   * canonical category and colour, a real found date, and HASHED answers only.
   *
   * :param records: Items as in demo-items.json.
   * :param pepper: The server secret for hashing.
   * :param today: Today's date, for "foundDaysAgo".
   * :return: Prepared items. They hold no readable answer.
   */
  static prepareItems(records, pepper, today = new Date()) {
    return records.map((record) => ({
      id: record.id,
      category: Normalize.category(record.category),
      colour: Normalize.colour(record.colour || ""),
      foundOn: record.foundOn || addDays(isoDate(today), -Math.abs(record.foundDaysAgo || 0)),
      area: record.area || "",
      questions: record.questions.map((q) => ({
        id: q.id,
        text: q.text,
        hashes: q.answers.map((answer) => Secrets.hashPhrase(pepper, answer)),
      })),
    }));
  }

  // ---------------------------------------------------------------- items

  /**
   * Every item: the seed items, then the ones staff logged.
   *
   * :return: A Map from item id to prepared item (hashes only).
   */
  async allItems() {
    const seeds = await this.source.getItems();
    this.seedIds = new Set(seeds.keys());
    const all = new Map(seeds);
    for (const id of await this.store.list("itemIds", 1000)) {
      const item = await this.store.get(`item:${id}`);
      if (item) all.set(item.id, item);
    }
    return all;
  }

  /**
   * Staff: log a found item. Answers are hashed before anything is stored.
   *
   * :param input: {category, colour?, foundOn?, area?, questions: [{text: {en, ar?}, answers: [..]}]}
   * :return: {ok: true, item_id} or {ok: false, reason}
   */
  async logItem(input) {
    const category = Normalize.category(String(input.category || ""));
    if (!category) return { ok: false, reason: "Category is required." };
    const foundOn = input.foundOn ? String(input.foundOn) : isoDate(this.now());
    if (!isIsoDate(foundOn)) return { ok: false, reason: "Found date must be YYYY-MM-DD." };
    const questions = Array.isArray(input.questions) ? input.questions : [];
    const clean = [];
    for (const q of questions) {
      const en = String(q?.text?.en || q?.text || "").trim().slice(0, 160);
      const ar = String(q?.text?.ar || "").trim().slice(0, 160);
      const answers = (Array.isArray(q?.answers) ? q.answers : String(q?.answers || "").split("|"))
        .map((a) => String(a).trim()).filter(Boolean).slice(0, 10);
      if (en && answers.length) clean.push({ id: `q${clean.length + 1}`, text: ar ? { en, ar } : { en }, answers });
    }
    if (clean.length < 2 || clean.length > 4) {
      return { ok: false, reason: "Give 2 to 4 hidden-detail questions, each with at least one accepted answer." };
    }
    const seq = await this.store.incr("itemSeq");
    const id = `${this.config.itemPrefix || "IT"}-${2000 + seq}`;
    const [item] = DeskService.prepareItems([{
      id,
      category,
      colour: String(input.colour || ""),
      foundOn,
      area: String(input.area || "").slice(0, 120),
      questions: clean,
    }], this.config.pepper, this.now());
    item.loggedAt = this.now().toISOString();
    await this.store.set(`item:${id}`, item);
    await this.store.push("itemIds", id, 1000);
    return { ok: true, item_id: id };
  }

  /**
   * Staff: every item with its status and questions, never the answers.
   */
  async staffItems() {
    const out = [];
    for (const item of (await this.allItems()).values()) {
      out.push({
        item_id: item.id,
        category: item.category,
        colour: item.colour,
        found_on: item.foundOn,
        area: item.area,
        status: await this.itemStatus(await this.staffScope(item.id)),
        failures: (await this.store.get(`fail:${await this.staffScope(item.id)}`)) || 0,
        questions: item.questions.map((q) => q.text?.en || q.id),
      });
    }
    return out.sort((a, b) => (a.found_on < b.found_on ? 1 : -1));
  }

  /**
   * Staff: unlock an item after checking the owner in person, and reset its failures.
   */
  async unlockItem(itemId) {
    if (!(await this.allItems()).has(itemId)) return { ok: false, reason: "No such item." };
    for (const scope of new Set([itemId, await this.staffScope(itemId)])) {
      await this.store.del(`locked:${scope}`);
      await this.store.del(`fail:${scope}`);
    }
    return { ok: true, item_id: itemId };
  }

  // ---------------------------------------------------------------- sessions

  /**
   * Start a claimant session (called on MCP initialize). The id is random and server-made.
   *
   * :return: The session id.
   */
  async startSession() {
    const id = Secrets.token(18);
    await this.store.set(`session:${id}`, { started: this.now().toISOString() }, DeskService.SESSION_TTL);
    return id;
  }

  /**
   * :param id: A session id from a request header.
   * :return: True when the server issued it and it has not expired.
   */
  async hasSession(id) {
    return typeof id === "string" && id.length > 0 && (await this.store.get(`session:${id}`)) !== null;
  }

  // ---------------------------------------------------------------- search

  /**
   * Find items that may be the claimant's, from general fields only.
   *
   * :param sessionId: The claimant session.
   * :param args: {category, colour?, date_from, date_to, area?, lang?}
   * :param ip: The visitor's IP, for their own copy of the demo items.
   * :return: {ok: true, candidates, ...} or {ok: false, reason}
   */
  async searchItems(sessionId, args, ip = "") {
    const { limits, search } = this.config;
    const category = Normalize.category(args.category);
    if (!category) {
      return { ok: false, reason: "category is required, such as wallet, phone or bag." };
    }
    if (!isIsoDate(args.date_from) || !isIsoDate(args.date_to)) {
      return { ok: false, reason: "date_from and date_to are required, as YYYY-MM-DD." };
    }
    if (args.date_to < args.date_from) {
      return { ok: false, reason: "date_to is before date_from." };
    }
    const days = (new Date(args.date_to) - new Date(args.date_from)) / 86400000;
    if (days > search.maxRangeDays) {
      return { ok: false, reason: `The date range is too wide. Search at most ${search.maxRangeDays} days at a time.` };
    }
    const searches = await this.store.incr(`search:s:${sessionId}`, DeskService.SESSION_TTL);
    if (searches > limits.searchesPerSession) {
      return { ok: false, reason: "Too many searches in this session. Try again later." };
    }
    const colour = args.colour ? Normalize.colour(args.colour) : "";
    // Items are often handed in a day or two after they are lost.
    const latest = addDays(args.date_to, search.foundUpToDaysAfterLoss);
    const lang = args.lang === "ar" ? "ar" : "en";
    const matches = [];
    for (const item of (await this.allItems()).values()) {
      if (item.category !== category) continue;
      if (colour && item.colour && item.colour !== colour) continue;
      if (item.foundOn < args.date_from || item.foundOn > latest) continue;
      const status = await this.itemStatus(this.scopeFor(item.id, ip));
      if (status === "claimed" || status === "claim_pending") continue;
      matches.push({
        item_id: item.id,
        category: item.category,
        found_on: item.foundOn,
        status: status === "locked" ? "locked: visit the desk in person with photo ID" : "held",
        questions: status === "locked" ? [] : item.questions.map((q) => ({
          id: q.id,
          text: (q.text && (q.text[lang] || q.text.en)) || q.id,
        })),
      });
    }
    return {
      ok: true,
      desk: this.config.name?.en || this.config.id,
      candidates: matches.slice(0, search.maxCandidates),
      more_not_shown: Math.max(0, matches.length - search.maxCandidates),
      how_to_claim: matches.length
        ? `Ask the visitor the questions of one candidate. To pass, ${this.minCorrectFor()} answers must match. Then call verify_ownership with that item_id.`
        : "No matching item. The visitor can search again later: items are logged as they are handed in.",
    };
  }

  // ---------------------------------------------------------------- verify

  /** How many answers must match, for an item with n questions. */
  minCorrectFor(n = Infinity) {
    return Math.min(this.config.matching.minCorrect, n);
  }

  /**
   * :param itemId: An item id, or a scope from scopeFor().
   * :return: "held", "locked", "claim_pending" or "claimed".
   */
  async itemStatus(itemId) {
    if (await this.store.get(`locked:${itemId}`)) return "locked";
    return (await this.store.get(`status:${itemId}`)) || "held";
  }

  /**
   * Check a claimant's answers to an item's hidden-detail questions.
   *
   * The reply never says which answer was wrong, and every attempt counts against three
   * limits: per claimant session, per item per day, and total wrong answers (then the
   * item locks and staff are alerted). So guessing gets nowhere.
   *
   * :param sessionId: The claimant session.
   * :param args: {item_id, answers: {questionId: text} or [{id|question_id, answer}]}
   * :param ip: The visitor's IP, for their own copy of the demo items.
   * :return: {result: "match" | "no_match" | "locked" | "no_attempts_left" | "unavailable" | "no_such_item", ...}
   */
  async verifyOwnership(sessionId, args, ip = "") {
    const { limits } = this.config;
    const item = (await this.allItems()).get(String(args.item_id || ""));
    if (!item) {
      return { result: "no_such_item", message: "This desk has no item with that id." };
    }
    const scope = this.scopeFor(item.id, ip);
    const status = await this.itemStatus(scope);
    if (status === "locked") {
      return { result: "locked", message: "This item is locked after too many wrong answers. The owner can visit the desk in person with photo ID." };
    }
    if (status !== "held") {
      return { result: "unavailable", message: "This item is no longer available to claim." };
    }
    const sessionKey = `att:s:${sessionId}:${item.id}`;
    const dayKey = `att:d:${scope}:${isoDate(this.now())}`;
    if (((await this.store.get(sessionKey)) || 0) >= limits.attemptsPerSession) {
      return { result: "no_attempts_left", message: "No attempts left for this item in this session." };
    }
    if (((await this.store.get(dayKey)) || 0) >= limits.attemptsPerItemPerDay) {
      return { result: "no_attempts_left", message: "This item has had too many attempts today. Try again tomorrow or visit the desk." };
    }
    const used = await this.store.incr(sessionKey, DeskService.SESSION_TTL);
    await this.store.incr(dayKey, 26 * 60 * 60);

    const answers = DeskService.answerMap(args.answers);
    const pepper = this.config.pepper;
    let correct = 0;
    for (const q of item.questions) {
      const given = Secrets.hashAnswer(pepper, answers.get(q.id) || "");
      if (q.hashes.some((h) => given.has(h))) correct += 1;
    }

    if (correct >= this.minCorrectFor(item.questions.length)) {
      const token = Secrets.token();
      const ttl = this.config.claim.verificationTtlMinutes * 60;
      await this.store.set(`verified:${Secrets.sha256Exact(token)}`, { itemId: item.id, scope }, ttl);
      await this.store.del(sessionKey);
      return {
        result: "match",
        verification_token: token,
        expires_in_minutes: this.config.claim.verificationTtlMinutes,
        next_step: "The visitor can now ask for a claim code. Their contact details go only to this desk, and only after they approve.",
      };
    }

    const failures = await this.store.incr(`fail:${scope}`, this.demoTtl(item.id));
    if (failures >= limits.lockAfterFailures) {
      await this.store.set(`locked:${scope}`, { at: this.now().toISOString(), failures }, this.demoTtl(item.id));
      if (scope !== item.id) await this.store.set(`lastscope:${item.id}`, scope, this.demoTtl(item.id));
      await this.store.push("alerts", {
        type: "item_locked",
        item_id: item.id,
        at: this.now().toISOString(),
        failures,
        note: "Locked after repeated wrong ownership answers. Possible claim fraud.",
      });
      return { result: "locked", message: "Too many wrong answers. This item is now locked and the desk's staff have been alerted. The owner can visit the desk in person with photo ID." };
    }
    return {
      result: "no_match",
      attempts_left: limits.attemptsPerSession - used,
      message: "The answers do not match this item. The desk does not say which answer was wrong.",
    };
  }

  /**
   * Accept answers as {id: text} or as a list of {id|question_id, answer}.
   *
   * :param answers: The answers as the model sent them.
   * :return: A Map from question id to text.
   */
  static answerMap(answers) {
    const map = new Map();
    if (Array.isArray(answers)) {
      for (const a of answers) {
        if (a && typeof a === "object") map.set(String(a.id || a.question_id || ""), String(a.answer || a.text || ""));
      }
    } else if (answers && typeof answers === "object") {
      for (const [k, v] of Object.entries(answers)) map.set(k, String(v));
    }
    return map;
  }

  // ---------------------------------------------------------------- claim

  /**
   * Turn a verified match into a one-time claim code. The claimant's contact goes only
   * to this desk's store; the code is returned, and only its hash is kept.
   *
   * :param args: {item_id, verification_token, name, phone}
   * :return: {ok: true, claim_code, ...} or {ok: false, reason}
   */
  async createClaim(args) {
    const itemId = String(args.item_id || "");
    const name = String(args.name || "").trim().slice(0, 80);
    const phone = String(args.phone || "").replace(/[^\d+]/g, "").slice(0, 20);
    if (!name || phone.replace(/\D/g, "").length < 7) {
      return { ok: false, reason: "A name and a phone number are needed, so the desk can reach the owner." };
    }
    const key = `verified:${Secrets.sha256Exact(String(args.verification_token || ""))}`;
    const verified = await this.store.get(key);
    if (!verified || verified.itemId !== itemId) {
      return { ok: false, reason: "The ownership check has expired or does not match this item. Check ownership again." };
    }
    const scope = verified.scope || itemId;
    if ((await this.itemStatus(scope)) !== "held") {
      return { ok: false, reason: "This item is no longer available to claim." };
    }
    await this.store.del(key); // single use
    const code = Secrets.claimCode();
    const ttl = this.config.claim.codeTtlHours * 60 * 60;
    const expires = new Date(this.now().getTime() + ttl * 1000).toISOString();
    await this.store.set(`claim:${Secrets.sha256(code)}`, { itemId, scope, name, phone, created: this.now().toISOString(), expires }, ttl);
    await this.store.set(`status:${scope}`, "claim_pending", this.demoTtl(itemId));
    if (scope !== itemId) await this.store.set(`lastscope:${itemId}`, scope, this.demoTtl(itemId));
    return {
      ok: true,
      claim_code: code,
      item_id: itemId,
      desk: this.config.name?.en || this.config.id,
      expires_at: expires,
      bring: "This code and a photo ID with the same name.",
    };
  }

  /**
   * Staff redeem a claim code at the desk. Single use.
   *
   * :param code: The code the claimant shows.
   * :return: {ok: true, item_id, name, phone} or {ok: false, reason}
   */
  async redeemClaim(code) {
    const key = `claim:${Secrets.sha256(code || "")}`;
    const claim = await this.store.get(key);
    if (!claim) {
      return { ok: false, reason: "Unknown or expired code." };
    }
    await this.store.del(key);
    await this.store.set(`status:${claim.scope || claim.itemId}`, "claimed", this.demoTtl(claim.itemId));
    return { ok: true, item_id: claim.itemId, name: claim.name, phone: claim.phone, check: "Check the photo ID matches this name before handing over the item." };
  }

  /**
   * Staff: the latest alerts, newest first.
   */
  async alerts(count = 50) {
    return this.store.list("alerts", count);
  }
}
