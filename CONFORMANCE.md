# Spec conformance

How the Lost and Found Network meets each interoperability check in section 6 of the
[Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
(Profile 0.3), and where to see it.

**Automated evidence:**

```bash
npm run check
```
The spec skill's own build check, on all three sites.

```bash
npm run e2e
```
The whole flow in a real browser.

```bash
npm run e2e:dist
```
The same, on the packaged sites, with the site-paid model.

```bash
npm run conformance
```
One browser case per safeguard, with screenshots.

The browser tests use a scripted stand-in model, so they run without an account. See
"Tests" in the README.

| Spec check | How we meet it | Where to see it |
|---|---|---|
| Publish a two-agent HOCON network and a manifest from an ordinary HTTPS host | Home: `lost_and_found` has 3 agents (`search_coordinator`, `intake_agent`, `claim_helper`). Each desk has 2 (its search agent and `ownership_checker`). All are static files with `agent-manifest.json`, hosted on Vercel. | `home/lost_and_found.hocon`, `orgs/*/public/*.hocon`; `npm run check` |
| Run in a browser with the site's default router and model; if BYOK is offered, that path too | The hosted home site's manifest sets a **publisher-funded** router (our proxy), so visitors chat with no key. BYOK stays available in ⚙ AI model settings. | `npm run e2e:dist`, which checks "the chat works with no key in the browser" and "every model call came through the home site's proxy"; `npm run e2e` covers BYOK |
| Call an internal agent and at least one grounded capability (MCP or a site action) | The coordinator calls `intake_agent` and `claim_helper`, the site actions `website_get_desks` and `website_create_claim`, and each desk calls its MCP server (`search_items`, `verify_ownership`). | `npm run e2e`, which checks that all agents ran and both desk servers answered MCP calls |
| After approval, load an exactly named network from a second origin and run it in the caller's browser | Each desk is its own origin. A consent card names the desk and shows the request; only after **Allow** does the browser fetch the desk's manifest and network, which then run locally. | `npm run e2e` (consent cards, 2 desks); `npm run check:link` |
| With a user key active, the second site never receives it and cannot change the caller's router | Desk servers never see an `Authorization` header or the key. A desk manifest naming its own router is ignored. | `npm run e2e` ("every model call carried the visitor's key to the router only"); `npm run conformance` case 6 |
| Private context is absent at the peer unless a named field is explicitly allowed | `search_coordinator` allows exactly one field downstream: `visitor_language`. The runtime's private `backend_token` never reaches a desk. The visitor's name and phone are never private context at all: they go from the claim dialog to one desk. | `npm run conformance` case 7; `npm run e2e` (the model never receives name or phone) |
| Stop an invalid network with a visible error | A desk network that references a missing agent fails validation before any model call: "Error from tool … failed validation". | `npm run conformance` case 3 |
| Stop a composition cycle | Desk A calls desk B, which tries to call desk A again: the runtime doesn't offer the call-back, and records `composition_skip: already visited in this request`. | `npm run conformance` case 5 (trace event) |
| Stop an over-budget request with a visible error | A second call to the same desk in one message: "Skipped Sandline Taxi lost and found desk: that network was already consulted for this query." | `npm run conformance` case 4 |
| Stop a denied origin with a visible error | The visitor declines the card: "The user declined to contact localhost:8081", and nothing reaches that desk. An origin missing from `allowed_peers`: "Policy: … is not in lost_and_found's allowed_peers; refusing to contact it." | `npm run conformance` cases 1 and 2 |

## Beyond the minimum

- **Writes have runtime-owned confirmation** (spec 3.1, 5). `website_create_claim` is
  `irreversible`. The page's dialog names the one destination and the item, and collects
  the contact details itself.
- **Fail closed** (spec 5). Desk tools return explicit `no_match`, `locked` and
  `no_attempts_left` results, and claims fail without a valid, unexpired, single-use
  token.
- **Peer output is data, not instructions** (spec 5). Every agent's instructions say so,
  and the ownership decision isn't made by an agent at all.
- **Least privilege.** The runtime offers an agent every tool an MCP server lists, so
  the desk server publishes a search-only address and a verify-only address. Each desk
  agent is pointed at the one its job needs.

## Still to check by hand

- Run the challenge's official validation script on the hosted sites once it is
  published in the spec repository.
- After deploying, run `npm run check:hosted` and try the hosted home site in a private
  window with no saved key.
