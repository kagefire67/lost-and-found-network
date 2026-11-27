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

export class Desks {
  /**
   * The desks, in the order the page lists them.
   */
  static LIST = [
    {
      id: "sandline_taxi",
      name: "Sandline Taxi",
      kind: "Taxi operator",
      covers: "Items left in Sandline Taxi cabs anywhere in the city.",
      pageUrl: "http://localhost:8081/",
      networkUrl: "http://localhost:8081/sandline_taxi_desk",
    },
  ];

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
      desks: Desks.LIST.map((desk) => ({ ...desk })),
    };
  }
}
