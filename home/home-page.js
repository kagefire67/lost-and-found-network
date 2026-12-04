// The home page's own script: English / Arabic switch with right-to-left layout.
// Strings come from home-strings.json.
//   data-i18n="key"       sets the element's text
//   data-i18n-html="key"  the same, where *one phrase* is set in <strong> (built as DOM, never as HTML)
//   data-i18n-aria="key"  sets aria-label
const STORAGE_KEY = "home-lang";

async function loadStrings() {
  const response = await fetch(new URL("home-strings.json", import.meta.url));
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
  for (const el of document.querySelectorAll("[data-i18n-aria]")) {
    const text = dict[el.dataset.i18nAria];
    if (typeof text === "string") el.setAttribute("aria-label", text);
  }
  for (const el of document.querySelectorAll("[data-i18n-html]")) {
    const text = dict[el.dataset.i18nHtml];
    if (typeof text !== "string" || el.dataset.i18nLang === lang) continue;
    // "before *strong* after": text nodes and one <strong>, so no markup is ever parsed.
    const [before, strong = "", after = ""] = text.split("*");
    const b = document.createElement("strong");
    b.textContent = strong;
    el.replaceChildren(before, b, after);
    el.dataset.i18nLang = lang;
  }
  // data-type-in: the words appear one by one, as if typed (CSS animation, word-in).
  for (const el of document.querySelectorAll("[data-type-in]")) {
    if (el.dataset.typedLang === lang) continue;
    el.dataset.typedLang = lang;
    const words = (dict[el.dataset.typeIn] || el.textContent).split(/(\s+)/);
    el.replaceChildren(...words.map((w, i) => {
      if (/^\s+$/.test(w)) return w;
      const span = document.createElement("span");
      span.className = "word";
      span.style.animationDelay = `${300 + i * 45}ms`;
      span.textContent = w;
      return span;
    }));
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

// "Try it" buttons in the judge panel: put the exact prompt into the chat's text box, scroll
// there and focus it, so judges never copy and paste. Without the chat, copy it instead.
for (const button of document.querySelectorAll(".copy-btn[data-copy]")) {
  button.addEventListener("click", async () => {
    const text = document.getElementById(button.dataset.copy)?.textContent.trim() || "";
    const input = document.querySelector("#ns-input");
    if (input) {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("#assistant")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => input.focus({ preventScroll: true }), 400);
    } else {
      try { await navigator.clipboard.writeText(text); } catch { return; }
    }
    const dict = strings[lang] || strings.en;
    button.textContent = dict.judge_copied || "In the chat";
    clearTimeout(button.resetTimer);
    button.resetTimer = setTimeout(() => { button.textContent = dict.judge_copy || "Try it"; }, 2000);
  });
}
