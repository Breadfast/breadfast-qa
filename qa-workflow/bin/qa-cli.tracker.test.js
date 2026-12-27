'use strict';
/**
 * D4 phase 3b: the story source is the tracker (Argus). New stories fingerprint from a story snapshot; Jira-era
 * stories keep validating unchanged, get linked to their Argus item, and move their provenance only through an
 * operator-attributed `rebaseline`. Nothing goes stale by accident, and nothing is carried forward silently.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reconcile } = require('../lib/freshness/reconcile');
const { fingerprintTracker, sha256 } = require('../lib/freshness/fingerprint');
const { validateQaState } = require('../lib/schema/validate');

process.env.QA_TEAM = 'card-core';
const CLI = path.join(__dirname, 'qa-cli.js');
const cli = (args, input) => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });
const ok = (args, input) => { const r = cli(args, input); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const tmp = (name) => { const d = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-tracker-')), name); fs.mkdirSync(d); return d; };

const snapshot = (over = {}) => ({ schema: 'story-snapshot/1', fetchedAt: '2026-12-27T15:00:00Z', updated: '2026-12-27T14:00:00Z',
  ref: { platform: 'argus', kind: 'issue', key: 'BS-31', id: 2059, project: 'BS', url: 'https://argus.breadfast.app/breadfast/issue/BS-31' },
  title: 'Maps migration', description: 'As a user…', ac: { sources: [{ kind: 'description', text: 'As a user…' }, { kind: 'jiraChecklist', items: ['AC 1'] }] },
  comments: [{ id: 1, body: 'first' }], jira: { key: 'B10-63515', historyStatus: 'complete' }, ...over });
const writeSnap = (dir, s) => { const f = path.join(dir, 'story-snapshot.json'); fs.writeFileSync(f, JSON.stringify(s)); return f; };
const state = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'qa-state.json'), 'utf8'));
const recordReq = (dir, derive) => { fs.writeFileSync(path.join(dir, 'r.md'), 'requirements'); return JSON.parse(ok(['record', dir, 'requirements', '--path', 'r.md', '--generator', 'story-analysis@1.0', '--derive-sources', derive])); };
const reconcileWith = (dir, s) => JSON.parse(ok(['reconcile', dir, '--expected', 'requirements', '--ignore-lock'], JSON.stringify(s)));

test('a new Argus story: fingerprint from the snapshot, derive from the tracker, reconcile on the snapshot', () => {
  const dir = tmp('BS-31');
  ok(['init', dir, 'BS-31']);
  const fp = JSON.parse(ok(['fingerprint', dir, '--snapshot', writeSnap(dir, snapshot())]));
  assert.equal(fp.platform, 'argus');
  const st = state(dir);
  assert.deepEqual(st.tracker, { platform: 'argus', kind: 'issue', key: 'BS-31', id: 2059, project: 'BS', url: 'https://argus.breadfast.app/breadfast/issue/BS-31', importedFrom: 'B10-63515' });
  assert.equal(validateQaState(st).valid, true);
  assert.equal(recordReq(dir, 'tracker').derivedFrom.tracker, fp.hash);
  assert.deepEqual(reconcileWith(dir, snapshot()).reuse, ['requirements']);
  const changed = reconcileWith(dir, snapshot({ comments: [{ id: 1, body: 'first' }, { id: 2, body: 'the PO changed AC 1' }] }));
  assert.deepEqual(changed.stale, ['requirements']);
  assert.deepEqual(changed.reasons.requirements, ['source-changed:tracker']);
});

test('--derive-sources jira on an Argus story derives from the tracker, and says so', () => {
  const dir = tmp('BS-31');
  ok(['init', dir, 'BS-31']);
  ok(['fingerprint', dir, '--snapshot', writeSnap(dir, snapshot())]);
  fs.writeFileSync(path.join(dir, 'r.md'), 'x');
  const r = cli(['record', dir, 'requirements', '--path', 'r.md', '--generator', 'story-analysis@1.0', '--derive-sources', 'jira']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /jira → tracker/);
  assert.ok(JSON.parse(r.stdout).derivedFrom.tracker);
});

test('a Jira-era story: linked, fingerprinted on Argus, stale until an operator rebaselines it', () => {
  const dir = tmp('B10-63515');
  ok(['init', dir, 'B10-63515']);
  ok(['fingerprint-jira', dir], JSON.stringify({ updated: 't', summary: 'S', description: 'D', ac: 'A', comments: [] }));
  recordReq(dir, 'jira');
  // an artifact that was already stale against the last Jira fingerprint must stay stale
  fs.writeFileSync(path.join(dir, 'c.md'), 'clar');
  ok(['record', dir, 'clarifications', '--path', 'c.md', '--generator', 'clarification@1.0', '--derive-sources', 'jira']);
  const st0 = state(dir); st0.artifacts.clarifications.derivedFrom.jira = sha256('older-jira'); fs.writeFileSync(path.join(dir, 'qa-state.json'), JSON.stringify(st0));

  const link = JSON.parse(ok(['tracker-link', dir, '--argus', 'BS-31', '--imported-from', 'B10-63515']));
  assert.equal(link.importedFrom, 'B10-63515');
  ok(['fingerprint', dir, '--snapshot', writeSnap(dir, snapshot())]);
  assert.equal(state(dir).ticket, 'B10-63515', 'the folder and ticket keep their Jira name');
  assert.deepEqual(reconcileWith(dir, snapshot()).reasons.requirements, ['source-changed:tracker'], 'a platform switch is a change until rebaselined');

  assert.equal(cli(['rebaseline', dir]).status, 2, 'rebaseline needs --by and --reason');
  const rb = JSON.parse(ok(['rebaseline', dir, '--by', 'QA operator', '--reason', 'Argus content checked against the archive']));
  assert.deepEqual(rb.artifacts, ['requirements']);
  assert.deepEqual(rb.skipped, [{ key: 'clarifications', why: 'already stale against the last Jira fingerprint' }]);
  assert.deepEqual(reconcileWith(dir, snapshot()).reuse, ['requirements']);
  const st = state(dir);
  assert.equal(st.rebaselines[0].by, 'QA operator');
  assert.equal(st.artifacts.requirements.derivedFrom.jira, st.sources.jira.hash, 'the Jira provenance is kept for history');
  assert.equal(validateQaState(st).valid, true);
});

test('guards: rebaseline without a tracker fingerprint, a non-snapshot input, and a different linked key are refused', () => {
  const dir = tmp('B10-1');
  ok(['init', dir, 'B10-1']);
  ok(['fingerprint-jira', dir], JSON.stringify({ updated: 't', summary: 's', description: 'd', ac: 'a', comments: [] }));
  assert.equal(cli(['rebaseline', dir, '--by', 'x', '--reason', 'y']).status, 2);
  assert.equal(cli(['fingerprint', dir], JSON.stringify({ summary: 'not a snapshot' })).status, 2);
  ok(['tracker-link', dir, '--argus', 'BS-77']);
  const r = cli(['fingerprint', dir, '--snapshot', writeSnap(dir, snapshot())]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /linked to BS-77, not BS-31/);
  assert.equal(cli(['tracker-link', dir, '--argus', 'bs-77']).status, 2);
});

test('fingerprint-jira still records a legacy fingerprint, and says Jira is retired', () => {
  const dir = tmp('B10-2');
  ok(['init', dir, 'B10-2']);
  const r = cli(['fingerprint-jira', dir], JSON.stringify({ updated: 't', summary: 's', description: 'd', ac: 'a', comments: [] }));
  assert.equal(r.status, 0);
  assert.match(r.stderr, /Jira is retired/);
  assert.ok(state(dir).sources.jira.hash);
});

test('reconcile library: legacy callers keep the old labels; the materiality gate covers tracker changes', () => {
  const H = sha256('a'), H2 = sha256('b');
  const io = { exists: () => true, checksum: () => sha256('file') };
  const rec = (derivedFrom) => ({ path: 'x', status: 'complete', checksum: sha256('file'), derivedFrom });
  const legacy = { sources: { jira: { hash: H } }, artifacts: { requirements: rec({ jira: H }), clarifications: rec({ jira: H }) } };
  const r1 = reconcile(legacy, { jira: { hash: H2 } }, io, { expected: ['requirements', 'clarifications'] });
  assert.deepEqual(r1.reasons.requirements, ['source-changed:jira']);
  assert.equal(r1.sourceChanged.jira, true);
  const tracked = { sources: { tracker: { hash: H } }, artifacts: { requirements: rec({ tracker: H }), clarifications: rec({ tracker: H }) } };
  const r2 = reconcile(tracked, { tracker: { hash: H2 } }, io, { expected: ['requirements', 'clarifications'], materiality: () => false });
  assert.deepEqual(r2.stale, ['requirements']);
  assert.ok(r2.reuse.includes('clarifications'), 'an immaterial tracker change carries clarifications forward');
  assert.equal(r2.sourceChanged.tracker, true);
});

test('one hash formula: the tracker snapshot hash is the qa-workflow fingerprint', () => {
  const { snapshotHash } = require('../../automation/tracker/snapshot');
  const s = snapshot();
  assert.equal(snapshotHash(s), fingerprintTracker(s).hash);
  assert.notEqual(fingerprintTracker(s).hash, fingerprintTracker(snapshot({ ac: { sources: [{ kind: 'jiraChecklist', items: ['AC 1', 'AC 2'] }] } })).hash);
});

test('a Jira-era story imported as a PRD links with --prd and fingerprints from a PRD snapshot', () => {
  const dir = tmp('B10-57635');
  ok(['init', dir, 'B10-57635']);
  const linked = JSON.parse(ok(['tracker-link', dir, '--prd', '233', '--imported-from', 'B10-57635']));
  assert.deepEqual(linked, { platform: 'argus', kind: 'prd', key: 'PRD 233', id: 233, project: null, url: null, importedFrom: 'B10-57635' });
  const prdSnap = snapshot({ ref: { platform: 'argus', kind: 'prd', key: 'PRD 233', id: 233, project: null, url: null }, jira: { key: 'B10-57635', historyStatus: 'complete-from-archive' } });
  JSON.parse(ok(['fingerprint', dir, '--snapshot', writeSnap(dir, prdSnap)]));
  const st = state(dir);
  assert.equal(st.tracker.kind, 'prd');
  assert.equal(validateQaState(st).valid, true);
  assert.notEqual(cli(['fingerprint', dir, '--snapshot', writeSnap(dir, snapshot())]).status, 0, 'a PRD-linked story refuses an issue snapshot');
  assert.notEqual(cli(['tracker-link', dir, '--prd', 'abc']).status, 0);
  assert.notEqual(cli(['tracker-link', dir, '--prd', '233', '--argus', 'BS-31']).status, 0, 'one of --argus or --prd');
  const bad = { ...st, tracker: { ...st.tracker, kind: 'issue' } };
  assert.equal(validateQaState(bad).valid, false, 'kind must agree with the key');
});
