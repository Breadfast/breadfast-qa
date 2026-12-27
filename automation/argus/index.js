'use strict';
/**
 * The Argus adapter (D4). The only code in active workflows that talks to Argus; skills and scripts reach it
 * through the tracker contract (automation/tracker/, phase 3), not directly.
 *
 *   const argus = require('./automation/argus').createArgus();
 *   await argus.requireAuth();
 *   const { ref, item } = await argus.getIssue('BS-31');
 *
 * Reads (phase 2) and writes (phase 4). The writes only send; the tracker contract checks the write allowlist
 * (D11) before calling them and verifies each one with a fresh read (verify.js) before reporting success.
 */
const { createClient, ArgusError } = require('./client');
const { createReads } = require('./reads');
const { createWrites } = require('./writes');
const { parseIssueRef, isJiraKey } = require('./keys');

/** @param {Parameters<typeof createClient>[0] & Parameters<typeof createReads>[1]} [opts] */
function createArgus(opts = {}) {
  const client = createClient(opts);
  const reads = createReads(client, opts);
  return { client, whoami: client.whoami, requireAuth: client.requireAuth, ...reads, writes: createWrites(client) };
}

module.exports = { createArgus, ArgusError, parseIssueRef, isJiraKey };
