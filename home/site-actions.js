// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// M1 has one read-only action. Reads run without a dialog, because they change nothing.
import { Desks } from "./desks.js";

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
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
