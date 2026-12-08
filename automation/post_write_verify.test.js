'use strict';
/**
 * A write tool's exit code must carry the verdict of its own read-back.
 *
 * upload_browserstack.js and file_jira_bug.js both read back what they wrote ("a 200 is not proof",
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
const FILER = path.join(__dirname, 'file_jira_bug.js');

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

// ── file_jira_bug.js ──────────────────────────────────────────────────────────────────────────────

const PROFILE = {
  id: 'orders', name: 'Orders',
  jira: { projectKey: 'ORD', bugIssueTypeId: '10001',
    bug: { web: { squad: ['Orders Web'], components: ['Dashboard'] }, mobile: { squad: ['TODO'], components: ['TODO'] } } },
  browserstack: { project: 'PR-9', numericProject: '111', suiteFolder: 222 },
  surfaces: ['web'], domains: ['orders'],
};

function bugSpec() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwv-bug-'));
  const teams = path.join(dir, 'teams');
  fs.mkdirSync(teams);
  fs.writeFileSync(path.join(teams, 'orders.json'), JSON.stringify(PROFILE));
  const actual = path.join(dir, 'actual-thing.png');
  const video = path.join(dir, 'F-01-thing.mp4');
  fs.writeFileSync(actual, 'x');
  fs.writeFileSync(video, 'x');
  const specPath = path.join(dir, 'bug.json');
  fs.writeFileSync(specPath, JSON.stringify([{
    parent: 'ORD-42', combo: 'web',
    title: 'The export button stays disabled after choosing a status',
    stepList: ['open "Reports"', 'choose a status', 'check the "Export" button'],
    actual: 'The button stays disabled.', expected: 'The button should be enabled.',
    severity: 'Major', platform: 'FE', attachments: [actual, video],
  }]));
  return { teams, specPath };
}

const JIRA_ENV = (teams) => ({ QA_TEAMS_DIR: teams, QA_TEAM: 'orders', JIRA_EMAIL: 'qa@example.com', JIRA_API_TOKEN: 'not-a-real-token' });
const created = { method: 'POST', match: '/rest/api/2/issue$', status: 201, body: { key: 'ORD-43' } };
const attachOk = { method: 'POST', match: '/ORD-43/attachments$', status: 200, body: [{ filename: 'f', mimeType: 'image/png' }] };
const attachFail = { method: 'POST', match: '/ORD-43/attachments$', status: 500, body: { errorMessages: ['boom'] } };
const opt = (value) => ({ value });
const conformingIssue = { method: 'GET', match: '/rest/api/2/issue/ORD-43\\?', status: 200, body: { fields: {
  summary: '[System Testing][web] The export button stays disabled after choosing a status',
  description: null,
  customfield_10042: '1-open "Reports"', customfield_10043: 'disabled', customfield_10044: 'should be enabled',
  customfield_10076: opt('Major'), customfield_10078: opt('System Testing'), customfield_10079: opt('Functional'),
  customfield_10348: opt('Testing'), customfield_10467: opt('FE'), customfield_10183: [opt('Orders Web')],
  priority: { name: 'High' }, components: [{ name: 'Dashboard' }], labels: ['ai-created'],
  attachment: [{ filename: 'actual-thing.png', mimeType: 'image/png', size: 10 }, { filename: 'F-01-thing.mp4', mimeType: 'video/mp4', size: 10 }],
} } };
const nonConformingIssue = { ...conformingIssue, body: { fields: { ...conformingIssue.body.fields, attachment: [] } } };

test('filer: a created bug that verifies, with every attachment uploaded, exits 0', () => {
  const { teams, specPath } = bugSpec();
  const r = runWithStub(FILER, ['--spec', specPath], [created, attachOk, conformingIssue], JIRA_ENV(teams));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ORD-43 conforms/);
});

test('filer: a created bug that does NOT conform on read-back exits 1', () => {
  const { teams, specPath } = bugSpec();
  const r = runWithStub(FILER, ['--spec', specPath], [created, attachOk, nonConformingIssue], JIRA_ENV(teams));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /DOES NOT conform/);
});

test('filer: an attachment that failed to upload exits 1 even when the issue reads back as conforming', () => {
  const { teams, specPath } = bugSpec();
  const r = runWithStub(FILER, ['--spec', specPath], [created, attachFail, conformingIssue], JIRA_ENV(teams));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /2 attachment\(s\) failed to upload/);
});
