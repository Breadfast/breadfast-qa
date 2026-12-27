#!/usr/bin/env node
/**
 * Record a story's MANUAL execution pass as its own BrowserStack Test Management run.
 *
 * Standing step (operator, B10-61985 qa-validate, 2026-11-26): after the manual pass of the approved suite, the per-case
 * verdicts go to Test Management as a run of their own — separate from the automated run — so the manual evidence is
 * visible where the squad reads results. It lived only in B10-61985's story folder until B10-61986 missed it; it is
 * shared tooling now.
 *
 * Usage:
 *   node automation/browserstack/create_manual_run.js --results <story>/execution-reports/manual-run.json [--project PR-x] [--dry]
 *
 * Results file:
 *   { "story": "B10-61986",
 *     "name": "B10-61986 — Create a BPay Notification Card (Dashboard) — Manual Execution",
 *     "description": "Manual execution of the approved suite, web + English, <date/time>, on <build> …",
 *     "cases": [ { "tc": "TC-61249", "status": "passed|failed|skipped|blocked|retest", "description": "…", "issues": ["B10-63594"] } ] }
 *   `story` and `issues` take Jira-era keys (B10-<n>) or Argus keys (BS-31, BS-414). Only Jira-era keys are sent in
 *   BrowserStack's `issues`; Argus keys are left out, with one line saying so, until open item A8 confirms
 *   BrowserStack accepts them (automation/browserstack/tm_issues.js). An existing run is never edited for this.
 *
 * --project defaults to the selected team profile's `browserstack.project` (teams/<team>.json).
 * Idempotent by run name (an existing run of that name is reused and its results re-posted).
 * Verifies by reading back EVERY page of the run's cases (page size 30 — page 1 alone under-counts) and diffing the
 * attached ids against the file: a case missing from the folder (deleted or archived) silently drops out of the run,
 * and its result POST still returns 200 (seen on B10-61986, TC-61286). Exits 1 on any difference.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
const creds = require(path.join(REPO, 'automation/config/credentials.js'));
const team = require(path.join(REPO, 'automation/config/team.js'));
const { splitIssues, omittedNotice } = require(path.join(REPO, 'automation/browserstack/tm_issues.js'));

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const DRY = args.includes('--dry');
const FILE = flag('results');
if (!FILE) { console.error('usage: --results <manual-run.json> [--project PR-x] [--dry]'); process.exit(2); }
const SPEC = JSON.parse(fs.readFileSync(FILE, 'utf8'));
let PROJECT;
try { PROJECT = team.resolveBrowserstackProject(flag('project')); } catch (e) { console.error(e.message); process.exit(2); }

const TM = 'https://test-management.browserstack.com/api/v2';
const user = creds.browserstack.tmUsername();
const H = { Authorization: 'Basic ' + Buffer.from(`${user}:${creds.browserstack.tmApiToken()}`).toString('base64'),
  'Content-Type': 'application/json', Accept: 'application/json' };
const api = async (method, url, body) => {
  const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { ok: r.ok, status: r.status, json, text };
};
const tally = (list) => list.reduce((t, s) => ({ ...t, [s]: (t[s] || 0) + 1 }), {});
// `issues`: Jira-era keys as before; Argus keys left out until A8 (one line, printed once below).
const PROFILE = team.tryLoadTeam();
const RUN_ISSUES = splitIssues([...new Set([SPEC.story, ...SPEC.cases.flatMap((c) => c.issues || [])])], PROFILE);
const resultIssues = (c) => splitIssues([SPEC.story, ...(c.issues || [])], PROFILE).issues;
const OMITTED = RUN_ISSUES.omitted; // the run's set is the union of the story and every case's keys

async function findRun() {
  for (let p = 1; p <= 20; p += 1) {
    const { json } = await api('GET', `${TM}/projects/${PROJECT}/test-runs?p=${p}`);
    const list = (json && json.test_runs) || []; if (!list.length) break;
    const hit = list.find((r) => String(r.name).trim() === SPEC.name); if (hit) return hit.identifier || hit.id;
  }
  return null;
}

async function readAttached(run) {
  const all = [];
  for (let p = 1; p <= 20; p += 1) {
    const { json } = await api('GET', `${TM}/projects/${PROJECT}/test-runs/${run}/test-cases?p=${p}`);
    const list = (json && json.test_cases) || []; if (!list.length) break;
    all.push(...list);
  }
  return all;
}

(async () => {
  const ids = SPEC.cases.map((c) => c.tc);
  const want = tally(SPEC.cases.map((c) => c.status));
  if (OMITTED.length) console.log(omittedNotice(OMITTED));
  if (DRY) { console.log(`would record "${SPEC.name}" in ${PROJECT}: ${ids.length} cases ${JSON.stringify(want)}`); return; }
  let run = await findRun();
  if (run) console.log(`reusing ${run}`);
  else {
    const r = await api('POST', `${TM}/projects/${PROJECT}/test-runs`, { test_run: {
      name: SPEC.name, description: SPEC.description, run_state: 'new_run', assignee: user,
      tags: ['ai-created', SPEC.story, 'manual-execution', 'platform-web'],
      issues: RUN_ISSUES.issues, test_cases: ids, include_all: false } });
    if (!r.ok) throw new Error(`run creation failed: ${r.status} ${r.text.slice(0, 300)}`);
    const j = (r.json && (r.json.test_run || (r.json.data && r.json.data.test_run))) || r.json;
    run = j.identifier || j.id; console.log(`created ${run}`);
  }
  for (const c of SPEC.cases) {
    const res = await api('POST', `${TM}/projects/${PROJECT}/test-runs/${run}/results`, { results: [{
      test_result: { status: c.status, description: c.description, issues: resultIssues(c) }, test_case_id: c.tc }] });
    console.log(`  ${res.ok ? '+' : '!'} ${c.tc} ${res.ok ? c.status : res.status + ' ' + res.text.slice(0, 160)}`);
  }
  let attached = [];
  for (let i = 0; i < 5; i += 1) { // the post-create read can race to 0; re-read
    await new Promise((s) => setTimeout(s, 2000));
    attached = await readAttached(run);
    if (attached.length >= ids.length) break;
  }
  const got = tally(attached.map((c) => c.latest_status || 'untested'));
  const missing = ids.filter((id) => !attached.some((c) => c.identifier === id));
  const wrong = SPEC.cases.filter((c) => { const a = attached.find((x) => x.identifier === c.tc); return a && a.latest_status !== c.status; });
  console.log(`verify (all pages): ${attached.length}/${ids.length} attached · ${JSON.stringify(got)}`);
  if (missing.length) console.log(`  NOT attached: ${missing.join(', ')} — check the case still exists in the folder (GET /test-cases/<id>)`);
  if (wrong.length) console.log(`  status differs: ${wrong.map((c) => c.tc).join(', ')}`);
  console.log(`url: https://test-management.browserstack.com/projects/<numeric>/test-runs/${run}`);
  if (missing.length || wrong.length) process.exit(1);
})().catch((e) => { console.error(e.message); process.exit(1); });
