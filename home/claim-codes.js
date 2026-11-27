// Shows claim codes on the page, outside the chat, so the visitor can find them easily.

export class ClaimCodes {
  /**
   * Add a claim code card to the page.
   *
   * :param claim: {claim_code, deskName, item_id, expires_at, bring}
   */
  static show(claim) {
    if (typeof document === "undefined") return;
    const box = document.querySelector("#claim-codes");
    if (!box) return;
    box.hidden = false;
    const card = document.createElement("div");
    card.className = "claim-card";
    const title = document.createElement("p");
    title.className = "claim-desk";
    title.textContent = `${claim.deskName} · ${document.documentElement.lang === "ar" ? "الغرض" : "item"} ${claim.item_id}`;
    const code = document.createElement("p");
    code.className = "claim-code";
    code.textContent = claim.claim_code;
    code.dir = "ltr";
    const note = document.createElement("p");
    const expires = new Date(claim.expires_at);
    const ar = document.documentElement.lang === "ar";
    note.textContent = ar
      ? `اعرض هذا الرمز في المكتب مع هوية تحمل الاسم نفسه. يعمل مرة واحدة، حتى ${expires.toLocaleString("ar")}.`
      : `Show this code at the desk with a photo ID with the same name. It works once, until ${expires.toLocaleString()}.`;
    card.append(title, code, note);
    box.append(card);
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}
