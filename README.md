# Lost and Found Network

**One lost-item report checks every lost and found desk at once, and the secret details
that prove ownership never leave each organisation's server.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/),
built on the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
(Profile 0.3). Every organisation and item in this repository is **fictional demo data**.

## The problem

When you lose something in a city, you have to contact every organisation separately:
the taxi company, the metro, the mall, the airport, the police. Each runs its own system,
and most small places use a notebook. In Dubai alone, the roads authority handled
[104,162 lost-property reports in taxis in 2025](https://www.mediaoffice.ae/en/news/2026/january/19-01/rta-handles-over-104000-lost-property-reports-in-taxis-during-2025),
and Dubai Police [processed 868,110 found items and returned 171,490](https://www.khaleejtimes.com/uae/dubai-police-lost-and-found-home-delivery-service-uae).
Every city has the same problem. Dubai is our worked example.

## Why agents?

There is no central platform here, and there shouldn't be. Each organisation keeps its
data and its control on **its own server**, and **anyone's** agent can ask **any** desk,
without signing up anywhere. A shared database would need everyone to hand their data to
one company.

The AI's job is the messy part: understanding "lost a black wallet Tuesday evening, mall
then taxi home", in English or Arabic, and guiding the claim. The ownership check itself
is **plain deterministic code on the desk's server**. It cannot be prompt-injected, and
it costs nothing to run.

## How it works

```
Visitor's browser, on the home site (all agents run here, per the spec)
├─ search_coordinator   front agent: reads the desk list, asks consent, calls each desk
├─ intake_agent         turns a messy report (EN/AR) into general search fields
├─ claim_helper         turns the visitor's answers into one verify request
└─ create_claim         page action: a private dialog sends name + phone to ONE desk

Desk sites (one per organisation, each on its own origin, built by the Desk Kit)
├─ <desk>_desk_agent    front agent: search only            -> /api/mcp-search
└─ ownership_checker    internal agent: verify only          -> /api/mcp-verify

Desk servers (same origin as their desk site; private)
├─ search_items         returns item IDs + generic questions, never details
├─ verify_ownership     deterministic match; replies only match / no_match / locked
├─ /api/claim           verified match + approved contact -> one-time claim code
└─ /api/staff/*         staff page: log items, redeem codes, alerts, unlock
```

1. A visitor describes the loss on the home site.
2. For each desk that could hold it, a **consent card** shows the desk and the exact
   request (only general fields, such as "wallet, black, 24–25 Nov, mall") before
   anything is sent. The desk's agent network then loads **from the desk's own site**
   and runs in the visitor's browser.
3. The desk returns candidate **item IDs and questions**, such as "What colour is the
   lining?". Never details.
4. The visitor answers. The desk's server checks the answers privately and says only
   `match` or `no_match`.
5. On a match, the visitor approves sharing their name and phone with **that one desk**,
   in a dialog the AI never sees, and gets a **one-time claim code** to show with photo
   ID.

## The security design

| Threat | What stops it |
|---|---|
| Scammers read item descriptions and claim them | Desks publish no item details. Search returns only IDs and questions. |
| Secrets leak through the browser | Network files are public by design, so secrets live **only** on each desk's server. Tests scan every response for hidden answers. |
| Guessing against the yes/no checker | Limits per claimant session, per item per day, and in total. After 3 wrong answers the item **locks** and staff get an **alert**. The reply never says which answer was wrong. |
| A leaked database reveals answers | Answers are stored only as **HMAC-SHA256 hashes** with a server-side pepper, so they can't be tested offline either. Claim codes and tokens are random and stored hashed. |
| Prompt injection talks the checker into "match" | No AI in the check. It is deterministic code. Desk replies are treated as data, not instructions. |
| An agent does more than its job | **Least privilege on the server**: the desk's front agent can only reach a search-only address; only the internal checker can verify. |
| Personal data spreads | Desks get only general fields. Name and phone go from a private dialog to **one** desk, after approval, never into a prompt. Tests prove the model never receives them. |
| Codes get reused | Claim codes are single use, expire (72 h by default) and are redeemed by staff with an ID check. |
| Someone abuses the free model | The paid proxy forces one model, caps reply length and request size, and limits per IP per hour and per day. Set a spending limit on the provider key too. |

## Try it locally

Needs **Node.js 22 or newer**. No `npm install`: the project has no dependencies.
On Windows PowerShell, type `npm.cmd` instead of `npm`.

Open three terminals in this folder and run one command in each:

```bash
npm run serve:home
```
```bash
npm run serve:sandline
```
```bash
npm run serve:creekline
```

Open <http://127.0.0.1:8080/>. The three sites use three different host names
(`127.0.0.1`, `localhost`, `[::1]`), so they are three origins, as on the real web. To
chat locally, connect a model in **⚙ AI model settings** (for example **Connect with
OpenRouter**). The hosted site pays for judges' model calls, so there they need no key.

Each desk server prints a **staff password** when it starts. Use it on
<http://localhost:8081/staff.html>.

### Demo answer sheet

These fake items exist so testers can try both paths. Found dates move with today's
date, so say you lost it two or three days ago.

| Desk | Item | Search for | Owner's answers (any 2 of 3) |
|---|---|---|---|
| Sandline Taxi | ST-1042 | black wallet | a **gym card** (or library card) · **initials MS** engraved · **red** lining |
| Sandline Taxi | ST-1043 | black phone | **cat** wallpaper · **falcon** sticker · **green** case |
| Creekline Metro | CM-2207 | black wallet | a **student card** · a **football club logo** · **grey** lining |

The scammer path: answer ST-1043's questions wrongly three times. The item locks, and
the alert appears on the Sandline staff page. Demo items reset themselves an hour after
being claimed or locked (`demoResetMinutes`), so the next tester can try again. Items
staff log never reset.

Real desks never keep answers in a repository. Staff log items on the staff page (or
import a CSV), and the server stores only hashes.

## Tests

```bash
npm test
```
Unit tests (Node's built-in runner): desk server security rules, the paid proxy, the
Desk Kit and the CSV adapter.

```bash
npm run check
```
The spec skill's own build check on all three sites.

```bash
npm run e2e
```
The whole flow in a real browser across three origins, with a **scripted stand-in
model**, so no account is needed. It covers search, match, claim, the scammer lockout,
the staff alert and redemption, and checks that no secret or personal detail leaks.

```bash
npm run e2e:dist
```
The same flow on the **packaged** sites, in judge mode: no key in the browser, every
model call through the paid proxy.

The two e2e commands need Playwright, which is not a project dependency:
`npm install --no-save playwright` and then `npx playwright install chromium`.

## The Lost and Found Desk Kit

Any organisation can run its own desk. We never touch anyone's database.

- **One config file.** `orgs/<desk>/desk.config.json` holds the name in English and
  Arabic, what the desk covers, colours, attempt limits and claim-code expiry.
  `node kit/build-desk.mjs orgs/<desk>` builds the whole desk site: the bilingual desk
  page, the staff page, the agent network, the manifest and the runtime, then runs the
  spec's checks.
- **New desk in one command:**

```bash
node kit/new-desk.mjs oasis-mall --name "Oasis Mall" --kind "Shopping mall" --covers "Items found anywhere in Oasis Mall." --prefix OM --port 8085
```

- **Staff page** (`/staff.html`): log a found item in about 30 seconds (public fields
  plus 2–4 hidden-detail questions), redeem claim codes, see alerts, unlock items.
- **CSV adapter** for an existing list:

```bash
node kit/csv-import.mjs <desk URL> items.csv
```

  It needs `STAFF_TOKEN` set. `kit/examples/items.example.csv` shows the columns.
- **Deploy:** `npm run package` builds a Vercel-ready folder per site. See
  [DEPLOY.md](DEPLOY.md).

Sandline Taxi and Creekline Metro are just two configs built by this kit.

## Spec conformance

See [CONFORMANCE.md](CONFORMANCE.md) for each check and how to see it.

## Layout

| Path | What it is |
|---|---|
| `home/` | The home site: page, 3-agent network (`lost_and_found.hocon`), `create_claim` action, private claim dialog |
| `orgs/<desk>/desk.config.json` | A desk's settings |
| `orgs/<desk>/demo-items.json` | A desk's fake seed items. Server-only, never in `public/`. |
| `orgs/<desk>/public/` | The desk's built website. Don't edit it: rebuild with the kit. |
| `kit/server/` | The shared desk server: search, verify, limits, claim codes, staff API, paid model proxy, stores |
| `kit/templates/desk/` | Desk Kit templates |
| `kit/*.mjs` | Kit commands: build, new desk, dev server, package, preview, CSV import, hosted check |
| `deploy/` | Where each site is hosted |
| `tests/` | Unit tests and the end-to-end browser test |
| `vendor/agentify-website/` | The spec skill's runtime and scripts (Apache 2.0, see `VENDORED.md`) |

## Limits, honestly

- The browser runtime is the spec skill's copy of nsdeploy, unchanged. Its chat
  interface is English, though the page, the claim dialog and the agents' replies follow
  the visitor's language.
- Each desk call asks for consent, as the spec requires. **Always allow** skips the card
  for that desk until the page is reloaded.
- The verification token passes through the AI on its way to the claim action. It is
  single use, bound to one item, expires in 30 minutes, and is useless without the
  visitor approving the claim dialog.
- Without the Redis store (local runs), counters live in memory and reset on restart.

## Licence

MIT (see `LICENSE`). The vendored runtime and scripts are Apache 2.0.
