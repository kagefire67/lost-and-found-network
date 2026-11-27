# Vendored: agentify-website skill tools

This folder is a copy of `skills/agentify-website/` (only `scripts/`, `templates/` and
`runtime/`) from the challenge repository
<https://github.com/cognizant-ai-labs/agentic-web>, at commit `90d561d` (26 Nov 2026).
It is licensed under Apache License 2.0 (see `LICENSE`); the runtime also carries its own
`runtime/LICENSE.txt`.

Why it is here: so this project can build and check its sites without a second checkout.

- `scripts/build_network.mjs` turns a `.hocon` into the published `.network.json` and
  checks it (use `--check` to check without writing).
- `scripts/serve_site.mjs` serves a site locally with the CORS headers a real host sends.
- `scripts/check_partner.mjs` loads a site's public files the way another site would.
- `templates/` is read by `build_network.mjs` (it compares our partner rules with it).
- `runtime/` is the browser runtime. Each site has its own copy in `<site>/runtime/`,
  because each site is hosted on its own origin. Never edit any of these copies.

To update: copy the same three folders from a newer checkout, then re-copy `runtime/`
into `home/runtime/` and `orgs/*/runtime/`, rebuild, and run the tests.
