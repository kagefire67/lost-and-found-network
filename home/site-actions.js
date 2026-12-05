// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// get_desks is a read: it runs without a dialog, because it changes nothing.
// create_claim is irreversible: the runtime waits for the visitor to approve it in the
// dialog site.js opens, where they also type their contact details privately.
import { ContactVault } from "./contact-vault.js";
import { Desks } from "./desks.js";
import { ClaimCodes } from "./claim-codes.js";

/**
 * Describes the home site's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getDesksAction());
    actions.register(SiteActions.createClaimAction());
  }

  /**
   * Describe the read action that lists the desks and gives today's date.
   *
   * :return: The action definition.
   */
  static getDesksAction() {
    return {
      name: "get_desks",
      // The model reads this description to decide when to call the tool.
      description: "Read today's date and the lost and found desks this site can search: each desk's name, what it covers and its page link. Call it at the start of every turn that searches, explains which desks exist, or needs today's date to work out a date range.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getDesks,
    };
  }

  /**
   * Return the desk list and today's date.
   *
   * :return: Plain JSON data.
   */
  static getDesks() {
    return Desks.state();
  }

  /**
   * How long a claim request may take before the page stops waiting, in milliseconds.
   */
  static CLAIM_TIMEOUT_MS = 15000;

  /**
   * Describe the irreversible action that turns a desk's "match" into a claim code.
   *
   * :return: The action definition.
   */
  static createClaimAction() {
    return {
      name: "create_claim",
      description: "Get a one-time claim code from a desk, after that desk's ownership check said match. Call it only when the visitor asks to claim, with the desk_id from website_get_desks and the item_id and verification_token exactly as the desk returned them. Do not ask for the visitor's name or phone: the browser asks for them in its own dialog, sends them only to this desk, and you never see them. Returns the claim code, or ok false with the desk's reason. If it returns outcome 'unknown', tell the visitor its message as written and do not call create_claim again for this item.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["desk_id", "item_id", "verification_token"],
        properties: {
          desk_id: {
            type: "string",
            enum: Desks.LIST.map((desk) => desk.id),
            description: "The desk's id from website_get_desks.",
          },
          item_id: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "The item_id the desk matched.",
          },
          verification_token: {
            type: "string",
            minLength: 10,
            maxLength: 100,
            description: "The verification_token from the desk's match result, copied exactly.",
          },
        },
      },
      execute: SiteActions.createClaim,
    };
  }

  /**
   * Send the claim to the one desk, with the contact the visitor typed in the dialog.
   *
   * :param args: The validated, visitor-approved arguments.
   * :return: The desk's answer without any personal details: {ok, claim_code, ...}, {ok: false, reason},
      or {ok: false, outcome: "unknown", message} when the request failed or timed out.
   */
  static async createClaim(args) {
    const desk = Desks.byId(args.desk_id);
    const contact = ContactVault.take(args.desk_id, args.item_id);
    if (!desk || !contact) {
      return { ok: false, reason: "No contact details were approved for this claim. Ask the visitor to try again." };
    }
    // The only place personal data leaves this page: one POST to the matched desk.
    // A request that fails or times out may still have reached the desk and made a code,
    // so the result is "unknown": the visitor checks with the desk instead of retrying.
    let result;
    try {
      const response = await fetch(desk.claimUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: args.item_id, verification_token: args.verification_token, name: contact.name, phone: contact.phone }),
        signal: AbortSignal.timeout(SiteActions.CLAIM_TIMEOUT_MS),
      });
      result = await response.json();
    } catch {
      return {
        ok: false,
        outcome: "unknown",
        desk: desk.name,
        item_id: args.item_id,
        message: `We could not hear back from ${desk.name}, so the claim may have gone through. Please don't try again: contact ${desk.name} about item ${args.item_id} to check whether a claim code was made.`,
      };
    }
    if (result.ok) {
      ClaimCodes.show({ ...result, deskName: desk.name });
      return { ok: true, claim_code: result.claim_code, desk: desk.name, item_id: result.item_id, expires_at: result.expires_at, bring: result.bring };
    }
    return { ok: false, reason: result.reason || "The desk refused the claim." };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
export { SiteActions };
