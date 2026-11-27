// The desk page's own script: English / Arabic switch with right-to-left layout.
// Strings come from desk-strings.json, which the Desk Kit writes from desk.config.json.
const STORAGE_KEY = "desk-lang";

async function loadStrings() {
  const response = await fetch(new URL("desk-strings.json", import.meta.url));
  return response.json();
}

function apply(strings, lang) {
  const dict = strings[lang] || strings.en;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const text = dict[el.dataset.i18n];
    if (typeof text === "string") el.textContent = text;
  }
  const toggle = document.querySelector("#lang-toggle");
  if (toggle) {
    toggle.textContent = lang === "ar" ? "English" : "العربية";
    toggle.lang = lang === "ar" ? "en" : "ar";
  }
}

const strings = await loadStrings();
let lang = "en";
try { lang = localStorage.getItem(STORAGE_KEY) || "en"; } catch { /* storage blocked */ }
apply(strings, lang);
// site.js sets the assistant's status line after boot; translate it then too.
document.addEventListener("page-strings-changed", () => apply(strings, lang));
document.querySelector("#lang-toggle")?.addEventListener("click", () => {
  lang = lang === "ar" ? "en" : "ar";
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* storage blocked */ }
  apply(strings, lang);
});
