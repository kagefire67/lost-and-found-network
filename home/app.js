// The home page's own script: renders the desk list.
// It reads the same Desks data the agents read, so the page and the assistant agree.
// The page keeps working if the assistant fails to load.
import { Desks } from "./desks.js";

export class App {
  /** Which stand-in photograph each kind of desk shows: a taxi, a metro platform, a mall. */
  static PHOTO = { builtin: "taxi", csv: "metro", "mock-vendor": "mall" };

  /**
   * A small picture of where a desk's items live: its staff form, its spreadsheet, or the
   * vendor API call. Drawn with DOM text, labelled for screen readers.
   *
   * :param adapter: "builtin", "csv" or "mock-vendor".
   * :return: The element.
   */
  static sourcePicture(adapter) {
    const box = document.createElement("div");
    box.className = `src-ui src-ui--${adapter}`;
    box.setAttribute("role", "img");
    const key = { builtin: "src_ui_builtin", csv: "src_ui_csv", "mock-vendor": "src_ui_vendor" }[adapter];
    box.dataset.i18nAria = key;
    box.setAttribute("aria-label", { builtin: "A staff page form: category, colour, found on", csv: "A spreadsheet of found items", "mock-vendor": "A vendor API call returning items" }[adapter]);
    const add = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; box.append(s); };
    if (adapter === "builtin") {
      for (const [k, v] of [["Category", "keys"], ["Colour", "silver"], ["Found on", "28 Nov"]]) { add("src-ui__k", k); add("src-ui__v", v); }
    } else if (adapter === "csv") {
      for (const c of ["id", "category", "colour", "CM-2207", "wallet", "black", "CM-2210", "umbrella", "red"]) add("src-ui__cell", c);
    } else {
      add("src-ui__line", "GET /api/v1/items  200");
      add("src-ui__line", '{ "ref": "OM-50112",');
      add("src-ui__line", '  "item_type": "Wallet" }');
    }
    return box;
  }

  /**
   * Fill the desk list on the page.
   */
  static render() {
    const list = document.querySelector("#desk-list");
    const footer = document.querySelector("#footer-desks");
    const el = (tag, cls, text, key) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text) node.textContent = text;
      if (key) node.dataset.i18n = key;
      return node;
    };
    for (const desk of Desks.LIST) {
      // An open tile: the desk's name, what it is, what it covers, where its data comes from.
      // The whole tile is one link, so it lifts on hover like every linked card (motion.css).
      const item = el("li", "span-4");
      const card = el("a", "card desk-tile");
      card.href = desk.pageUrl;
      const head = el("div", "desk-tile__head");
      head.append(el("h3", "", desk.name, `desk_${desk.id}`), el("span", "desk-kind", desk.kind, `kind_${desk.id}`));
      const covers = el("p", "", desk.covers, `covers_${desk.id}`);
      const source = el("p", "desk-source", Desks.DATA_SOURCE[desk.adapter].en, `src_${desk.adapter}`);
      const more = el("span", "desk-tile__more", "Open the desk's page", "open_desk");
      // A misty photograph of the place, with the data-source picture as a card on top.
      const media = el("div", "desk-tile__media");
      const photo = el("img", "desk-tile__photo");
      photo.src = `assets/img/photo-${App.PHOTO[desk.adapter] || "mall"}.webp`;
      photo.alt = "";
      photo.loading = "lazy";
      photo.width = 800;
      photo.height = 533;
      // The preview shows the desk's own private records, so it says so: the network never
      // shows what an item looks like.
      const preview = el("div", "src-private");
      preview.append(el("p", "src-private__label", "🔒 Private: only this desk's staff see this", "src_private"), App.sourcePicture(desk.adapter));
      media.append(photo, preview);
      card.append(media, head, covers, source, more);
      item.append(card);
      list?.append(item);
      if (footer) {
        const li = el("li");
        const a = el("a", "", desk.name, `desk_${desk.id}`);
        a.href = desk.pageUrl;
        li.append(a);
        footer.append(li);
      }
    }
    // Let the language switch translate the labels added here.
    document.dispatchEvent(new CustomEvent("page-strings-changed"));
  }
}

if (typeof document !== "undefined") {
  App.render();
}
