// Mounts the assistant inside the page. Loaded with:
//   <script type="module" src="site.js"></script>
// Based on the agentify-website skill's templates/site.js, trimmed for M1: this site has
// no irreversible actions yet, so it keeps the runtime's own confirmation dialog.

/**
 * Boots the browser runtime in the page's assistant section.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a model connected.
   */
  static GREETING = "This is the Creekline Metro lost and found desk. Tell me what you lost, when, and where.";

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    // The runtime loads the manifest and network from this folder.
    const siteBase = new URL("./", import.meta.url).href;
    // The developer trace is only for ?dev=1. Forget a choice saved in this browser earlier.
    if (new URLSearchParams(location.search).get("dev") === "1") {
      document.querySelector("#agent-app")?.setAttribute("data-show-dev", "");
    } else {
      try { localStorage.removeItem("nsweb-dev"); } catch {}
    }
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      // The runtime opens its settings panel when no key is saved. Keep the page calm: the
      // panel starts closed, and the status line says where to open it.
      document.querySelector("#agent-app details.ns-settings")?.removeAttribute("open");
      // Wrap the consent card so screen readers announce it and focus moves to it.
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      // Same test as the runtime's "API key required" badge (runtime/ui.js). When the
      // site pays for the model (publisher_funded), no key is needed.
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      AssistantMount.setStatus(needsKey ? "status_needs_model" : "status_ready");
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      AssistantMount.setStatus("status_failed");
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Show a status message, in the page's language. The data-i18n key lets the page's
   * language switch translate it again later.
   *
   * :param key: A key in the page's strings file, such as "status_ready".
   */
  static setStatus(key) {
    const status = document.querySelector("#assistant-status");
    status.dataset.i18n = key;
    status.textContent = AssistantMount.STATUS[key];
    document.dispatchEvent(new CustomEvent("page-strings-changed"));
  }

  /**
   * English status texts; the page's strings file has them in other languages too.
   */
  static STATUS = {
    status_ready: "Assistant connected.",
    status_needs_model: "The assistant needs an AI model. Connect one in AI model settings below.",
    status_failed: "The assistant could not load. You can still use this page.",
  };

  /**
   * Replace the runtime's general first chat message with GREETING.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Show the runtime's consent card before a desk is contacted, focus it while it waits,
   * then put focus back in the chat.
   *
   * :param info: What the card shows: the desk's label, its host and the request.
   * :return: "allow", "always" or "decline", unchanged.
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers, and focus the
   * title (Enter cannot activate a title, so a stray Enter answers nothing).
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Put focus back in the chat input when the card left it on the page body.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests can import this file safely.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
