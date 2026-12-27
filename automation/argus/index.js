'use strict';
/**
 * The Argus adapter (D4). The only code in active workflows that talks to Argus; skills and scripts reach it
 * through the tracker contract (automation/tracker/, phase 3), not directly.
 *
 *   const argus = require('./automation/argus').createArgus();
 *   await argus.requireAuth();
 *   const { ref, item } = await argus.getIssue('BS-31');
 *
 * Phase 2 ships reads only. Writes (bug filing, comments, HLS checklists, evidence) arrive in phase 4, each
 * verified by a fresh read before it reports success.
 */
const { createClient, ArgusError } = require('./client');
const { createReads } = require('./reads');
const { parseIssueRef, isJiraKey } = require('./keys');

/** @param {Parameters<typeof createClient>[0] & Parameters<typeof createReads>[1]} [opts] */
function createArgus(opts = {}) {
  const client = createClient(opts);
  const reads = createReads(client, opts);
  return { client, whoami: client.whoami, requireAuth: client.requireAuth, ...reads };
}

module.exports = { createArgus, ArgusError, parseIssueRef, isJiraKey };
