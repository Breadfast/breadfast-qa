'use strict';
/**
 * D4 phase 4: Argus writes, read-back verification, the write allowlist (D11), the bug filer and the HLS poster.
 * Everything runs against a fake fetch or an in-memory Argus: no network, no real project is touched.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createClient } = require('./client');
const { createWrites } = require('./writes');
const verify = require('./verify');
const fileBug = require('./file_bug');
const { parseHls } = require('./post_hls');
const { createTracker } = require('../tracker');
const team = require('../config/team');

const KEY = 'test-key-never-printed';
const PROFILE = { id: 'cards', tracker: { platform: 'argus', projects: ['BS'], storyProjects: ['MA'], bug: { components: { web: ['Dash'], mobile: ['App'] }, livePrdId: 219 } } };

function fakeFetch(answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body, headers: init.headers });
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return { status: a.status, text: async () => (a.body === undefined ? '' : JSON.stringify(a.body)) };
  };
  fn.calls = calls;
  return fn;
}
const client = (fetch) => createClient({ apiBase: 'https://api.test', apiKey: KEY, fetch, sleep: async () => {}, retries: 3 });

// ── client.send ──────────────────────────────────────────────────────────────────────────────────

test('a POST that gets a 5xx is not retried (a retry could duplicate it) and says to read first', async () => {
  const f = fakeFetch([{ status: 502 }, { status: 201, body: { id: 1 } }]);
  await assert.rejects(client(f).send('POST', '/projects/BS/issues', { title: 't' }), (e) => e.code === 'UPSTREAM' && /not retried/.test(e.message) && !e.message.includes(KEY));
  assert.equal(f.calls.length, 1);
});

test('PATCH and PUT are retried on 5xx and 429; 204 gives null; JSON body and content type are sent', async () => {
  const f = fakeFetch([{ status: 500 }, { status: 429 }, { status: 200, body: { ok: 1 } }]);
  assert.deepEqual(await client(f).send('PATCH', '/issues/5', { title: 'x' }), { ok: 1 });
  assert.equal(f.calls.length, 3);
  assert.equal(f.calls[0].headers['content-type'], 'application/json');
  assert.equal(f.calls[0].headers['x-api-key'], KEY);
  assert.equal(f.calls[0].body, '{"title":"x"}');
  assert.equal(await client(fakeFetch([{ status: 204 }])).send('DELETE', '/checklists/items/3'), null);
});

test('4xx answers are final and carry a stable code', async () => {
  for (const [status, code] of [[400, 'INVALID'], [403, 'FORBIDDEN'], [404, 'NOT_FOUND'], [409, 'CONFLICT'], [413, 'TOO_LARGE']]) {
    const f = fakeFetch([{ status, body: { error: 'nope' } }]);
    await assert.rejects(client(f).send('PUT', '/issues/1/fields/2', { optionIds: [1] }), (e) => e.code === code && e.http === status);
    assert.equal(f.calls.length, 1);
  }
});

test('writes check their inputs before sending', async () => {
  const w = createWrites(client(fakeFetch([])));
  assert.throws(() => w.linkIssues(1, 2, 'parent_of'), /link kind must be one of/);
  assert.throws(() => w.updateIssue('BS-1', {}), /numeric Argus id/);
  assert.throws(() => w.createIssue('BS', {}), /title is required/);
  assert.throws(() => w.addComment(1, '  '), /empty body/);
});

// ── verify ───────────────────────────────────────────────────────────────────────────────────────

test('verification reads custom fields from `fields` (fieldValues is empty on reads) and tolerates trailing spaces', () => {
  const item = { title: 'T', description: '**Steps :**\n1-a\n2-b', priority: 'high', parentId: 7, labelIds: [96, 1], fieldValues: [],
    fields: [{ fieldId: 53, name: 'Bug type', optionIds: [48] }, { fieldId: 35, name: 'Tester Assignee', value: 'u1', optionIds: [] }] };
  const ok = verify.diffIssue(item, { title: 'T', description: '**Steps :**  \n1-a  \n2-b', priority: 'high', parentId: 7, labelIds: [96],
    fields: [{ fieldId: 53, optionIds: [48] }, { fieldId: 35, value: 'u1' }] });
  assert.deepEqual(ok.diff, []);
  assert.match(ok.warnings[0], /hard breaks/);
  const bad = verify.diffIssue(item, { title: 'T2', labelIds: [88], fields: [{ fieldId: 53, optionIds: [49] }, { fieldId: 51, optionIds: [36] }] });
  assert.deepEqual(bad.diff.map((d) => d.field), ['title', 'labelIds', 'field 53 (Bug type)', 'field 51']);
});

// ── an in-memory Argus for the contract, the filer and the HLS poster ─────────────────────────────

function memoryArgus({ breakReadBack = false } = {}) {
  let nextId = 1000;
  const sent = [];
  const project = (key) => ({
    project: { key },
    issueTypes: [{ id: 7, name: 'Story' }, { id: 10, name: 'Bug' }],
    customFields: [
      { id: 53, issueTypeId: 10, name: 'Bug type', isRequired: true, options: [{ id: 48, name: 'System Bug' }, { id: 49, name: 'Live Bug' }] },
      { id: 46, issueTypeId: 10, name: 'Bug Category', isRequired: true, options: [{ id: 10, name: 'Functional' }, { id: 11, name: 'UI/UX' }] },
      { id: 51, issueTypeId: 10, name: 'Severity', isRequired: true, options: [{ id: 36, name: 'Major' }, { id: 37, name: 'Minor' }] },
      { id: 45, issueTypeId: 10, name: 'Testing Phase', isRequired: true, options: [{ id: 7, name: 'System testing' }, { id: 8, name: 'Regression testing' }] },
      { id: 44, issueTypeId: 10, name: 'Platform', isRequired: true, options: [{ id: 1, name: 'IOS' }, { id: 2, name: 'Android' }, { id: 4, name: 'FE' }] },
      { id: 35, issueTypeId: 10, name: 'Tester Assignee', isRequired: false, options: [] },
      { id: 41, issueTypeId: 11, name: 'Tester Assignee', isRequired: false, options: [] },
      { id: 99, issueTypeId: 7, name: 'Severity', isRequired: true, options: [{ id: 1, name: 'Major' }] },
    ],
    labels: [{ id: 96, name: 'App' }, { id: 88, name: 'Dash' }],
  });
  const items = new Map();
  const add = (it) => { items.set(it.id, { fields: [], checklists: [], subtasks: [], labelIds: [], parentId: null, ...it }); return items.get(it.id); };
  add({ id: 31, identifier: 'BS-31', title: 'Story', typeId: 7 });
  add({ id: 9, identifier: 'MA-9', title: 'Coupon story', typeId: 7 });
  add({ id: 12, identifier: 'CMS-12', title: 'Other squad story', typeId: 7 });
  add({ id: 40, identifier: 'BS-40', title: 'A sub-item', typeId: 12, parentId: 31 });
  add({ id: 41, identifier: 'BS-41', title: 'A bug', typeId: 10 });
  const comments = new Map();
  const byKey = (k) => [...items.values()].find((i) => i.identifier === k);
  const err = (code, message) => Object.assign(new Error(message || code), { code });
  const get = (k) => { const it = typeof k === 'number' || /^\d+$/.test(String(k)) ? items.get(Number(k)) : byKey(k); if (!it) throw err('NOT_FOUND'); return it; };
  const refOf = (it) => ({ platform: 'argus', kind: 'issue', key: it.identifier, id: it.id, project: it.identifier.split('-')[0], url: `https://web/${it.identifier}` });
  const fieldName = (id) => (project('BS').customFields.find((f) => f.id === id) || {}).name;
  const writes = {
    async createIssue(projectKey, p) {
      sent.push(['createIssue', projectKey, p]);
      const seq = nextId++;
      const it = add({ id: seq, identifier: `${projectKey}-${seq}`, title: p.title, description: breakReadBack ? 'something else' : p.description, priority: p.priority,
        parentId: p.parentId ?? null, prd: p.prdId ? { id: p.prdId } : null, labelIds: p.labelIds || [], typeId: p.typeId,
        fields: (p.fieldValues || []).map((f) => ({ fieldId: f.fieldId, name: fieldName(f.fieldId), optionIds: f.optionIds || [], value: f.value ?? null })) });
      if (p.parentId) items.get(p.parentId).subtasks.push({ id: it.id, identifier: it.identifier, title: it.title });
      return { id: it.id, fieldValues: [] };
    },
    async updateIssue(id, patch) { sent.push(['updateIssue', id, patch]); Object.assign(items.get(id), patch); return items.get(id); },
    async setField(id, fieldId, v) { sent.push(['setField', id, fieldId, v]); const it = items.get(id); it.fields = it.fields.filter((f) => f.fieldId !== fieldId).concat([{ fieldId, name: fieldName(fieldId), optionIds: v.optionIds || [], value: v.value ?? null }]); },
    async addComment(id, body) { sent.push(['addComment', id]); const c = { id: nextId++, body: breakReadBack ? 'edited' : body }; comments.set(id, [...(comments.get(id) || []), c]); return c; },
    async createChecklist(id, title) { sent.push(['createChecklist', id, title]); const c = { id: nextId++, title, items: [] }; items.get(id).checklists.push(c); return c; },
    async addChecklistItem(cid, content) { sent.push(['addChecklistItem', cid]); for (const it of items.values()) for (const c of it.checklists) if (c.id === cid) c.items.push({ id: nextId++, content, position: c.items.length }); },
    async updateChecklistItem(iid, patch) { sent.push(['updateChecklistItem', iid]); for (const it of items.values()) for (const c of it.checklists) for (const x of c.items) if (x.id === iid) Object.assign(x, patch); },
    async deleteChecklistItem(iid) { sent.push(['deleteChecklistItem', iid]); for (const it of items.values()) for (const c of it.checklists) c.items = c.items.filter((x) => x.id !== iid); },
  };
  return {
    sent, items,
    async getIssue(k) { const it = get(k); return { ref: refOf(it), item: JSON.parse(JSON.stringify(it)) }; },
    async getProject(k) { return project(k); },
    async requireAuth() { return { authenticated: true, userId: 'me-1' }; },
    async listComments(id) { return comments.get(id) || []; },
    async listAttachments() { return [{ filename: 'actual-x.png' }, { filename: 'F-01-x.mp4' }]; },
    async search(q) { return [...items.values()].filter((i) => i.title === q).map((i) => ({ ref: refOf(i), title: i.title, archived: false })); },
    writes,
  };
}

// ── tracker contract writes ──────────────────────────────────────────────────────────────────────

test('comment: refused outside the allowlist before anything is sent; dry sends nothing; a real one is read back', async () => {
  const argus = memoryArgus();
  const t = createTracker({ argus, history: {}, team: PROFILE });
  await assert.rejects(t.addComment('CMS-12', 'hi'), (e) => e.code === 'NOT_ALLOWED' && /--allow-project CMS/.test(e.message));
  assert.equal(argus.sent.length, 0);
  const dry = await t.addComment('MA-9', 'question for the PO', { dry: true });
  assert.equal(dry.dry, true); assert.equal(argus.sent.length, 0);
  const r = await t.addComment('BS-31', 'question for the PO');
  assert.equal(r.ok, true); assert.equal(r.verified, true);
  const broken = await createTracker({ argus: memoryArgus({ breakReadBack: true }), history: {}, team: PROFILE }).addComment('BS-31', 'x');
  assert.equal(broken.ok, false);
  assert.equal(broken.diff[0].field, 'comment body');
});

test('HLS checklist: created and read back; the same again is unchanged; a different one needs --replace and is edited in place', async () => {
  const argus = memoryArgus();
  const t = createTracker({ argus, history: {}, team: PROFILE });
  const title = 'HLS || Card freeze';
  const r1 = await t.postChecklist('BS-31', { title, items: ['Verify a', 'Verify b', 'Verify c'] });
  assert.equal(r1.ok, true); assert.equal(r1.action, 'create');
  const before = argus.sent.length;
  const r2 = await t.postChecklist('BS-31', { title, items: ['Verify a', 'Verify b', 'Verify c'] });
  assert.equal(r2.unchanged, true); assert.equal(argus.sent.length, before);
  await assert.rejects(t.postChecklist('BS-31', { title, items: ['Verify a', 'Verify B2'] }), (e) => e.code === 'CONFLICT' && /--replace/.test(e.message));
  const dry = await t.postChecklist('BS-31', { title, items: ['Verify a', 'Verify B2'] }, { replace: true, dry: true });
  assert.deepEqual({ update: dry.would.update.length, add: dry.would.add.length, remove: dry.would.remove.length }, { update: 1, add: 0, remove: 1 });
  const r3 = await t.postChecklist('BS-31', { title, items: ['Verify a', 'Verify B2'] }, { replace: true });
  assert.equal(r3.ok, true);
  assert.deepEqual(argus.items.get(31).checklists[0].items.map((i) => i.content), ['Verify a', 'Verify B2']);
});

test('set-parent: same project only, never under a sub-item, read back', async () => {
  const argus = memoryArgus();
  const t = createTracker({ argus, history: {}, team: PROFILE });
  await assert.rejects(t.setParent('BS-41', 'MA-9'), /different projects/);
  await assert.rejects(t.setParent('BS-41', 'BS-40'), /itself a sub-item/);
  const r = await t.setParent('BS-41', 'BS-31');
  assert.equal(r.ok, true);
  assert.equal(argus.items.get(41).parentId, 31);
  assert.equal((await t.setParent('BS-41', 'BS-31')).unchanged, true);
});

// ── the bug filer ────────────────────────────────────────────────────────────────────────────────

const evidence = (() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-evidence-'));
  for (const n of ['actual-x.png', 'design-x.png', 'F-01-x.mp4', 'image1.png']) fs.writeFileSync(path.join(dir, n), 'x');
  return (...names) => names.map((n) => path.join(dir, n));
})();
const spec = (extra = {}) => ({ parent: 'BS-31', combo: 'android-en', title: 'Freeze toggle stays on after the card is unfrozen',
  builds: { android: { version: '2026.52.0', build: '12345' } }, stepList: ['open the app and login', 'navigate to "Card"', 'check the "Freeze" toggle'],
  actual: 'The toggle stays on after unfreezing', expected: 'The toggle should turn off once the card is unfrozen',
  severity: 'Major', category: 'Functional', platform: 'Android', attachments: evidence('actual-x.png', 'F-01-x.mp4'), ...extra });

test('validation keeps the old standard: AC numbers, prefixes, builds by surface, named and present evidence', () => {
  assert.deepEqual(fileBug.validate(spec()).errors, []);
  const errs = (s) => fileBug.validate(s).errors.join(' | ');
  assert.match(errs(spec({ title: 'AC-3 toggle is wrong on the card screen' })), /AC number/);
  assert.match(errs(spec({ title: '[System Testing][android-en] toggle wrong on the card' })), /must NOT include/);
  assert.match(errs(spec({ combo: 'web' })), /NO Environment block/);
  assert.match(errs(spec({ builds: undefined })), /mobile bugs need `builds`/);
  assert.match(errs(spec({ builds: { android: { version: '1', build: '2', device: 'S23' } } })), /version and build number ONLY/);
  assert.match(errs(spec({ attachments: [] })), /NO ATTACHMENTS/);
  assert.match(errs(spec({ attachments: evidence('image1.png') })), /generic attachment name/);
  assert.match(errs(spec({ description: 'x' })), /builds it/);
  assert.match(errs(spec({ platform: 'Huawei' })), /not an Argus option/);
  assert.match(errs(spec({ kind: 'live', area: ['Pay'] })), /live bug is standalone/);
  assert.ok(fileBug.validate(spec({ expected: 'The toggle turns off' })).warn.some((w) => /should/.test(w)));
});

test('the description is the squad\'s markdown report: Environment, Steps with 1- lines, Actual, Expected, hard breaks', () => {
  const d = fileBug.buildDescription(spec({ related: ['BS-69'] }));
  assert.equal(d, '**Environment :**  \nAndroid : Version: 2026.52.0  \nBuild Number: 12345\n\n'
    + '**Steps :**  \n1-open the app and login  \n2-navigate to "Card"  \n3-check the "Freeze" toggle\n\n'
    + '**Actual Result :**  \nThe toggle stays on after unfreezing\n\n**Expected Result :**  \nThe toggle should turn off once the card is unfrozen\n\n**Related :** BS-69');
  assert.doesNotMatch(fileBug.buildDescription(spec({ combo: 'web', builds: undefined })), /Environment/);
});

test('fields and options resolve by name on the Bug type of the target project; unknown values stop before a write', async () => {
  const argus = memoryArgus();
  const p = await argus.getProject('BS');
  const s = fileBug.resolveSchema(p, spec(), ['App']);
  assert.deepEqual(s.errors, []);
  assert.equal(s.typeId, 10);
  assert.deepEqual(s.fieldValues.find((f) => f.fieldId === 51), { fieldId: 51, optionIds: [36] }, 'Severity on the Bug type, not the Story type field 99');
  assert.equal(s.testerFieldId, 35, 'the Bug type\'s Tester Assignee, not the Support bug one');
  assert.match(fileBug.resolveSchema(p, spec({ severity: 'Blocker' }), ['App']).errors.join(), /"Severity" has no option "Blocker"/);
  assert.match(fileBug.resolveSchema(p, spec(), ['Nope']).errors.join(), /no Argus label "Nope"/);
});

test('filing a story bug: target is the story\'s project, payload complete, evidence attached, every value read back', async () => {
  const argus = memoryArgus();
  const attached = [];
  const deps = { argus, profile: PROFILE, team, attach: async (key, files) => { attached.push([key, files.length]); return 0; } };
  const dry = await fileBug.create(spec(), deps, { dry: true });
  assert.equal(dry.ok, true); assert.equal(argus.sent.length, 0);
  const p = dry.payload;
  assert.equal(p.title, '[System Testing][android-en] Freeze toggle stays on after the card is unfrozen');
  assert.equal(p.parentId, 31); assert.equal(p.typeId, 10); assert.equal(p.priority, 'high');
  assert.deepEqual(p.labelIds, [96]);
  assert.ok(p.fieldValues.some((f) => f.fieldId === 53 && f.optionIds[0] === 48), 'System Bug');
  assert.ok(p.fieldValues.some((f) => f.fieldId === 35 && f.value === 'me-1'), 'tester = the key owner');
  const r = await fileBug.create(spec(), deps);
  assert.equal(r.ok, true);
  assert.deepEqual(attached, [[r.key, 2]]);
  const again = await fileBug.create(spec(), deps);
  assert.equal(again.ok, false);
  assert.match(again.errors[0], /already exists/);
});

test('a coupons-story bug goes to MA; another squad\'s project is refused before anything is sent', async () => {
  const argus = memoryArgus();
  const deps = { argus, profile: PROFILE, team, attach: async () => 0 };
  const ma = await fileBug.create(spec({ parent: 'MA-9' }), deps, { dry: true });
  assert.equal(ma.ok, true);
  const cms = await fileBug.create(spec({ parent: 'CMS-12' }), deps);
  assert.equal(cms.ok, false);
  assert.match(cms.errors.join(), /outside this team's write allowlist/);
  assert.equal(argus.sent.length, 0);
  assert.equal((await fileBug.create(spec({ parent: 'BS-40' }), deps, { dry: true })).ok, false, 'never under a sub-item');
});

test('a live bug is standalone in the team project, in the live-bugs PRD, phase Regression testing', async () => {
  const argus = memoryArgus();
  const r = await fileBug.create(spec({ parent: undefined, kind: 'live', area: ['Pay'], combo: 'web', builds: undefined, platform: 'FE' }), { argus, profile: PROFILE, team, attach: async () => 0 }, { dry: true });
  assert.equal(r.ok, true);
  assert.equal(r.payload.title, '[Live][Pay][FE] Freeze toggle stays on after the card is unfrozen');
  assert.equal(r.payload.prdId, 219);
  assert.equal(r.payload.parentId, undefined);
  assert.ok(r.payload.fieldValues.some((f) => f.fieldId === 53 && f.optionIds[0] === 49), 'Live Bug');
  assert.ok(r.payload.fieldValues.some((f) => f.fieldId === 45 && f.optionIds[0] === 8), 'Regression testing');
});

test('a filed bug is not reported as done when the read-back differs or the evidence did not verify', async () => {
  const deps = { argus: memoryArgus({ breakReadBack: true }), profile: PROFILE, team, attach: async () => 0 };
  const r = await fileBug.create(spec(), deps);
  assert.equal(r.ok, false);
  assert.equal(r.diff[0].field, 'description');
  const r2 = await fileBug.create(spec({ title: 'Freeze toggle stays on after unfreezing, second case' }), { ...deps, argus: memoryArgus(), attach: async () => 1 });
  assert.equal(r2.ok, false);
});

// ── HLS file ─────────────────────────────────────────────────────────────────────────────────────

test('the HLS file holds the HLS and nothing else, at most 20 scenarios, numbered in order', () => {
  const ok = parseHls('HLS || Card freeze\n1- Verify a\n2- Verify b\n');
  assert.deepEqual(ok, { title: 'HLS || Card freeze', items: ['Verify a', 'Verify b'], errors: [] });
  assert.match(parseHls('HLS || X\n1- Verify a\nQuestion: who owns this?').errors.join(), /nothing else/);
  assert.match(parseHls('Scenarios\n1- Verify a').errors.join(), /first line must be the title/);
  assert.match(parseHls('HLS || X\n1- Verify a\n3- Verify c').errors.join(), /jumps to 3/);
  assert.match(parseHls('HLS || X\n1- Verify a\n2- verify A').errors.join(), /duplicate/);
  const many = 'HLS || X\n' + Array.from({ length: 21 }, (_, i) => `${i + 1}- Verify ${i}`).join('\n');
  assert.match(parseHls(many).errors.join(), /cap is 20/);
  assert.deepEqual(parseHls(many, { max: 25 }).errors, []);
});
