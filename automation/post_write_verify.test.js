'use strict';
/**
 * A write tool's exit code must carry the verdict of its own read-back.
 *
 * upload_browserstack.js and the bug filer both read back what they wrote ("a 200 is not proof",
 * "HTTP 201 is not proof") and printed ✗ / PROBLEM(S) — but exited 0 anyway, so anything that trusted
 * the exit code (a workflow step, a script, `record browserstack-import`) saw success.
 *
 * Every HTTP call is answered by a stub loaded with `--require`; a request no route matches throws,
 * so these tests can never reach BrowserStack or Jira.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const UPLOADER = path.join(__dirname, 'browserstack', 'upload_browserstack.js');

/** A preload that replaces fetch with scripted routes: [{ method, match (regex source), status, body }]. */
function stubFile(dir) {
  const p = path.join(dir, 'fetch-stub.js');
  fs.writeFileSync(p, `
    const routes = JSON.parse(process.env.FETCH_ROUTES);
    globalThis.fetch = async (url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase();
      const r = routes.find((x) => x.method === method && new RegExp(x.match).test(String(url)));
      if (!r) throw new Error('fetch-stub: no route for ' + method + ' ' + url);
      const text = JSON.stringify(r.body == null ? {} : r.body);
      return { status: r.status, ok: r.status >= 200 && r.status < 300,
        text: async () => text, json: async () => JSON.parse(text) };
    };`);
  return p;
}

function runWithStub(script, args, routes, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwv-'));
  return spawnSync(process.execPath, ['--require', stubFile(dir), script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FETCH_ROUTES: JSON.stringify(routes), ...env },
  });
}

// ── upload_browserstack.js ────────────────────────────────────────────────────────────────────────

const CASE = { title: 'Verify the export button', steps: [['open "Reports"', 'Reports opens']],
  priority: 'medium', auto: 'Not Automated', type: 'Functional', acs: [] };

function uploaderStory() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwv-bs-'));
  fs.writeFileSync(path.join(dir, 'qa-state.json'), JSON.stringify({ approvals: { testcases: { by: 'op', at: '2026-12-08' } } }));
  fs.mkdirSync(path.join(dir, 'automation'));
  const cases = path.join(dir, 'automation', 'gen_browserstack_csv.js');
  fs.writeFileSync(cases, `module.exports = { CASES: ${JSON.stringify([CASE])}, ISSUES: 'ORD-1' };`);
  return cases;
}

const BS_ENV = { BS_TM_USERNAME: 'stub-user', BS_TM_API_TOKEN: 'stub-token' };
const folderRoute = { method: 'GET', match: '/folders/5$', status: 200, body: { folder: { name: 'f', parent_id: 1, cases_count: 1 } } };
const subFolders = { method: 'GET', match: '/folders/5/sub-folders', status: 200, body: { folders: [] } };
const listRoute = (cases, status = 200) => ({ method: 'GET', match: 'test-cases\\?folder_id=5', status, body: { test_cases: cases } });
const stored = { identifier: 'TC-1', title: CASE.title, folder_id: 5, steps: [{ step: '<p>open "Reports"</p>' }],
  tags: ['ai-created'], priority: 'medium', automation_status: 'not_automated' };
const detailRoute = { method: 'GET', match: '/test-cases/TC-1$', status: 200, body: { test_case: stored } };
const uploadArgs = (cases) => ['--cases', cases, '--project', 'PR-9', '--folder', '5', '--verify-only'];

test('uploader: a clean read-back exits 0', () => {
  const r = runWithStub(UPLOADER, uploadArgs(uploaderStory()), [folderRoute, subFolders, listRoute([stored]), detailRoute], BS_ENV);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /VERIFIED/);
});

test('uploader: a case missing from the folder exits 1', () => {
  const r = runWithStub(UPLOADER, uploadArgs(uploaderStory()), [folderRoute, subFolders, listRoute([])], BS_ENV);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /MISSING: Verify the export button/);
  assert.match(r.stderr, /verification FAILED/);
});

test('uploader: a folder that cannot be read back exits 1', () => {
  const r = runWithStub(UPLOADER, uploadArgs(uploaderStory()), [folderRoute, subFolders, listRoute([], 500)], BS_ENV);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /LIST: could not read the folder back/);
});

// ── bug filer ────────────────────────────────────────────────────────────────────────────────────
// file_jira_bug.js was retired on 27 Dec 2026 (D4): it now refuses every call before any request
// (automation/file_jira_bug.team.test.js). Its read-back tests were here; the guarantee they protect
// moves to the Argus bug filer (D4 phase 4) and is kept visible until that filer exists:
test.todo('argus filer: a created bug that verifies on a fresh read, with every attachment uploaded, exits 0');
test.todo('argus filer: a created bug that does NOT conform on the fresh read exits 1');
test.todo('argus filer: an attachment that failed to upload exits 1 even when the issue reads back as conforming');
