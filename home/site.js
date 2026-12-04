// Mounts the assistant inside the page. Loaded with:
//   <script type="module" src="site.js"></script>
// Based on the agentify-website skill's templates/site.js.
//
// It also owns the claim dialog: before create_claim runs, the visitor sees which ONE
// desk gets their details and types their name and phone here. Those go into the
// ContactVault, never into the chat, so no AI model sees them.
import { ContactVault } from "./contact-vault.js";
import { Desks } from "./desks.js";

/** The claim dialog's words, in the page's current language (set by home-page.js). */
function words(desk, destination) {
  if (document.documentElement.lang === "ar") {
    return {
      title: `مشاركة بياناتك مع ${desk.name} فقط؟`,
      intro: `أكّد ${desk.name} أنك أجبت عن أسئلة الملكية. للحصول على رمز مطالبة يُستخدم مرة واحدة، يحتاج إلى اسمك ورقم هاتفك، حتى يتواصل معك موظفوه ويتحققوا من هويتك في المكتب.`,
      sentTo: "تُرسل فقط إلى", item: "الغرض", notSentTo: "لا تُرسل إلى", notSentToValue: "المساعد الذكي، أو المكاتب الأخرى، أو أي جهة أخرى",
      name: "اسمك (كما في هويتك)", phone: "رقم هاتفك", share: `شارك مع ${desk.name} وأعطني الرمز`, cancel: "لا تشارك",
      sentToValue: `${desk.name} (${destination})`,
    };
  }
  return {
    title: `Share your contact with ${desk.name} only?`,
    intro: `${desk.name} confirmed you answered its ownership questions. To get a one-time claim code, it needs your name and phone, so its staff can reach you and check your ID at the desk.`,
    sentTo: "Sent only to", item: "Item", notSentTo: "Not sent to", notSentToValue: "the AI assistant, other desks, or anyone else",
    name: "Your name (as on your photo ID)", phone: "Your phone number", share: `Share with ${desk.name} and get my code`, cancel: "Don't share",
    sentToValue: `${desk.name} (${destination})`,
  };
}

/**
 * Boots the browser runtime in the page's assistant section.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a model connected.
   */
  static GREETING = "Tell me what you lost, roughly when, and where you last had it, in English or Arabic. I'll ask each lost and found desk for you, after you agree on a card. Keep private details, like what's inside, to yourself for now: they prove the item is yours later.";

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    // The runtime loads the manifest and network from this folder.
    const siteBase = new URL("./", import.meta.url).href;
    // The developer trace is only for ?dev=1. Forget a choice saved in this browser earlier,
    // so a visitor never lands on the agent graph and execution log.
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
      // The runtime opens its settings panel when no key is saved. Keep the page calm: the panel
      // starts closed, and the status line says where to open it.
      document.querySelector("#agent-app details.ns-settings")?.removeAttribute("open");
      // This page's own dialog for create_claim; the runtime's dialog for anything else.
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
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
   * Ask the visitor to approve actions before they run. create_claim gets the claim
   * dialog; anything else, such as a partner's action, gets the runtime's own dialog.
   *
   * :param items: The actions waiting, each with action, origin, effect and arguments.
   * :return: True when the visitor approves.
   * :raises Error: When a chat form bundles create_claim with other actions.
   */
  static async review(items) {
    const pageOrigin = new URL(document.URL).origin;
    const isClaim = (item) => item.origin === pageOrigin && item.action === "create_claim";
    if (items.length > 1 && items.some(isClaim)) {
      throw new Error("Nothing ran. A claim needs its own approval, so ask for it on its own.");
    }
    let approved;
    if (items.length === 1 && isClaim(items[0])) {
      const desk = Desks.byId(items[0].arguments.desk_id);
      if (!desk) {
        throw new Error("Unknown desk. Read website_get_desks and use one of its ids.");
      }
      approved = await new Promise((resolve) => AssistantMount.openClaimDialog(desk, items[0].arguments, resolve));
    } else {
      approved = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return approved;
  }

  /**
   * The claim dialog: who gets the details, which item, and the two private fields.
   *
   * :param desk: The desk from Desks.LIST.
   * :param args: The action's arguments (desk_id, item_id, verification_token).
   * :param resolve: Receives true when the visitor shares, false otherwise.
   */
  static openClaimDialog(desk, args, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review claim-dialog";
    dialog.setAttribute("aria-labelledby", "claim-dialog-title");
    const destination = new URL(desk.claimUrl).host;
    const w = words(desk, destination);
    // Built with DOM methods and textContent only: no HTML strings from the model.
    const h = (tag, text, cls) => {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    };
    const title = h("h2", w.title);
    title.id = "claim-dialog-title";
    title.tabIndex = -1;
    title.autofocus = true;
    const intro = h("p", w.intro);
    const list = document.createElement("dl");
    for (const [label, value] of [[w.sentTo, w.sentToValue], [w.item, args.item_id], [w.notSentTo, w.notSentToValue]]) {
      list.append(h("dt", label), h("dd", value));
    }
    const form = document.createElement("form");
    form.method = "dialog";
    const field = (id, label, type, autocomplete) => {
      const wrap = h("p");
      const lab = h("label", label);
      lab.htmlFor = id;
      const input = document.createElement("input");
      Object.assign(input, { id, type, required: true, autocomplete, maxLength: 80 });
      wrap.append(lab, input);
      return { wrap, input };
    };
    const name = field("claim-name", w.name, "text", "name");
    const phone = field("claim-phone", w.phone, "tel", "tel");
    phone.input.pattern = "[+0-9 ()-]{7,20}";
    const share = h("button", w.share);
    share.type = "submit";
    share.value = "share";
    const cancel = h("button", w.cancel, "assistant-decline");
    cancel.type = "button";
    cancel.addEventListener("click", () => dialog.close("cancel"));
    form.append(name.wrap, phone.wrap, share, cancel);
    form.addEventListener("submit", (event) => {
      if (!form.checkValidity()) {
        event.preventDefault();
        form.reportValidity();
        return;
      }
      ContactVault.hold({ name: name.input.value.trim(), phone: phone.input.value.trim(), deskId: desk.id, itemId: args.item_id });
    });
    dialog.append(title, intro, list, form);
    dialog.addEventListener("close", () => {
      const shared = dialog.returnValue === "share";
      dialog.remove();
      resolve(shared);
    });
    document.body.append(dialog);
    dialog.showModal();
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
