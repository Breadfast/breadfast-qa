// D4 phase 1: no active code path may reach Jira (retired 27 Dec 2026).
// A static scan of the tracked code, so a Jira call cannot come back in a later change unnoticed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tracked = execFileSync('git', ['ls-files', '-z', '--', 'automation', 'scripts', 'qa-workflow', 'bs_helper.js', 'gen_report.js'], { cwd: repo, encoding: 'utf8' })
  .split('\0').filter((f) => /\.(c|m)?js$/.test(f) && !/\.test\.(c|m)?js$/.test(f) && f !== 'scripts/hooks/block-atlassian.mjs');

// What a Jira call needs: a REST path, or the (now throwing) credential accessors.
const JIRA_CALL = [
  [/\/rest\/api\/[23]\//, 'a Jira REST path'],
  [/atlassian\.net\/rest/, 'a Jira REST URL'],
  [/\bjira\.(authHeader|email|apiToken)\s*\(/, 'the Jira credential accessors'],
  [/X-Atlassian-Token/, 'a Jira-only request header'],
];

test('no tracked active code contains a Jira call', () => {
  assert.ok(tracked.length > 50, `scan found only ${tracked.length} files: the file list is wrong`);
  const hits = [];
  for (const f of tracked) {
    const src = readFileSync(path.join(repo, f), 'utf8');
    for (const [re, what] of JIRA_CALL) if (re.test(src)) hits.push(`${f}: ${what}`);
  }
  assert.deepEqual(hits, [], `Jira is retired; remove these or move them behind the Argus adapter:\n  ${hits.join('\n  ')}`);
});

test('the project no longer configures an Atlassian MCP server', () => {
  const mcp = JSON.parse(readFileSync(path.join(repo, '.mcp.json'), 'utf8'));
  const servers = Object.entries(mcp.mcpServers || {});
  assert.deepEqual(servers.filter(([name, s]) => /atlassian/i.test(name) || /atlassian/i.test(String(s.url || ''))).map(([n]) => n), []);
});

test('the Jira credential accessors throw instead of building a request', () => {
  const require = createRequire(import.meta.url);
  const creds = require(path.join(repo, 'automation', 'config', 'credentials.js'));
  for (const fn of ['email', 'apiToken', 'authHeader']) {
    assert.throws(() => creds.jira[fn](), (e) => e.code === 'JIRA_RETIRED', `jira.${fn}() must throw JIRA_RETIRED`);
  }
});
