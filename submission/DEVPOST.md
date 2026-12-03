# Devpost write-up (draft)

> A draft for Mohamed to edit into his own words before submitting. Check every claim
> against the live site. Replace `<HOME URL>` with the hosted address.

## Lost and Found Network

**One lost-item report checks every lost and found desk at once, and the secret details
that prove ownership never leave each organisation's server.**

Live: `<HOME URL>` · Code: https://github.com/kagefire67/lost-and-found-network

## Inspiration

When you lose something in a city, you have to call every organisation separately:
the taxi company, the metro, the mall, the airport, the police. In Dubai, the roads
authority handled 104,162 lost-property reports in taxis in 2025 [1], and Dubai Police
processed 868,110 found items and returned 171,490 to their owners [2]. Every city has
this problem, and most small venues still use a notebook.

## What it does

You describe what you lost in plain English or Arabic: "black leather wallet, Tuesday
evening, mall then taxi home". Your assistant asks each organisation's lost and found
desk for you. Before each one, a card shows exactly what will be sent, and only general
details go.

Desks never publish what they've found. They return only item IDs and questions only the
owner could answer, like "What colour is the lining?". Each desk's own server checks your
answers privately and says only "match" or "no match". Guessing gets three tries; then
the item locks and staff get an alert. After a match, you approve sharing your name and
phone with that one desk, in a dialog the AI never sees, and get a one-time claim code to
show with your ID.

## Why agents?

There is no central platform, and there shouldn't be one. Each organisation keeps its
data and control on its own server, and anyone's agent can ask any desk without signing
up anywhere. The AI does what it is good at, understanding messy reports in two
languages. The ownership check is plain deterministic code on the desk's server, so it
cannot be prompt-injected.

## How we built it

- **Open Agentic Web spec (Profile 0.3).** The home site publishes a 3-agent network
  (coordinator, intake, claim helper). Each desk publishes its own network on its own
  origin, which the home site loads after consent and runs in the visitor's browser.
- **Desk servers** speak MCP. The desk's front agent can only reach a search-only
  address; a separate ownership-checker agent is the only one that can reach the verify
  address. That's least privilege, enforced on the server.
- **Security.** Answers are stored only as HMAC-SHA256 hashes with a server-side pepper.
  There are attempt limits per session, per day and in total, plus a lockout and staff
  alert. Claim codes are random, hashed, single use and expiring. Private context is
  deny-by-default: only one harmless field, `visitor_language`, may travel to a desk.
- **The Lost and Found Desk Kit.** One `desk.config.json` builds a whole desk: a
  bilingual desk page, a staff page to log found items in about 30 seconds and redeem
  codes, the agent network and the manifest. Adapters let a desk keep the system it
  already has. Our three demo desks are three configs, each on a different adapter:
  Sandline Taxi had no system and uses our staff page, Creekline Metro keeps an Excel
  sheet (CSV adapter), and Oasis Mall runs vendor software, read server-to-server over
  its API (DemoVendor adapter).
- **Free for judges.** The home site pays for model calls through a small proxy with a
  fixed model, reply caps, and per-visitor and daily limits.
- **Tested.** Unit tests cover the security rules. A browser test runs the full flow
  across separate origins (search, match, claim, scammer lockout, staff redemption) and
  proves no hidden answer or personal detail leaks. A conformance demo triggers each
  spec safeguard: declined origin, policy-denied origin, invalid network, cycle,
  over-budget, foreign router and private context.

Plain HTML, CSS and JavaScript. No dependencies. Node 22. Hosted on Vercel with Upstash
Redis.

## Challenges

- The runtime offers an agent every tool an MCP server lists, so we enforced least
  privilege on the server with separate search-only and verify-only addresses.
- Keeping personal data away from the AI. The name and phone go from a page dialog
  straight to one desk, and the tests check the model never receives them.
- Making it work without a key for judges, with spending limits.

## What's next

More desk types (airports, hotels, campuses, police), photo matching that stays
server-side, and a public directory of desks.

## Sources

[1] https://www.mediaoffice.ae/en/news/2026/january/19-01/rta-handles-over-104000-lost-property-reports-in-taxis-during-2025
[2] https://www.khaleejtimes.com/uae/dubai-police-lost-and-found-home-delivery-service-uae

Demo organisations (Sandline Taxi, Creekline Metro, Oasis Mall, DemoVendor) and all items are fictional.
