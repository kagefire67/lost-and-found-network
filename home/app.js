// The home page's own script: renders the desk list and today's date.
// It reads the same Desks data the agents read, so the page and the assistant agree.
// The page keeps working if the assistant fails to load.
import { Desks } from "./desks.js";

export class App {
  /**
   * Fill the desk list and the date on the page.
   */
  static render() {
    const list = document.querySelector("#desk-list");
    for (const desk of Desks.LIST) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = desk.pageUrl;
      link.textContent = desk.name;
      const kind = document.createElement("span");
      kind.className = "desk-kind";
      kind.textContent = desk.kind;
      const covers = document.createElement("p");
      covers.textContent = desk.covers;
      const source = document.createElement("p");
      source.className = "desk-source";
      source.dataset.i18n = `src_${desk.adapter}`;
      source.textContent = Desks.DATA_SOURCE[desk.adapter].en;
      item.append(link, " ", kind, covers, source);
      list.append(item);
    }
    document.querySelector("#today").textContent = Desks.today().label;
    // Let the language switch translate the labels added here.
    document.dispatchEvent(new CustomEvent("page-strings-changed"));
  }
}

if (typeof document !== "undefined") {
  App.render();
}
