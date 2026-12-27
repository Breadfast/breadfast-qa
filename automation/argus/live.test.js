'use strict';
/**
 * D4 phase 2: live, READ-ONLY checks of the Argus adapter against real data verified on 27 Dec 2026.
 * Skipped unless ARGUS_LIVE=1 (needs the personal key: env ARGUS_API_KEY or argusApiKey in credentials.local.js).
 *   ARGUS_LIVE=1 node --test automation/argus/live.test.js
 * Nothing here writes to Argus, and nothing prints people's names or the key.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const LIVE = process.env.ARGUS_LIVE === '1';
const opts = { skip: LIVE ? false : 'set ARGUS_LIVE=1 to run live read-only checks' };
const argus = LIVE ? require('./index').createArgus() : null;

test('the key is accepted (authenticated: true, not just HTTP 200)', opts, async () => {
  const w = await argus.requireAuth();
  assert.equal(w.authenticated, true);
});

test('an imported story: BS-31 resolves to id 2059 and its Jira block names B10-63515', opts, async () => {
  const { ref, item } = await argus.getIssue('BS-31');
  assert.equal(ref.id, 2059);
  assert.equal(ref.url, 'https://argus.breadfast.app/breadfast/issue/BS-31');
  assert.equal((await argus.jiraBlock(item.id)).key, 'B10-63515');
  const state = await argus.stateOf(item);
  assert.equal(typeof state.name, 'string');
});

test('children: BS-58 holds the sub-task imported on 27 Dec (BS-1434), archived children flagged', opts, async () => {
  const { item } = await argus.getIssue('BS-58');
  const kids = argus.childrenOf(item);
  assert.ok(kids.some((k) => k.key === 'BS-1434'));
  assert.ok(kids.every((k) => typeof k.archived === 'boolean'));
});

test('comments and attachments are readable', opts, async () => {
  assert.ok(Array.isArray(await argus.listComments(2086)));
  const att = await argus.listAttachments(17058);
  assert.ok(att.length >= 1 && att.every((a) => a.filename && typeof a.sizeBytes === 'number'));
});

test('a PRD: PRD 233 lists its stories; its spec is an Argus doc, a link or nothing', opts, async () => {
  const p = await argus.prdContext(233);
  assert.ok(p.stories.some((s) => s.key === 'BS-120'));
  assert.ok(p.doc === null || ['argus', 'external'].includes(p.doc.kind));
});

test('Jira lookups: an issue in another squad, a PRD, a restricted record, and an unresolved key', opts, async () => {
  assert.equal((await argus.whereIs('B10-64445')).argusKey, 'MA-9');
  const prd = await argus.whereIs('B10-57635');
  assert.deepEqual([prd.status, prd.prdId], ['prd', 233]);
  // Permissions can change: on 27 Dec morning this key got 403 for CBF-21, by the afternoon it could read it.
  // Either way the key must resolve to CBF-21, with an id when readable and status "restricted" when not.
  const cbf = await argus.whereIs('B10-62233', { resolveId: true });
  assert.equal(cbf.argusKey, 'CBF-21');
  assert.ok(cbf.status === 'restricted' || (cbf.status === 'issue' && Number.isInteger(cbf.id)), JSON.stringify(cbf.status));
  const unresolved = await argus.whereIs('B10-61762');
  assert.ok(['no-record', 'not-imported', 'issue', 'prd'].includes(unresolved.status));
  if (unresolved.status === 'no-record') assert.match(unresolved.note, /not proof of absence/);
});

test('search and a missing issue', opts, async () => {
  const hits = await argus.search('pentest', { project: 'BS', limit: 5 });
  assert.ok(hits.length >= 1 && hits.every((h) => /^BS-\d+$/.test(h.ref.key)));
  await assert.rejects(argus.getIssue('BS-999999'), (e) => e.code === 'NOT_FOUND');
});
