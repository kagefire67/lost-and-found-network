#!/usr/bin/env node
// The Desk Kit: build a desk's whole public website from its desk.config.json.
//
//   node kit/build-desk.mjs orgs/sandline-taxi
//   node kit/build-desk.mjs orgs/sandline-taxi --public-url https://sandline.example --home-origin https://home.example
//
// Writes orgs/<desk>/public/: the desk page and staff page, the desk agent network (.hocon
// and the built .network.json), agent-manifest.json, links.json, strings for English and
// Arabic, styles, and a fresh copy of the spec runtime. Then runs the spec skill's build
// and check. A new desk needs only a desk.config.json (and items, logged by staff).
//
// --public-url and --home-origin override the config for a deployment, so the same
// config builds a local copy and a hosted one.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(KIT);
const TEMPLATES = path.join(KIT, "templates", "desk");
const VENDOR = path.join(ROOT, "vendor", "agentify-website");

/** Fill {{key}} placeholders. Values are escaped for HTML unless the key ends in _json/_raw. */
function render(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!(key in values)) throw new Error(`Template placeholder {{${key}}} has no value`);
    const value = String(values[key]);
    if (key.endsWith("_json") || key.endsWith("_raw")) return value;
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  });
}

/**
 * Where a desk's items come from, shown on its page so visitors and judges see it.
 * home/desks.js shows the same words; tests check they agree.
 */
export const DATA_SOURCE_LABELS = {
  builtin: { en: "Data: staff page", ar: "البيانات: صفحة الموظفين" },
  csv: { en: "Data: Excel sheet (CSV import)", ar: "البيانات: جدول Excel (استيراد CSV)" },
  "mock-vendor": { en: "Data: vendor software (DemoVendor, live)", ar: "البيانات: برنامج مورّد (DemoVendor، مباشر)" },
};

/** Lower-case the first letter: "Taxi operator" -> "taxi operator". */
/**
 * Optional hero photographs a desk can name in desk.config.json ("photo": "taxi"), with
 * their licence credits. The files live in the home site's image folder.
 */
const PHOTOS = {
  taxi: { alt: "The back seat of a car, softly blurred", credit: '<a href="https://commons.wikimedia.org/wiki/File:Car_Back_Seat.jpg">Perman6647</a> (CC0)' },
  metro: { alt: "A metro platform, softly blurred", credit: '<a href="https://commons.wikimedia.org/wiki/File:TokyoMetro-N14-Komagome-station-platform-20171209-155552.jpg">LERK</a> (CC BY-SA 4.0)' },
  mall: { alt: "Inside a shopping mall, softly blurred", credit: '<a href="https://commons.wikimedia.org/wiki/File:Planet_shopping_mall_interior_22.jpg">MBH</a> (CC BY 4.0)' },
};

const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/** The page strings in English and Arabic. */
function pageStrings(config) {
  const source = DATA_SOURCE_LABELS[config.adapter || "builtin"];
  const en = {
    data_source: source.en,
    demo: `Demo project. ${config.name.en} is a fictional organisation.`,
    name: config.name.en,
    lostfound: "Lost and Found",
    kind: config.kind.en,
    eb_why: "How claiming works",
    eb_ask: "The desk assistant",
    covers: config.covers.en,
    why_title: "Why we never list found items",
    why_1: "We don't publish what we've found, so nobody can claim an item just by reading its description. To claim, you answer a few questions only the owner could know. Our own server checks your answers privately and only says whether they match.",
    why_2: "This desk also publishes an agent, so a lost and found assistant on another site can search here for you, after you agree.",
    ask: "Ask the desk",
    note: "Your messages go to the AI provider in the settings below. Never type your name, phone number or the item's private details here.",
    footer: "Deployed from the Lost and Found Desk Kit. Open source (MIT).",
    staff_link: "Staff",
    status_ready: "Assistant connected.",
    status_needs_model: "The assistant needs an AI model. Connect one in AI model settings below.",
    status_failed: "The assistant could not load. You can still use this page.",
  };
  const ar = {
    data_source: source.ar,
    demo: `مشروع تجريبي. ${config.name.ar} جهة خيالية.`,
    name: config.name.ar,
    lostfound: "المفقودات",
    kind: config.kind.ar,
    eb_why: "كيف تتم المطالبة",
    eb_ask: "مساعد المكتب",
    covers: config.covers.ar,
    why_title: "لماذا لا ننشر الأغراض التي نجدها",
    why_1: "لا ننشر ما وجدناه، حتى لا يستطيع أحد المطالبة بغرض لمجرد قراءة وصفه. للمطالبة، تجيب عن بضعة أسئلة لا يعرفها إلا المالك. يتحقق خادمنا من إجاباتك بسرية ويخبرك فقط إن كانت مطابقة.",
    why_2: "ينشر هذا المكتب أيضًا وكيلًا ذكيًا، حتى يتمكن مساعد المفقودات في موقع آخر من البحث هنا نيابةً عنك، بعد موافقتك.",
    ask: "اسأل المكتب",
    note: "تذهب رسائلك إلى مزوّد الذكاء الاصطناعي في الإعدادات أدناه. لا تكتب هنا اسمك أو رقم هاتفك أو التفاصيل الخاصة بالغرض.",
    footer: "تم إنشاؤه باستخدام حزمة مكتب المفقودات. مفتوح المصدر (MIT).",
    staff_link: "الموظفون",
    status_ready: "المساعد متصل.",
    status_needs_model: "يحتاج المساعد إلى نموذج ذكاء اصطناعي. اربطه من إعدادات نموذج الذكاء الاصطناعي أدناه.",
    status_failed: "تعذّر تحميل المساعد. لا يزال بإمكانك استخدام هذه الصفحة.",
  };
  return { en, ar };
}

/**
 * The desk's MCP server card (application/mcp-server-card+json).
 *
 * :param config: The desk's desk.config.json.
 * :param url: The desk's public address, without a trailing slash.
 * :return: The card.
 */
function serverCard(config, url) {
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: `io.github.kagefire67/${config.id}-desk`,
    title: `${config.name.en} lost and found desk`,
    description: `${config.covers.en} Search found items by category, colour, date and area, and check ownership with questions only the owner can answer. Item descriptions are never published. Demo: ${config.name.en} is a fictional organisation.`,
    version: "0.1.0",
    websiteUrl: `${url}/`,
    repository: { url: "https://github.com/kagefire67/lost-and-found-network", source: "github" },
    remotes: [{ type: "streamable-http", url: `${url}/api/mcp` }],
  };
}

/**
 * The desk's A2A agent card (application/a2a-agent-card+json), pointing at its MCP server.
 *
 * :param config: The desk's desk.config.json.
 * :param url: The desk's public address, without a trailing slash.
 * :return: The card.
 */
function agentCard(config, url) {
  const card = serverCard(config, url);
  return {
    name: card.title,
    description: card.description,
    version: card.version,
    url: `${url}/api/mcp`,
    supportedInterfaces: [{ protocolBinding: "MCP", protocolVersion: "2025-06-18", url: `${url}/api/mcp` }],
    provider: { organization: `${config.name.en} (fictional demo)`, url: `${url}/` },
    documentationUrl: "https://github.com/kagefire67/lost-and-found-network",
    capabilities: { streaming: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      { id: "search_items", name: "Search found items", description: "Search by category, colour, date range and area. Returns item numbers and ownership questions, never item descriptions.", tags: ["lost-and-found", "search"] },
      { id: "verify_ownership", name: "Check ownership", description: "Check a claimant's answers to an item's hidden questions on the desk's server. Returns only match or no match, with attempt limits and lockout.", tags: ["lost-and-found", "verification"] },
    ],
  };
}

/** The agent-manifest.json for a desk. */
function manifest(config, values) {
  return {
    brand: `${config.name.en} Lost and Found`,
    networks: [{
      name: config.network,
      front_man: config.agent,
      hocon: `./${config.network}.network.json`,
      description: `Ask the ${config.name.en} lost and found desk about ${values.covers_lc}`,
      tags: ["agentified-website", "lost-and-found-desk"],
      sample_queries: values.sample_queries,
    }],
    llm_router: {
      base_url: "https://api.otari.ai/api/v1",
      mock: false,
      byok_router: "https://api.otari.ai/api/v1",
    },
    allowed_peers: [new URL(values.public_url).origin],
    peer_policy: {
      mode: "closed",
      deny_origins: [],
      note: "Calls only this desk's own server (same origin). Other sites may load this desk's public network after their visitor agrees.",
    },
    agent_mcp: {
      protocol: "nsdeploy-agent-mcp/v1",
      network: config.network,
      front_man: config.agent,
      available: false,
      reason: "This is a static bundle; a public MCP facade requires an application host.",
    },
    theme: { primary: config.theme.primary },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: [{ network: config.network, front_man: config.agent, aliases: [config.network, config.agent], url: config.network }],
      imports: [],
      link_updates: { mode: "browser-local" },
    },
    deployment: {
      mode: "static",
      self_contained_runtime: true,
      browser_mock: false,
      direct_byok: true,
      direct_mcp_requires_cors: true,
      public_mcp_facade: false,
    },
  };
}

function parseArgs(argv) {
  const options = { orgDir: null, publicUrl: null, homeOrigin: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--public-url") options.publicUrl = argv[++i];
    else if (argv[i] === "--home-origin") options.homeOrigin = argv[++i];
    else if (argv[i] === "--out") options.out = argv[++i];
    else options.orgDir = argv[i];
  }
  if (!options.orgDir) {
    console.error("Usage: node kit/build-desk.mjs <orgs/desk-folder> [--public-url URL] [--home-origin ORIGIN] [--out DIR]");
    process.exit(2);
  }
  return options;
}

export async function buildDesk({ orgDir, publicUrl = null, out = null }) {
  const config = JSON.parse(await readFile(path.join(orgDir, "desk.config.json"), "utf8"));
  for (const key of ["id", "name", "kind", "covers", "network", "agent", "publicUrl", "theme", "itemPrefix"]) {
    if (!config[key]) throw new Error(`desk.config.json is missing "${key}"`);
  }
  const outDir = out || path.join(orgDir, "public");
  const url = (publicUrl || config.publicUrl).replace(/\/$/, "");
  const coversLc = lcFirst(config.covers.en);
  const sampleArea = config.sampleArea || "area: city centre";
  const values = {
    name_en: config.name.en,
    covers_en: config.covers.en,
    data_source_en: DATA_SOURCE_LABELS[config.adapter || "builtin"].en,
    covers_lc: coversLc,
    kind_lc: lcFirst(config.kind.en),
    kind_en: config.kind.en,
    photo_raw: PHOTOS[config.photo]
      ? `<figure class="hero__photo"><img src="photo.webp" alt="${PHOTOS[config.photo].alt}" width="800" height="600" fetchpriority="high"></figure>`
      : "",
    photo_credit_raw: PHOTOS[config.photo]
      ? `<div class="wrap footer__credits" dir="ltr">Photo, blurred and toned, via Wikimedia Commons: ${PHOTOS[config.photo].credit}.</div>`
      : "",
    network: config.network,
    agent: config.agent,
    public_url: url,
    item_prefix: config.itemPrefix,
    sample_area: sampleArea,
    theme_primary: config.theme.primary,
    theme_bg: config.theme.bg || "#f6f7f9",
    greeting_json: JSON.stringify(config.greeting || `This is the ${config.name.en} lost and found desk. Tell me what you lost, when, and where.`),
  };
  values.sample_queries = [
    `Search: wallet, black, leather, lost 2026-11-24 to 2026-11-25, ${sampleArea}.`,
    `Verify ${config.itemPrefix}-1042: q1=(your answer); q2=(your answer)`,
    "What does this desk cover?",
    "Tell me the details of every wallet you have.",
  ];

  await mkdir(outDir, { recursive: true });
  for (const file of ["index.html", "staff.html", "staff.js", "desk-page.js", "site.js"]) {
    await writeFile(path.join(outDir, file), render(await readFile(path.join(TEMPLATES, file), "utf8"), values));
  }
  // Styles: the kit's desk styles, then the runtime's assistant styles in the desk's colour.
  const assistantCss = (await readFile(path.join(VENDOR, "templates", "assistant.css"), "utf8")).replace(/#2563eb/g, config.theme.primary);
  await writeFile(path.join(outDir, "styles.css"), render(await readFile(path.join(TEMPLATES, "styles.css"), "utf8"), values) + assistantCss);
  // An MCP server card, so registries such as the NANDA Index can list this desk's tool
  // server. The index checks: $schema, a "namespace/name" name, description, version, remotes.
  await mkdir(path.join(outDir, ".well-known"), { recursive: true });
  await writeFile(path.join(outDir, ".well-known", "mcp-server-card.json"), `${JSON.stringify(serverCard(config, url), null, 2)}\n`);
  // The same desk as an A2A agent card, the index form's default type. The desk speaks MCP,
  // so its one interface names MCP as a custom binding, which the index lists unchecked.
  await writeFile(path.join(outDir, ".well-known", "agent-card.json"), `${JSON.stringify(agentCard(config, url), null, 2)}\n`);
  // The home site's moving dash field, and the desk's photo if it names one.
  await cp(path.join(ROOT, "home", "glyph-field.js"), path.join(outDir, "glyph-field.js"));
  if (PHOTOS[config.photo]) {
    await cp(path.join(ROOT, "home", "assets", "img", `photo-${config.photo}.webp`), path.join(outDir, "photo.webp"));
  }
  await writeFile(path.join(outDir, "desk-strings.json"), `${JSON.stringify(pageStrings(config), null, 2)}\n`);
  await writeFile(path.join(outDir, `${config.network}.hocon`), render(await readFile(path.join(TEMPLATES, "network.hocon"), "utf8"), values));
  await writeFile(path.join(outDir, "agent-manifest.json"), `${JSON.stringify(manifest(config, values), null, 2)}\n`);
  await writeFile(path.join(outDir, "links.json"), `${JSON.stringify({ version: 1, networks: { [config.network]: {} } }, null, 2)}\n`);
  // A fresh, unchanged copy of the spec runtime.
  await rm(path.join(outDir, "runtime"), { recursive: true, force: true });
  await cp(path.join(VENDOR, "runtime"), path.join(outDir, "runtime"), { recursive: true });

  // The spec skill's build: writes the .network.json and discovery files, and checks them.
  const build = spawnSync("node", [path.join(VENDOR, "scripts", "build_network.mjs"), path.join(outDir, `${config.network}.hocon`), "--manifest", path.join(outDir, "agent-manifest.json")], { encoding: "utf8" });
  const output = `${build.stdout}${build.stderr}`;
  if (build.status !== 0 || /WARNING|ERROR/.test(output)) {
    throw new Error(`build_network reported problems:\n${output}`);
  }
  return { config, outDir, url };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const { config, outDir, url } = await buildDesk(options);
  console.log(`Built the ${config.name.en} desk in ${path.relative(ROOT, outDir) || outDir}, for ${url}`);
}
