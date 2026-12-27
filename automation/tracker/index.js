'use strict';
/**
 * The tracker contract (D4). Skills and scripts call this, never Argus or Jira tools directly.
 *
 *   const tracker = require('./automation/tracker').createTracker();
 *   await tracker.whoami();                         // fails unless the Argus key is accepted
 *   const s = await tracker.snapshot('BS-31');      // story-snapshot.json content
 *   const h = await tracker.history('B10-63515');   // what Jira said, from local files and Argus; never Jira
 *
 * Current data: Argus (automation/argus/). History: automation/tracker/history.js.
 * Writes (bugs, comments, HLS checklists, evidence) join this contract in D4 phase 4, each verified by a fresh read.
 */
const { createArgus } = require('../argus');
const { createHistory } = require('./history');
const { buildSnapshot } = require('./snapshot');

/**
 * @param {object} [opts]  passed to createArgus and createHistory (apiKey, archiveDir, offline, includePeople…)
 * @param {object} [opts.argus]    an adapter to use instead of creating one (tests)
 * @param {object} [opts.history]  a history reader to use instead of creating one (tests)
 */
function createTracker(opts = {}) {
  const argus = opts.argus || createArgus(opts);
  const history = opts.history || createHistory({ ...opts, argus });
  return {
    platform: 'argus',
    whoami: () => argus.requireAuth(),
    getItem: (key) => argus.getIssue(key),
    state: (item) => argus.stateOf(item),
    prdContext: (prdId) => argus.prdContext(prdId),
    listComments: (issueId) => argus.listComments(issueId),
    listAttachments: (issueId) => argus.listAttachments(issueId),
    links: (item) => argus.linksOf(item),
    children: (item) => argus.childrenOf(item),
    search: (q, o) => argus.search(q, o),
    /** Live lookup through Argus's own Jira connection; for history prefer `history()`, which is local-first. */
    whereIs: (jiraKey, o) => argus.whereIs(jiraKey, o),
    history: (jiraKey) => history.resolve(jiraKey),
    snapshot: (key) => buildSnapshot(key, { argus, history }),
  };
}

module.exports = { createTracker };
