'use strict';
/**
 * D4 phase 2: the Argus client and read operations, against a scripted fake API (no network).
 * Each route answers in turn with the responses listed for it; a request no route expects fails the test.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createArgus, ArgusError } = require('./index');

const KEY = 'test-secret-key-0123456789';

/** routes: { "GET /path?query": [ {status, body} | Error, ... ] } — answered in order, the last one repeats. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const id = `${init.method} ${u.pathname}${u.search}`;
    calls.push({ id, headers: init.headers });
    const list = routes[id];
    if (!list) throw new Error(`fake API: unexpected request ${id}`);
    const r = list.length > 1 ? list.shift() : list[0];
    if (r instanceof Error) throw r;
    const text = r.body === undefined ? '' : JSON.stringify(r.body);
    return { status: r.status, text: async () => text };
  };
  const argus = createArgus({ apiBase: 'https://argus.test', webBase: 'https://web.test', apiKey: KEY, fetch, sleep: async () => {}, retries: 3 });
  return { argus, calls };
}

const ISSUE = { id: 2059, identifier: 'BS-31', title: 'Maps migration', columnId: 50, parentId: null,
  links: [{ id: 1, kind: 'relates', direction: 'out', issue: { id: 7, identifier: 'BS-30', title: 'x' } }],
  subtasks: [{ id: 9, sequenceNumber: 32, identifier: 'BS-32', title: 'sub', columnId: 38, typeId: 12, archived: true }],
  checklists: [], prd: { id: 210, title: 'P' } };

// ── client ──────────────────────────────────────────────────────────────────────────────────────────

test('client sends the key in x-api-key, asks for JSON, and returns the parsed body', async () => {
  const { argus, calls } = fakeApi({ 'GET /projects/BS/issues/31': [{ status: 200, body: ISSUE }] });
  const { item } = await argus.getIssue('BS-31');
  assert.equal(item.id, 2059);
  assert.equal(calls[0].headers['x-api-key'], KEY);
  assert.equal(calls[0].headers.accept, 'application/json');
});

test('client retries transient 5xx and network errors, then succeeds', async () => {
  const { argus, calls } = fakeApi({ 'GET /projects/BS/issues/31': [{ status: 500, body: { error: 'x' } }, new Error('ECONNRESET'), { status: 200, body: ISSUE }] });
  const { ref } = await argus.getIssue('BS-31');
  assert.equal(ref.key, 'BS-31');
  assert.equal(calls.length, 3);
});

test('client gives up after its retries with UPSTREAM, and never puts the key in an error', async () => {
  const { argus, calls } = fakeApi({ 'GET /projects/BS/issues/31': [{ status: 503, body: {} }] });
  await assert.rejects(argus.getIssue('BS-31'), (e) => e instanceof ArgusError && e.code === 'UPSTREAM' && e.http === 503 && !e.message.includes(KEY));
  assert.equal(calls.length, 3);
});

test('client maps 4xx to stable codes and does not retry them', async () => {
  for (const [status, code] of [[401, 'AUTH'], [403, 'FORBIDDEN'], [404, 'NOT_FOUND'], [409, 'CONFLICT'], [413, 'TOO_LARGE'], [400, 'INVALID']]) {
    const { argus, calls } = fakeApi({ 'GET /projects/BS/issues/31': [{ status, body: { error: 'nope' } }] });
    await assert.rejects(argus.getIssue('BS-31'), (e) => e.code === code && e.http === status && !e.message.includes(KEY), `${status}`);
    assert.equal(calls.length, 1, `${status} must not be retried`);
  }
});

test('whoami reads the authenticated flag: /me answers 200 even for a bad key', async () => {
  const good = fakeApi({ 'GET /me': [{ status: 200, body: { authenticated: true, user: { id: 'u1' } } }] });
  assert.deepEqual(await good.argus.whoami(), { authenticated: true, userId: 'u1' });
  const bad = fakeApi({ 'GET /me': [{ status: 200, body: { authenticated: false } }] });
  assert.deepEqual(await bad.argus.whoami(), { authenticated: false, userId: null });
  await assert.rejects(bad.argus.requireAuth(), (e) => e.code === 'AUTH' && /authenticated:false/.test(e.message));
});

test('a malformed key is refused before any request', async () => {
  const { argus, calls } = fakeApi({});
  for (const bad of ['bs-31', 'BS31', '', 'B10-']) await assert.rejects(argus.getIssue(bad), (e) => e.code === 'INVALID');
  await assert.rejects(argus.whereIs('nope'), (e) => e.code === 'INVALID');
  assert.equal(calls.length, 0);
});

// ── issues ──────────────────────────────────────────────────────────────────────────────────────────

test('getIssue builds the ref and URL, and accepts team.KEY-n and numeric ids', async () => {
  const { argus } = fakeApi({ 'GET /projects/breadfast.BS/issues/31': [{ status: 200, body: ISSUE }], 'GET /issues/2059': [{ status: 200, body: ISSUE }] });
  const a = await argus.getIssue('breadfast.BS-31');
  assert.deepEqual(a.ref, { platform: 'argus', kind: 'issue', key: 'BS-31', id: 2059, project: 'BS', url: 'https://web.test/breadfast/issue/BS-31' });
  assert.equal((await argus.getIssue(2059)).ref.key, 'BS-31');
});

test('links and children come from the issue; archived children are kept and flagged', async () => {
  const { argus } = fakeApi({});
  assert.deepEqual(argus.linksOf(ISSUE), [{ kind: 'relates', direction: 'out', target: { key: 'BS-30', id: 7, title: 'x' } }]);
  assert.deepEqual(argus.childrenOf(ISSUE), [{ key: 'BS-32', id: 9, title: 'sub', typeId: 12, columnId: 38, archived: true }]);
});

test('stateOf names the board column from the project', async () => {
  const { argus } = fakeApi({ 'GET /projects/BS': [{ status: 200, body: { columns: [{ id: 50, name: 'Production', stateType: 'completed' }] } }] });
  assert.deepEqual(await argus.stateOf(ISSUE), { id: 50, name: 'Production', stateType: 'completed' });
});

test('jiraBlock returns the snapshot for an imported issue and null for a native one', async () => {
  const { argus } = fakeApi({ 'GET /issues/2059/jira': [{ status: 200, body: { panel: { key: 'B10-63515', changelog: [] } } }], 'GET /issues/3598/jira': [{ status: 200, body: { panel: null } }] });
  assert.equal((await argus.jiraBlock(2059)).key, 'B10-63515');
  assert.equal(await argus.jiraBlock(3598), null);
});

test('listComments follows the feed cursor to the end and keeps only comments', async () => {
  const { argus, calls } = fakeApi({
    'GET /issues/5/feed?limit=100': [{ status: 200, body: { items: [{ id: 1, kind: 'activity', createdAt: '2026-01-01' }, { id: 2, kind: 'comment', body: 'first', actorName: 'A', createdAt: '2026-01-02', jiraUrl: 'https://j/1' }], nextCursor: 'c2' } }],
    'GET /issues/5/feed?limit=100&cursor=c2': [{ status: 200, body: { items: [{ id: 3, kind: 'comment', body: 'second', actorName: 'B', createdAt: '2026-01-03' }], nextCursor: null } }],
  });
  const c = await argus.listComments(5);
  assert.deepEqual(c.map((x) => [x.id, x.body, x.importedFromJira]), [[2, 'first', true], [3, 'second', false]]);
  assert.equal(calls.length, 2);
});

// ── PRDs and docs ───────────────────────────────────────────────────────────────────────────────────

const prdRoutes = (prd) => ({
  'GET /prds/233': [{ status: 200, body: prd }],
  'GET /prds/233/issues': [{ status: 200, body: [{ identifier: 'BS-120', id: 1, title: 't', typeName: 'Story', columnName: 'Done' }] }],
  'GET /prds/233/comments': [{ status: 200, body: [] }],
  'GET /prds/233/attachments': [{ status: 200, body: [] }],
});

test('prdContext reads an Argus doc as markdown', async () => {
  const { argus } = fakeApi({ ...prdRoutes({ id: 233, title: 'TRD', document: { id: 4, projectRef: 'breadfast.BS' }, url: null }),
    'GET /projects/breadfast.BS/documents/4': [{ status: 200, body: { id: 4, title: 'Spec', content: '# US-01\nAC 1', version: 3, updatedAt: 'u' } }] });
  const p = await argus.prdContext(233);
  assert.deepEqual(p.doc, { kind: 'argus', id: 4, title: 'Spec', markdown: '# US-01\nAC 1', version: 3, updatedAt: 'u' });
  assert.deepEqual(p.stories, [{ key: 'BS-120', id: 1, title: 't', type: 'Story', state: 'Done' }]);
});

test('prdContext returns an external link (Google Doc) as a link, and null when the PRD has no spec', async () => {
  const ext = fakeApi(prdRoutes({ id: 233, title: 'TRD', document: null, url: 'https://docs.google.com/document/d/abc' }));
  assert.deepEqual((await ext.argus.prdContext(233)).doc, { kind: 'external', url: 'https://docs.google.com/document/d/abc' });
  const none = fakeApi(prdRoutes({ id: 233, title: 'TRD', document: null, url: null }));
  assert.equal((await none.argus.prdContext(233)).doc, null);
});

// ── Jira lookup ─────────────────────────────────────────────────────────────────────────────────────

const lookup = (key, answer) => ({ [`GET /projects/BS/jira/search?q=${key}`]: answer });

test('whereIs reports issues (with the project), PRDs and keys Argus did not import', async () => {
  const { argus } = fakeApi({
    ...lookup('B10-64445', [{ status: 200, body: [{ key: 'B10-64445', summary: 's', status: 'Backlog', type: 'Story', issue: { ref: 'breadfast.MA', sequenceNumber: 9 }, prd: null }] }]),
    ...lookup('B10-57635', [{ status: 200, body: [{ key: 'B10-57635', summary: 's', status: 'x', type: 'PRD', issue: null, prd: { ref: 'breadfast.BS', id: 233 } }] }]),
    ...lookup('B10-64443', [{ status: 200, body: [{ key: 'B10-64443', summary: 's', status: 'x', type: 'PRD', issue: null, prd: null }] }]),
  });
  assert.deepEqual(await argus.whereIs('B10-64445'), { status: 'issue', jiraKey: 'B10-64445', argusKey: 'MA-9', projectRef: 'breadfast.MA', jira: { summary: 's', status: 'Backlog', type: 'Story' } });
  assert.equal((await argus.whereIs('B10-57635')).prdId, 233);
  assert.equal((await argus.whereIs('B10-64443')).status, 'not-imported');
});

test('whereIs retries an empty answer and then says no-record, never "absent"', async () => {
  const { argus, calls } = fakeApi(lookup('B10-61762', [{ status: 200, body: [] }]));
  const r = await argus.whereIs('B10-61762');
  assert.equal(r.status, 'no-record');
  assert.equal(r.attempts, 3);
  assert.match(r.note, /not proof of absence/);
  assert.equal(calls.length, 3);
});

test('whereIs recovers when a retry finds the key', async () => {
  const { argus } = fakeApi(lookup('B10-61803', [{ status: 200, body: [] }, { status: 200, body: [{ key: 'B10-61803', issue: { ref: 'breadfast.BS', sequenceNumber: 686 }, prd: null }] }]));
  assert.equal((await argus.whereIs('B10-61803')).argusKey, 'BS-686');
});

test('whereIs with resolveId adds the id, or marks a 403 as restricted rather than missing', async () => {
  const ok = fakeApi({ ...lookup('B10-63515', [{ status: 200, body: [{ key: 'B10-63515', issue: { ref: 'breadfast.BS', sequenceNumber: 31 }, prd: null }] }]),
    'GET /projects/breadfast.BS/issues/31': [{ status: 200, body: ISSUE }] });
  assert.equal((await ok.argus.whereIs('B10-63515', { resolveId: true })).id, 2059);
  const restricted = fakeApi({ ...lookup('B10-62233', [{ status: 200, body: [{ key: 'B10-62233', issue: { ref: 'breadfast.CBF', sequenceNumber: 21 }, prd: null }] }]),
    'GET /projects/breadfast.CBF/issues/21': [{ status: 403, body: { error: 'Forbidden' } }] });
  const r = await restricted.argus.whereIs('B10-62233', { resolveId: true });
  assert.equal(r.status, 'restricted');
  assert.equal(r.argusKey, 'CBF-21');
});
