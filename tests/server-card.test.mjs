// Each desk's MCP server card passes the NANDA Index's card checks
// (https://api.nandaindex.org/docs: application/mcp-server-card+json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const id of ["sandline-taxi", "creekline-metro", "oasis-mall"]) {
  test(`${id}: its server card meets the NANDA Index's rules`, () => {
    const card = JSON.parse(readFileSync(new URL(`../orgs/${id}/public/.well-known/mcp-server-card.json`, import.meta.url), "utf8"));
    const config = JSON.parse(readFileSync(new URL(`../orgs/${id}/desk.config.json`, import.meta.url), "utf8"));
    assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
    assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    for (const field of ["name", "description", "version"]) assert.ok(typeof card[field] === "string" && card[field].length > 0, field);
    assert.ok(Array.isArray(card.remotes) && card.remotes.length > 0);
    for (const remote of card.remotes) {
      assert.ok(["streamable-http", "sse"].includes(remote.type));
      const url = new URL(remote.url);
      assert.ok(/^https?:$/.test(url.protocol) && !url.username && !url.password);
    }
    assert.equal(card.remotes[0].url, `${config.publicUrl}/api/mcp`);
  });
}

for (const id of ["sandline-taxi", "creekline-metro", "oasis-mall"]) {
  test(`${id}: its A2A agent card meets the NANDA Index's rules`, () => {
    const card = JSON.parse(readFileSync(new URL(`../orgs/${id}/public/.well-known/agent-card.json`, import.meta.url), "utf8"));
    for (const field of ["name", "description", "version"]) assert.ok(typeof card[field] === "string" && card[field].length > 0, field);
    assert.ok(card.supportedInterfaces.length > 0);
    for (const i of card.supportedInterfaces) {
      assert.ok(i.protocolBinding && i.protocolVersion);
      assert.ok(/^https?:$/.test(new URL(i.url).protocol));
    }
    assert.equal(typeof card.capabilities, "object");
    for (const modes of [card.defaultInputModes, card.defaultOutputModes]) assert.ok(modes.length > 0 && modes.every((m) => typeof m === "string" && m));
    for (const skill of card.skills) {
      assert.ok(skill.id && skill.name && skill.description && Array.isArray(skill.tags));
    }
  });
}
