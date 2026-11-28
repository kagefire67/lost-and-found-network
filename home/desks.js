// The lost and found desks this home site can search, and today's date.
//
// This is the single source of truth for the desk list. The page renders it (app.js) and
// the agents read it through the website_get_desks action (site-actions.js), so desk
// facts are never copied into the agents' instructions.
//
// Every organisation here is FICTIONAL demo data. No real company names or logos.
//
// networkUrl is the desk's published agent network: the folder holding its
// agent-manifest.json, then the network name. It must match, exactly, the partner URL in
// lost_and_found.hocon (tools and link_labels) and its origin in agent-manifest.json
// (allowed_peers). tests/m1.test.mjs checks that they agree.
//
// claimUrl is where the page itself (never an agent) sends a claim, with the visitor's
// contact details, after the visitor approves it in a dialog.

export class Desks {
  /**
   * The same words each desk's own page shows (kit/build-desk.mjs, DATA_SOURCE_LABELS).
   */
  static DATA_SOURCE = {
    builtin: { en: "Data: staff page", ar: "البيانات: صفحة الموظفين" },
    csv: { en: "Data: Excel sheet (CSV import)", ar: "البيانات: جدول Excel (استيراد CSV)" },
    "mock-vendor": { en: "Data: vendor software (DemoVendor, live)", ar: "البيانات: برنامج مورّد (DemoVendor، مباشر)" },
  };

  /**
   * The desks, in the order the page lists them.
   */
  static LIST = [
    {
      id: "sandline-taxi",
      // Where this desk's items come from (its adapter). Must match its desk.config.json.
      adapter: "builtin",
      name: "Sandline Taxi",
      kind: "Taxi operator",
      covers: "Items left in Sandline Taxi cabs anywhere in the city.",
      pageUrl: "http://localhost:8081/",
      networkUrl: "http://localhost:8081/sandline_taxi_desk",
      claimUrl: "http://localhost:8081/api/claim",
    },
    {
      id: "creekline-metro",
      // Where this desk's items come from (its adapter). Must match its desk.config.json.
      adapter: "csv",
      name: "Creekline Metro",
      kind: "Metro operator",
      covers: "Items left on Creekline Metro trains and in its stations.",
      pageUrl: "http://[::1]:8083/",
      networkUrl: "http://[::1]:8083/creekline_metro_desk",
      claimUrl: "http://[::1]:8083/api/claim",
    },
    {
      id: "oasis-mall",
      // Where this desk's items come from (its adapter). Must match its desk.config.json.
      adapter: "mock-vendor",
      name: "Oasis Mall",
      kind: "Shopping mall",
      covers: "Items found anywhere in Oasis Mall.",
      pageUrl: "http://localhost:8085/",
      networkUrl: "http://localhost:8085/oasis_mall_desk",
      claimUrl: "http://localhost:8085/api/claim",
    },
  ];

  /**
   * :param id: A desk id, such as "sandline-taxi".
   * :return: The desk, or null.
   */
  static byId(id) {
    return Desks.LIST.find((desk) => desk.id === id) || null;
  }

  /**
   * Today's date, worked out from the clock on every call (the page may stay open past
   * midnight). The model has no clock, so it needs this to turn "last Tuesday" into a date.
   *
   * :param now: The current time; tests pass a fixed date.
   * :return: {date: "2026-11-27", label: "Fri, Nov 27, 2026"}
   */
  static today(now = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const label = now.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return { date, label };
  }

  /**
   * What the website_get_desks action returns: plain JSON copies, never live objects.
   *
   * :param now: The current time; tests pass a fixed date.
   * :return: {today, desks}
   */
  static state(now = new Date()) {
    return {
      today: Desks.today(now),
      // Agents get what they need to talk about a desk; claimUrl stays page-only.
      desks: Desks.LIST.map(({ id, name, kind, covers, pageUrl, adapter }) => ({ id, name, kind, covers, pageUrl, dataSource: Desks.DATA_SOURCE[adapter].en })),
    };
  }
}
