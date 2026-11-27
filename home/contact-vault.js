// The private vault: the visitor's name and phone, typed into the claim dialog.
//
// They live only in this page's memory, for one claim. They are never put in a chat
// message, a prompt, an agent's request or a tool argument, so no AI model and no other
// desk ever sees them. The page sends them to exactly one desk's claim address, after the
// visitor approves that in the dialog (site.js), and then forgets them.

export class ContactVault {
  static pending = null;

  /**
   * Keep the contact for the claim that was just approved.
   *
   * :param contact: {name, phone, deskId, itemId}
   */
  static hold(contact) {
    ContactVault.pending = { ...contact };
  }

  /**
   * Take the contact for this desk and item, once. Anything else gets null.
   *
   * :param deskId: The desk the claim goes to.
   * :param itemId: The item being claimed.
   * :return: {name, phone} or null.
   */
  static take(deskId, itemId) {
    const contact = ContactVault.pending;
    ContactVault.pending = null;
    if (!contact || contact.deskId !== deskId || contact.itemId !== itemId) {
      return null;
    }
    return { name: contact.name, phone: contact.phone };
  }
}
