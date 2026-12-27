'use strict';
/**
 * D4 phase 1: file_jira_bug.js is retired. Whatever it is asked to do, it refuses before touching credentials
 * or the network, exits 3, and points to the Argus workflow. (Its team-profile behaviour was tested here until
 * the 27 Dec 2026 cutover; that code is kept in history at 086bb18 for the Argus port.)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, 'file_jira_bug.js');
const spec = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jira-retired-')), 'bug.json');
fs.writeFileSync(spec, JSON.stringify([{ parent: 'B10-1', combo: 'web', title: 'x'.repeat(30) }]));

// No Jira credentials at all, and a proxy that would fail any request: a refusal must not need either.
const env = { ...process.env, JIRA_EMAIL: '', JIRA_API_TOKEN: '', HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9' };
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env, timeout: 15000 });

for (const args of [[], ['--spec', spec], ['--spec', spec, '--dry'], ['--spec', spec, '--update', 'B10-59822', '--attach'], ['--verify', 'B10-58191']]) {
  test(`refuses: ${args.join(' ') || '(no arguments)'}`, () => {
    const r = run(...args);
    assert.equal(r.status, 3);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /retired: Jira is no longer the tracker/);
    assert.match(r.stderr, /Argus/);
    assert.match(r.stderr, /npm run file-bug -- --spec/, 'the way to file a bug now is the Argus filer');
    assert.match(r.stderr, /npm run argus-attach/);
    assert.doesNotMatch(r.stderr, /create it with the Argus connector/, 'the connector skips the allowlist and the read-back');
    assert.match(r.stderr, /Nothing was sent/);
  });
}

test('the retired filer has no way to reach Jira: no credentials, no network code', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(src, /require\(/, 'it must not load modules (credentials, team profile, http)');
  assert.doesNotMatch(src, /fetch\(|https?\.request|\/rest\/api\//, 'it must not contain a network call');
});
