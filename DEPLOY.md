# Deploy the Lost and Found Network (Vercel, free tier)

You deploy **five separate Vercel projects**: the home site, three desks (Sandline
Taxi, Creekline Metro, Oasis Mall) and DemoVendor, the fictional vendor Oasis Mall
reads from.
They must be separate so each has its own origin, which the spec's cross-site check
needs. Each project is a folder that `npm run package` makes in `dist/`.

Commands are for **Windows PowerShell**. Type `npm.cmd` and `npx.cmd`, not `npm` and
`npx`, unless you changed PowerShell's script policy. Run everything from the repository
folder, for example `C:\Users\asus\lost-and-found-network`.

Never put a secret in a file in this repository. Secrets go only into Vercel's dashboard
(Project, then Settings, then Environment Variables).

## 0. What you need (all free)

| Account | What for |
|---|---|
| [Vercel](https://vercel.com/signup) (Hobby plan) | Hosting the three sites |
| Upstash Redis, added from inside Vercel (Storage tab) | Attempt counters, locks, claim codes, staff-logged items |
| An AI provider key with a **spending limit**, for example [OpenRouter](https://openrouter.ai) | The free model judges use, through the home site's proxy |

## 1. Choose the three addresses

Open `deploy/sites.json`. It holds the address of each site:

```json
{
  "home": { "url": "https://lost-and-found-home.vercel.app" },
  "desks": {
    "sandline-taxi": { "url": "https://sandline-taxi-desk.vercel.app" },
    "creekline-metro": { "url": "https://creekline-metro-desk.vercel.app" },
    "oasis-mall": { "url": "https://oasis-mall-desk.vercel.app" }
  },
  "demoVendor": { "url": "https://demovendor-api.vercel.app" },
  "publisherFunded": true
}
```

You only know the real addresses after the first deploy, because Vercel may add a
suffix if a name is taken. That's fine: deploy once, fix this file, then deploy again
(step 5).

## 2. Package

```bash
npm.cmd run package
```

This writes `dist/home`, `dist/sandline-taxi`, `dist/creekline-metro`, `dist/oasis-mall`
and `dist/demo-vendor`. Each folder
holds a `public/` folder (the website), an `api/` folder (one small server function per
route) and a `vercel.json`.

## 3. Deploy each folder

Log in once:

```bash
npx.cmd vercel login
```

Then deploy each folder. The first time, Vercel asks a few questions. Answer **Y** to "Set up
and deploy", pick your account, answer **N** to "Link to existing project", and give the
project name shown below. Accept the defaults for the rest.

```bash
npx.cmd vercel deploy dist/sandline-taxi --prod
```
Project name: `sandline-taxi-desk`

```bash
npx.cmd vercel deploy dist/creekline-metro --prod
```
Project name: `creekline-metro-desk`

```bash
npx.cmd vercel deploy dist/oasis-mall --prod
```
Project name: `oasis-mall-desk`

```bash
npx.cmd vercel deploy dist/demo-vendor --prod
```
Project name: `demovendor-api`

```bash
npx.cmd vercel deploy dist/home --prod
```
Project name: `lost-and-found-home`

At the end of each deploy, Vercel prints the **Production** address. Write them down.

## 4. Add the settings (environment variables)

In the Vercel dashboard, open each project, then **Settings**, then **Environment
Variables**.

**Storage (home and the three desks).** In the Vercel dashboard, go to **Storage** and create
an **Upstash Redis** database on the free plan. Then **Connect** it to the home project and the three desk projects. Vercel adds the variables itself (`KV_REST_API_URL` and `KV_REST_API_TOKEN`).
One database is fine: each site's keys have their own prefix.

**Each desk project** (`sandline-taxi-desk`, `creekline-metro-desk`, `oasis-mall-desk`):

| Name | Value |
|---|---|
| `DESK_PEPPER` | a long random value, different for each desk (see below). Never change it after items are logged, or their answers stop matching. |
| `STAFF_TOKEN` | the staff page password for that desk |

**DemoVendor and Oasis Mall** share one more setting, the vendor's API key. Use the same
random value in both projects:

| Project | Name | Value |
|---|---|---|
| `demovendor-api` | `DEMO_VENDOR_API_KEY` | a long random value |
| `oasis-mall-desk` | `DEMO_VENDOR_API_KEY` | the same value |

Make a random value with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

**The home project** (`lost-and-found-home`):

| Name | Example value |
|---|---|
| `LLM_UPSTREAM_URL` | `https://openrouter.ai/api/v1` |
| `LLM_API_KEY` | your provider key. Set a **credit limit on the key itself** at the provider, for example $5. |
| `LLM_MODEL` | a small, cheap model that is good at tool calls, as named by your provider |
| `LLM_PER_IP_HOUR` | `60` (optional) |
| `LLM_PER_DAY` | `3000` (optional) |
| `LLM_MAX_TOKENS` | `1200` (optional) |

Settings take effect on the **next** deploy, which step 5 does.

## 5. Fix the addresses, package again, deploy again

1. Put the five real Production addresses into `deploy/sites.json`.
2. Package and deploy all five again:

```bash
npm.cmd run package
```
```bash
npx.cmd vercel deploy dist/sandline-taxi --prod
```
```bash
npx.cmd vercel deploy dist/creekline-metro --prod
```
```bash
npx.cmd vercel deploy dist/oasis-mall --prod
```
```bash
npx.cmd vercel deploy dist/demo-vendor --prod
```
```bash
npx.cmd vercel deploy dist/home --prod
```

From now on, after any change, repeat only this step.

## 6. Check it

```bash
npm.cmd run check:hosted
```

This loads every site the way another site's browser would, and checks the desks' tool
servers and the home site's model route. Then open the home address in a private
browser window (no saved key). The first line of **⚙ AI model settings** should say
the site pays, and the chat should answer.

The staff pages are at `https://<desk address>/staff.html`, with that desk's `STAFF_TOKEN`.

## If something goes wrong

- **The chat says no free model is set up**: one of the `LLM_*` settings is missing on
  the home project, or you didn't deploy again after adding it.
- **"Failed to fetch" when the assistant contacts a desk**: the address in
  `deploy/sites.json` doesn't match the desk's real address. Fix it, then repeat step 5.
- **A desk's server answers 500**: open the project's **Logs** in Vercel. A missing
  `DESK_PEPPER` stops the desk on purpose.
- **Oasis Mall finds nothing**: the two `DEMO_VENDOR_API_KEY` values differ, or the
  `demoVendor` address in `deploy/sites.json` is wrong. Oasis Mall's **Logs** say
  "DemoVendor answered HTTP 401" or similar.
- **Attempt counters reset**: the Upstash database isn't connected to that project, so
  the desk fell back to memory.
- **Visitors see a Vercel login page**: turn off **Deployment Protection** for Production
  in the project's settings.

## Before the deadline

- Keep the free model running until judging ends, as the rules require. Check the
  provider's usage page now and then.
- Open a pull request that adds the home site to the challenge's
  [list of agentic websites](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md).
