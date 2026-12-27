'use strict';
/**
 * D4 phase 3: the history reader, the story snapshot and the tracker CLI, against a fixture archive and a fake
 * Argus adapter. No network, no Jira, and the real archive is never read.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHistory } = require('./history');
const { createTracker } = require('./index');
const { snapshotHash } = require('./snapshot');

const adf = (...paras) => ({ type: 'doc', version: 1, content: paras.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const person = { accountId: 'a1', displayName: 'Some Person', emailAddress: 'p@example.com' };

/** A Jira record as the archive stores it. */
function record(key, extra = {}) {
  const names = { customfield_10042: 'Steps', customfield_10043: 'Actual Result', customfield_20000: 'Checklist Text', customfield_10020: 'Sprint' };
  return { key, archivedAt: '2026-12-27T12:00:00Z', issue: { key, names, fields: {
    summary: `summary ${key}`, issuetype: { name: 'Bug' }, status: { name: 'Done' }, created: '2026-11-01T10:00:00.000+0200', updated: '2026-11-02T10:00:00.000+0200',
    assignee: person, reporter: person, description: adf(`description of ${key}`), customfield_10042: '1-open the app', customfield_10043: adf('it crashes'),
    customfield_10020: [{ name: 'Sprint 9' }], attachment: [], issuelinks: [], subtasks: [], ...extra } },
  comments: [{ id: '11', created: '2026-11-01', author: person, body: adf(`comment on ${key}`) }], changelog: [{ id: 1 }, { id: 2 }], properties: {} };
}

function fixtureArchive() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jira-archive-'));
  const sweep = path.join(dir, 'sweep'); fs.mkdirSync(path.join(sweep, 'argus'), { recursive: true });
  const keys = {
    'B10-1': { result: 'matched-issue', argusKey: 'BS-1', argusId: 101, kind: 'issue' },
    'B10-2': { result: 'matched-issue', argusKey: 'BS-2', argusId: 102, kind: 'issue' },
    'B10-3': { result: 'matched-prd', argusKey: 'PRD 7', argusId: 7, kind: 'prd' },
    'B10-4': { result: 'not-in-argus', argusKey: null },
    'B10-5': { result: 'no-record-returned', argusKey: null },
    'B10-6': { result: 'matched-issue', argusKey: 'CBF-6', kind: 'issue' },
    'B10-7': { result: 'matched-issue', argusKey: 'SB-7', kind: 'issue' },
    'B10-8': { result: 'matched-issue', argusKey: 'BS-8', argusId: 108, kind: 'issue' },
    'B10-9': { result: 'matched-issue', argusKey: 'BS-9', argusId: 109, kind: 'issue' },
  };
  fs.writeFileSync(path.join(sweep, 'mapping.json'), JSON.stringify({ keys, relatedKeys: {}, unverifiedCandidates: { 'B10-4': { candidate: 'PRD 99', evidence: 'same title', status: 'UNVERIFIED' } } }));
  const missing = (...areas) => ({ complete: !areas.length, missing: areas.map((area) => ({ area, detail: '' })) });
  fs.writeFileSync(path.join(sweep, 'manifest.json'), JSON.stringify({ entries: [
    { sourceKey: 'B10-1', completeness: missing() }, { sourceKey: 'B10-2', completeness: missing('comments', 'checklist/AC', 'attachments') },
    { sourceKey: 'B10-3', completeness: missing('comments', 'status', 'links', 'checklist/AC') }, { sourceKey: 'B10-8', completeness: missing() }, { sourceKey: 'B10-9', completeness: missing() },
  ] }));
  fs.writeFileSync(path.join(sweep, 'inventory.json'), JSON.stringify({ keys: [{ key: 'B10-5', occurrences: 3, folders: ['B10-100'], files: ['B10-100/defects/defects.md'] }] }));
  fs.writeFileSync(path.join(sweep, 'validation-2026-12-27.json'), JSON.stringify({ issues: {
    restrictedNotMarkedInMapping: { correction: [{ sourceKey: 'B10-6', argusKey: 'CBF-6', status: 'permission-restricted' }, { sourceKey: 'B10-7', argusKey: 'SB-7', status: 'permission-restricted' }] },
    prdGapsOverClaimed: { correction: [{ sourceKey: 'B10-3', overClaimed: ['links'] }] } } }));
  fs.writeFileSync(path.join(sweep, 'recheck-2026-12-27.json'), JSON.stringify({ results: [{ jiraKey: 'B10-7', argusKey: 'SB-7', argusId: 107, result: 'complete', gaps: [], checkedAt: '2026-12-27T15:00:00Z' }] }));
  for (const k of ['B10-1', 'B10-3', 'B10-4', 'B10-6', 'B10-7', 'B10-8', 'B10-9']) fs.writeFileSync(path.join(dir, `${k}.json`), JSON.stringify(record(k)));
  const r2 = record('B10-2', { customfield_20000: adf('AC 1 shows the banner', 'AC 2 hides it after closing'), attachment: [{ id: '900', filename: 'actual-x.png', size: 4, mimeType: 'image/png' }] });
  r2.comments.push({ id: '12', created: '2026-11-03', author: person, body: adf('second comment') });
  fs.writeFileSync(path.join(dir, 'B10-2.json'), JSON.stringify(r2));
  fs.mkdirSync(path.join(dir, 'attachments', 'B10-2'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'attachments', 'B10-2', '900-actual-x.png'), 'png!');
  fs.writeFileSync(path.join(sweep, 'argus', 'B10-8.json'), JSON.stringify({ capturedAt: '2026-12-27T13:00:00Z', item: { id: 108, identifier: 'BS-8', title: 'T8', description: 'd8' },
    block: { key: 'B10-8', status: 'Done', type: 'Bug', created: 'c', updated: 'u', changelog: [{}, {}], fields: [{ name: 'Steps', value: '1-open the app' }], sprints: ['Sprint 9'], links: [], attachments: [] },
    comments: [{ id: 1, body: 'comment on B10-8', importedFromJira: true }] }));
  return dir;
}

/** A fake Argus adapter. failures: { "<key or id>": code } makes getIssue throw that ArgusError code. */
function fakeArgus({ failures = {}, items = {}, prd = null } = {}) {
  const calls = [];
  const blockFor = (jiraKey) => ({ key: jiraKey, status: 'Done', type: 'Bug', created: 'c', updated: 'u', assignee: 'Some Person', reporter: 'Some Person',
    changelog: [{}, {}], fields: [{ name: 'Steps', value: '1-open the app' }, { name: 'Actual Result', value: 'it crashes' }], sprints: ['Sprint 9'], links: [], attachments: [] });
  const byKey = { 'BS-1': { id: 101, identifier: 'BS-1', title: 'T1', description: 'description of B10-1', columnId: 1, typeId: 10, jira: 'B10-1' },
    'BS-2': { id: 102, identifier: 'BS-2', title: 'T2', description: 'description of B10-2', columnId: 1, typeId: 10, jira: 'B10-2', parent: { id: 5, identifier: 'MA-1' } },
    'SB-7': { id: 107, identifier: 'SB-7', title: 'T7', description: 'description of B10-7', columnId: 1, typeId: 10, jira: 'B10-7' },
    'BS-9': { id: 109, identifier: 'BS-9', title: 'T9', description: 'x', columnId: 1, typeId: 10, jira: 'B10-9' },
    'BS-50': { id: 150, identifier: 'BS-50', title: 'Native', description: 'native story', columnId: 1, typeId: 10, jira: null, prd: { id: 77 } }, ...items };
  const byId = Object.fromEntries(Object.values(byKey).map((i) => [i.id, i]));
  const err = (code) => Object.assign(new Error(code), { code });
  return {
    calls,
    async getIssue(k) { calls.push(['getIssue', k]); if (failures[k]) throw err(failures[k]); const item = byKey[k] || byId[k]; if (!item) throw err('NOT_FOUND');
      return { ref: { platform: 'argus', kind: 'issue', key: item.identifier, id: item.id, project: item.identifier.split('-')[0], url: `https://web/${item.identifier}` }, item }; },
    async jiraBlock(id) { calls.push(['jiraBlock', id]); const i = byId[id]; return i && i.jira ? blockFor(i.jira) : null; },
    async listComments(id) { calls.push(['listComments', id]); const i = byId[id]; return i && i.jira ? [{ id: 1, body: `comment on ${i.jira}`, author: 'Some Person', importedFromJira: true, createdAt: '2026-11-01' }] : [{ id: 9, body: 'new argus comment', author: 'Someone', importedFromJira: false, createdAt: '2026-12-28' }]; },
    async listAttachments() { return [{ id: 'p1', filename: 'a.png', contentType: 'image/png', sizeBytes: 3, createdAt: 'x', url: 'https://public/raw/p1' }]; },
    async stateOf() { return { id: 1, name: 'In Progress', stateType: 'started' }; },
    async getProject() { return { issueTypes: [{ id: 10, name: 'Story' }] }; },
    async prdContext(id) { return prd || { ref: { kind: 'prd', id }, prd: { title: 'P', status: 'in_progress' }, stories: [], comments: [], attachments: [], doc: null }; },
    linksOf: () => [], childrenOf: () => [],
  };
}

// ── history reader ──────────────────────────────────────────────────────────────────────────────────

test('a complete imported issue is served from the Argus Jira block, people dropped', async () => {
  const argus = fakeArgus();
  const h = await createHistory({ archiveDir: fixtureArchive(), argus }).resolve('B10-1');
  assert.equal(h.status, 'complete');
  assert.deepEqual(h.argus, { kind: 'issue', key: 'BS-1', id: 101, ref: null });
  assert.ok(h.sources.some((s) => s.kind === 'argus-jira-block' && s.asOf === 'live'));
  assert.equal(h.historical.customFields.Steps, '1-open the app');
  assert.equal(h.historical.people, undefined);
  assert.ok(!JSON.stringify(h).includes('Some Person'), 'a person leaked into the default result');
});

test('gaps in Argus are filled from the archive: comments, checklist, and the attachment on disk', async () => {
  const dir = fixtureArchive();
  const h = await createHistory({ archiveDir: dir, argus: fakeArgus() }).resolve('B10-2');
  assert.equal(h.status, 'complete-from-archive');
  assert.deepEqual(h.completeness.filledFromArchive.sort(), ['attachments', 'checklist/AC', 'comments']);
  assert.equal(h.historical.comments.length, 2);
  assert.deepEqual(h.historical.checklist, ['AC 1 shows the banner', 'AC 2 hides it after closing']);
  assert.equal(h.historical.attachments[0].localPath, path.join(dir, 'attachments', 'B10-2', '900-actual-x.png'));
});

test('a PRD comes from the archive, over-claimed areas are not reported as filled', async () => {
  const h = await createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus() }).resolve('B10-3');
  assert.equal(h.argus.kind, 'prd');
  assert.equal(h.status, 'complete-from-archive');
  assert.ok(!h.completeness.filledFromArchive.includes('links'), 'links were over-claimed and must not be "filled"');
  assert.ok(h.notes.some((n) => /PRDs keep no Jira block/.test(n)));
});

test('not in Argus: archive-only, and an unverified candidate is listed but never mapped', async () => {
  const h = await createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus() }).resolve('B10-4');
  assert.equal(h.status, 'archive-only');
  assert.equal(h.argus, null);
  assert.deepEqual(h.candidates, [{ argus: 'PRD 99', status: 'unverified', evidence: 'same title' }]);
});

test('unresolved keys stay unresolved, with the local references and no deletion claim', async () => {
  const h = await createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus() }).resolve('B10-5');
  assert.equal(h.status, 'unresolved');
  assert.deepEqual(h.references.files, ['B10-100/defects/defects.md']);
  assert.match(h.notes[0], /Not assumed deleted/);
});

test('restricted records: from the errata, or a 403 at read time; a later re-check that found it readable wins', async () => {
  const dir = fixtureArchive();
  const argus = fakeArgus({ failures: { 'BS-9': 'FORBIDDEN', 109: 'FORBIDDEN' } });
  const r6 = await createHistory({ archiveDir: dir, argus }).resolve('B10-6');
  assert.equal(r6.status, 'restricted');
  assert.equal(r6.historical.summary, 'summary B10-6');
  const r9 = await createHistory({ archiveDir: dir, argus }).resolve('B10-9');
  assert.equal(r9.status, 'restricted');
  const r7 = await createHistory({ archiveDir: dir, argus: fakeArgus() }).resolve('B10-7');
  assert.equal(r7.status, 'complete');
  assert.equal(r7.argus.id, 107);
});

test('Argus unreachable: the sweep copy is used and labelled with its capture time', async () => {
  const h = await createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus({ failures: { 108: 'UPSTREAM' } }) }).resolve('B10-8');
  assert.equal(h.status, 'complete');
  assert.ok(h.sources.some((s) => s.kind === 'argus-snapshot' && s.asOf === '2026-12-27T13:00:00Z'));
  assert.ok(h.notes.some((n) => /Argus unavailable/.test(n)));
});

test('offline mode never calls Argus', async () => {
  const argus = fakeArgus();
  const h = await createHistory({ archiveDir: fixtureArchive(), argus, offline: true }).resolve('B10-8');
  assert.equal(h.status, 'complete');
  assert.equal(argus.calls.length, 0);
});

test('a key outside the sweep is not-in-sweep, and a missing archive is archive-unavailable: nothing inferred', async () => {
  assert.equal((await createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus() }).resolve('B10-404')).status, 'not-in-sweep');
  const gone = await createHistory({ archiveDir: path.join(os.tmpdir(), 'no-such-archive-' + Date.now()), keyMap: path.join(os.tmpdir(), 'no-such-map.json'), argus: fakeArgus() }).resolve('B10-1');
  assert.equal(gone.status, 'archive-unavailable');
  assert.equal(gone.argus, null);
});

test('people come back only when asked for', async () => {
  const h = await createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus(), includePeople: true }).resolve('B10-2');
  assert.deepEqual(h.historical.people, { assignee: 'Some Person', reporter: 'Some Person' });
});

test('the history reader has no way to reach Jira', () => {
  const src = fs.readFileSync(path.join(__dirname, 'history.js'), 'utf8');
  assert.doesNotMatch(src, /credentials|atlassian\.net|fetch\(|whereIs\(/);
});

// ── snapshot ────────────────────────────────────────────────────────────────────────────────────────

test('snapshot of an imported story: history attached, AC from the description and the Jira checklist, no public URLs', async () => {
  const dir = fixtureArchive();
  const tracker = createTracker({ argus: fakeArgus(), archiveDir: dir });
  const s = await tracker.snapshot('BS-2');
  assert.equal(s.schema, 'story-snapshot/1');
  assert.deepEqual(s.jira, { key: 'B10-2', historyStatus: 'complete-from-archive' });
  assert.deepEqual(s.ac.sources.map((x) => x.kind), ['description', 'jiraChecklist']);
  assert.deepEqual(s.parent, { key: 'MA-1', id: 5 });
  assert.ok(!JSON.stringify(s.attachments).includes('https://public'), 'attachment download URLs are public and must not be stored');
  assert.match(s.hash, /^[0-9a-f]{64}$/);
});

test('snapshot of a native story: no Jira history; an external PRD spec becomes a link to read with Google Drive', async () => {
  const prd = { ref: { kind: 'prd', id: 77 }, prd: { title: 'P', status: 'in_progress' }, stories: [], comments: [], attachments: [], doc: { kind: 'external', url: 'https://docs.google.com/document/d/x' } };
  const s = await createTracker({ argus: fakeArgus({ prd }), archiveDir: fixtureArchive() }).snapshot('BS-50');
  assert.equal(s.jira, null);
  assert.equal(s.history, null);
  assert.deepEqual(s.ac.sources.map((x) => x.kind), ['description', 'prdDocLink']);
  assert.equal(s.ac.sources[1].url, 'https://docs.google.com/document/d/x');
});

test('the snapshot hash is stable and changes when a comment changes', () => {
  const base = { title: 't', description: 'd', ac: { sources: [{ kind: 'prdDoc', text: 'AC 1' }] }, comments: [{ id: 1, body: 'a' }] };
  assert.equal(snapshotHash(base), snapshotHash(JSON.parse(JSON.stringify(base))));
  assert.notEqual(snapshotHash(base), snapshotHash({ ...base, comments: [{ id: 1, body: 'b' }] }));
});

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────

test('CLI: history works offline from the archive, and bad arguments exit 2', () => {
  const cli = path.join(__dirname, 'cli.js');
  const env = { ...process.env, QA_JIRA_ARCHIVE: fixtureArchive() }; // offline: the Argus key is never read
  const r = spawnSync(process.execPath, [cli, 'history', 'B10-4', '--offline'], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'archive-only');
  assert.match(r.stderr, /B10-4 · archive-only/);
  assert.equal(spawnSync(process.execPath, [cli], { encoding: 'utf8', env }).status, 2);
});

// ── D12: the committed keys-only map ───────────────────────────────────────────────────────────────

const { build } = require('./build_key_map');

test('build_key_map applies the errata and the re-check, and writes keys, ids and area names only', () => {
  const map = build(fixtureArchive());
  assert.equal(map.schema, 'jira-argus-keys/1');
  assert.deepEqual(map.keys['B10-1'], { result: 'matched-issue', argus: 'BS-1', id: 101, kind: 'issue', gaps: [] });
  assert.deepEqual(map.keys['B10-3'].gaps, ['checklist/AC', 'comments', 'status'], 'over-claimed "links" is dropped');
  assert.equal(map.keys['B10-6'].restricted, true, 'restricted by the errata');
  assert.deepEqual(map.keys['B10-7'], { result: 'matched-issue', argus: 'SB-7', id: 107, kind: 'issue', gaps: [] }, 'the re-check wins');
  assert.deepEqual(map.keys['B10-4'], { result: 'not-in-argus' });
  assert.deepEqual(map.unverifiedCandidates['B10-4'], { candidate: 'PRD 99', status: 'UNVERIFIED' }, 'no evidence text');
  const text = JSON.stringify(map.keys) + JSON.stringify(map.relatedKeys) + JSON.stringify(map.unverifiedCandidates);
  assert.doesNotMatch(text, /summary|description|comment on|Some Person|@|same title/);
});

test('without the archive, the committed map resolves the key and reports archive-held gaps as missing', async () => {
  const keyMap = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-')), 'jira-argus-keys.json');
  fs.writeFileSync(keyMap, JSON.stringify(build(fixtureArchive())));
  const noArchive = path.join(os.tmpdir(), 'no-such-archive-' + Date.now());
  const hist = (o = {}) => createHistory({ archiveDir: noArchive, keyMap, argus: fakeArgus(), ...o });
  const h1 = await hist().resolve('B10-1');
  assert.equal(h1.status, 'complete');
  assert.equal(h1.argus.key, 'BS-1');
  assert.equal(h1.sources[0].kind, 'committed-map');
  const h2 = await hist().resolve('B10-2');
  assert.equal(h2.status, 'incomplete');
  assert.deepEqual(h2.completeness.missing.sort(), ['attachments', 'checklist/AC', 'comments']);
  assert.ok(h2.notes.some((n) => /not on this machine/.test(n)));
  const h4 = await hist().resolve('B10-4');
  assert.equal(h4.status, 'archive-only');
  assert.deepEqual(h4.candidates, [{ argus: 'PRD 99', status: 'unverified', evidence: 'details are in the local archive' }]);
  assert.equal((await hist().resolve('B10-6')).status, 'restricted');
  assert.equal((await hist().resolve('B10-5')).status, 'unresolved');
  assert.equal((await hist().resolve('B10-404')).status, 'not-in-sweep');
});

test('the committed key map holds no text and no people', () => {
  const file = path.join(__dirname, 'jira-argus-keys.json');
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(map.schema, 'jira-argus-keys/1');
  const allowed = new Set(['result', 'argus', 'id', 'kind', 'gaps', 'restricted', 'relation', 'candidate', 'status']);
  for (const section of ['keys', 'relatedKeys', 'unverifiedCandidates']) {
    for (const [k, e] of Object.entries(map[section])) {
      assert.match(k, /^[A-Z][A-Z0-9]+-[0-9]+$/);
      for (const [f, v] of Object.entries(e)) {
        assert.ok(allowed.has(f), `${section}.${k}.${f} is not a keys-only field`);
        if (typeof v === 'string') assert.match(v, /^[A-Za-z0-9 ./()-]+$/, `${section}.${k}.${f}`);
      }
    }
  }
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /@/);
});

// ── gaps closed 27 Dec: PRD snapshots, recorded doc text, children with state, attachment removal ──────

const { buildPrdSnapshot, buildSnapshot } = require('./snapshot');

test('a story Argus imported as a PRD snapshots with kind prd, its stories as children and its Jira history', async () => {
  const prd = { ref: { kind: 'prd', id: 7 }, prd: { title: 'Close and replace', status: 'in_progress', description: 'PRD text', updatedAt: '2026-12-27' },
    stories: [{ key: 'BS-120', id: 120, title: 'S1', type: 'Story', state: 'Backlog' }], comments: [{ id: 5, actorName: 'X', body: 'c', createdAt: 'd' }], attachments: [], doc: null };
  const dir = fixtureArchive();
  const s = await createTracker({ argus: fakeArgus({ prd }), archiveDir: dir }).snapshot('PRD 7');
  assert.equal(s.ref.kind, 'prd'); assert.equal(s.ref.key, 'PRD 7');
  assert.deepEqual(s.children, [{ key: 'BS-120', id: 120, title: 'S1', type: 'Story', state: { name: 'Backlog', stateType: null } }]);
  assert.equal(s.jira.key, 'B10-3', 'found through the mapping, never guessed');
  assert.ok(s.history && s.history.status);
  assert.equal(s.comments[0].body, 'c');
  const same = await createTracker({ argus: fakeArgus({ prd }), archiveDir: dir }).snapshot('prd:7');
  assert.equal(same.ref.key, 'PRD 7');
});

test('an external spec: only the link is hashed until its text is recorded; recorded text changes the hash', async () => {
  const prd = { ref: { kind: 'prd', id: 77 }, prd: { title: 'P', status: 'in_progress' }, stories: [], comments: [], attachments: [], doc: { kind: 'external', url: 'https://docs.google.com/document/d/x' } };
  const deps = { argus: fakeArgus({ prd }), history: createHistory({ archiveDir: fixtureArchive(), argus: fakeArgus() }) };
  const bare = await buildSnapshot('BS-50', deps);
  const link = bare.ac.sources.find((x) => x.kind === 'prdDocLink');
  assert.ok(!link.text); assert.match(link.note, /--doc-text/);
  const v1 = await buildSnapshot('BS-50', { ...deps, docText: { text: 'AC 1: shows X', readAt: '2026-12-27T10:00:00Z' } });
  const v2 = await buildSnapshot('BS-50', { ...deps, docText: { text: 'AC 1: shows Y', readAt: '2026-12-27T11:00:00Z' } });
  const l1 = v1.ac.sources.find((x) => x.kind === 'prdDocLink');
  assert.equal(l1.text, 'AC 1: shows X'); assert.equal(l1.readWith, 'google-drive');
  assert.notEqual(v1.hash, bare.hash); assert.notEqual(v1.hash, v2.hash);
  const carried = await buildSnapshot('BS-50', { ...deps, docText: { text: 'AC 1: shows X', readAt: '2026-12-27T10:00:00Z', carriedOver: true } });
  assert.match(carried.ac.sources.find((x) => x.kind === 'prdDocLink').note, /carried over/);
});

function fakeWithChildren() {
  const atts = [{ id: 'a1', filename: 'actual-x.png', sizeBytes: 3 }, { id: 'a2', filename: 'dup.png' }, { id: 'a3', filename: 'dup.png' }];
  const deleted = [];
  const base = fakeArgus({ items: { 'BS-60': { id: 160, identifier: 'BS-60', title: 'Story', jira: null, subtasks: [{ id: 1, identifier: 'BS-61' }, { id: 2, identifier: 'BS-62' }, { id: 3, identifier: 'BS-63' }, { id: 4, identifier: 'BS-64', archived: true }] } } });
  return { ...base, deleted,
    async childrenWithState() { return [
      { key: 'BS-61', id: 1, type: 'Bug', state: { name: 'Open', stateType: 'backlog' } },
      { key: 'BS-62', id: 2, type: 'Bug', state: { name: 'Cancelled', stateType: 'backlog' } },
      { key: 'BS-63', id: 3, type: 'Sub Task', state: { name: 'Done', stateType: 'completed' } },
      { key: 'BS-64', id: 4, type: 'Bug', state: { name: 'Open', stateType: 'backlog' }, archived: true }]; },
    async listAttachments() { return atts.filter((a) => !deleted.includes(a.id)); },
    writes: { async deleteAttachment(id) { deleted.push(id); } } };
}
const PROFILE = { id: 'cards', tracker: { platform: 'argus', projects: ['BS'] } };

test('children: type and column shown; --open drops completed and Cancelled, never archived ones', async () => {
  const t = createTracker({ argus: fakeWithChildren(), history: {}, team: PROFILE });
  assert.deepEqual((await t.children('BS-60')).children.map((c) => c.key), ['BS-61', 'BS-62', 'BS-63']);
  assert.deepEqual((await t.children('BS-60', { open: true, type: 'bug' })).children.map((c) => c.key), ['BS-61']);
});

test('remove-attachment: exact name or id, refuses an ambiguous name, dry sends nothing, read back after', async () => {
  const argus = fakeWithChildren();
  const t = createTracker({ argus, history: {}, team: PROFILE });
  await assert.rejects(t.removeAttachment('BS-60', 'nope.png'), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(t.removeAttachment('BS-60', 'dup.png'), (e) => e.code === 'CONFLICT' && /--id/.test(e.message));
  const dry = await t.removeAttachment('BS-60', 'actual-x.png', { dry: true });
  assert.equal(dry.dry, true); assert.deepEqual(argus.deleted, []);
  const r = await t.removeAttachment('BS-60', null, { id: 'a3' });
  assert.equal(r.ok, true); assert.deepEqual(argus.deleted, ['a3']);
  await assert.rejects(createTracker({ argus, history: {}, team: { id: 'x', tracker: { projects: ['MA'] } } }).removeAttachment('BS-60', 'actual-x.png'), (e) => e.code === 'NOT_ALLOWED');
});

test('a PRD comment: allowed only when the PRD belongs to a team project, dry sends nothing, read back after', async () => {
  const posted = [];
  const argus = { ...fakeArgus(),
    async getProject(k) { return { project: { id: { BS: 3, MA: 9 }[k] } }; },
    async prdContext(id) { return { prd: { title: 'P', projectIds: id === 233 ? [3] : [77] }, comments: posted.map((b, i) => ({ id: i + 1, body: b })), stories: [], attachments: [], doc: null }; },
    writes: { async addPrdComment(id, body) { posted.push(body); return { id: posted.length }; } } };
  const t = createTracker({ argus, history: {}, team: { id: 'cards', tracker: { projects: ['BS'], storyProjects: ['MA'] } } });
  const dry = await t.addComment('PRD 233', 'restored', { dry: true });
  assert.equal(dry.dry, true); assert.equal(dry.ref.project, 'BS'); assert.equal(posted.length, 0);
  const r = await t.addComment('PRD 233', 'restored');
  assert.equal(r.ok, true); assert.equal(r.commentId, 1);
  await assert.rejects(t.addComment('PRD 500', 'x'), (e) => e.code === 'NOT_ALLOWED' && /no project in this team's write allowlist/.test(e.message));
});
