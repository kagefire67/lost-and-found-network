# Lost and Found Network

**One lost-item report checks every lost and found desk at once, and the secret details
that prove ownership never leave each organisation's server.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/),
built on the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
(Profile 0.3). Every organisation and item in this repo is **fictional demo data**.

## Status: M1 (first link)

- `home/`: the visitor's site. Its agent network, `lost_and_found`, has 3 agents:
  - `search_coordinator` (front agent): reads the desk list and today's date, then asks
    each desk after the visitor agrees on a consent card;
  - `intake_agent`: turns a messy report (English or Arabic) into general search fields,
    and holds back the hidden details that prove ownership;
  - `claim_helper`: explains how claiming works.
  It has one site action, `website_get_desks` (read only): the desk list and today's date.
- `orgs/sandline-taxi/`: the first desk, **Sandline Taxi** (fictional), on its own
  origin. Its network, `sandline_taxi_desk`, is loaded by the home site and runs in the
  visitor's browser. In M1 its item search is not connected, and it says so honestly.
  In M2 its tools point at its private server (search, verify ownership, claim).

## Run it locally

Needs **Node.js 22 or newer**. No `npm install` needed: there are no dependencies.

Open two terminals in this folder. In the first, start the home site:

```bash
npm run serve:home
```

In the second, start the Sandline Taxi desk:

```bash
npm run serve:sandline
```

Then open <http://127.0.0.1:8080/> (home) and <http://localhost:8081/> (Sandline).
`127.0.0.1` and `localhost` are different origins to the browser, so this is a real
cross-site test. Use exactly these addresses: on one host name, a saved key cookie would
reach the other site.

To chat, open **⚙ AI model settings** and connect a model (for example **Connect with
OpenRouter**, free with a daily limit). Then try: *"I lost a black leather wallet on
Tuesday evening in a taxi home from the mall."* A consent card asks before the Sandline
desk is contacted.

## Check and test

```bash
npm run check
```

Runs the spec skill's checker on both sites: valid network, manifest matches, partner
allowed, generated files up to date.

```bash
npm test
```

Runs the Node tests in `tests/`.

With both servers running, check the link the way a browser on the home site sees it:

```bash
npm run check:link
```

After changing a `.hocon` file or a manifest, rebuild the generated files:

```bash
npm run build
```

Never edit `*.network.json`, `agent-mcp.json`, `.well-known/` or `bridge/` by hand.

## Layout

| Path | What it is |
|---|---|
| `home/lost_and_found.hocon` | Source of the home agent network (public once hosted) |
| `home/agent-manifest.json` | Discovery file: network, model router, `allowed_peers` |
| `home/desks.js` | The desks the home site can search (one source for page and agents) |
| `home/site-actions.js` | The `get_desks` action the agents call |
| `home/site.js` | Boots the assistant in the page |
| `orgs/sandline-taxi/` | The Sandline Taxi desk site, same structure |
| `*/runtime/` | The spec's browser runtime, copied unchanged into each site |
| `vendor/agentify-website/` | The spec skill's build, serve and check scripts (Apache 2.0, see `VENDORED.md`) |
| `tests/` | Node tests |

## Privacy rules already in place

- Desks only ever get general fields: category, colour, brand, date range and area. The
  agents are told never to send hidden details (contents, marks, serials, wallpaper),
  names, phone numbers or emails to a desk.
- Each desk is contacted only after the visitor agrees on a card that shows the desk
  and the exact request.
- The desk runs in the visitor's browser on the visitor's model. It never receives the
  visitor's key (`npm run check:link` and the browser's Network panel show this).
- Agent network files are public by design, so they hold no secrets. Item details will
  live only on each desk's server (M2).

## Licence

MIT (see `LICENSE`). The vendored runtime and scripts are Apache 2.0.
