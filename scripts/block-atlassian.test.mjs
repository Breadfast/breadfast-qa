// D4 phase 1: the PreToolUse hook that keeps every active workflow away from Jira.
// Runs the real hook script the way Claude Code does (JSON on stdin, exit code + stderr out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(repo, 'scripts', 'hooks', 'block-atlassian.mjs');
const run = (event) => spawnSync(process.execPath, [HOOK], { input: typeof event === 'string' ? event : JSON.stringify(event), encoding: 'utf8' });
const blocked = (event) => { const r = run(event); return r.status === 2 && /Jira and Confluence are retired/.test(r.stderr) && /Argus/.test(r.stderr) && /Google Docs/.test(r.stderr); };
const allowed = (event) => run(event).status === 0;

test('every Jira MCP operation is blocked, reads included, on every Atlassian server name', () => {
  for (const server of ['claude_ai_Atlassian_MCP', 'claude_ai_Atlassian_Rovo', 'atlassian']) {
    for (const op of ['getJiraIssue', 'searchJiraIssuesUsingJql', 'createJiraIssue', 'editJiraIssue', 'transitionJiraIssue',
      'addCommentToJiraIssue', 'addOrEditJiraIssueComment', 'getTransitionsForJiraIssue', 'createIssueLink',
      'addWorklogToJiraIssue', 'getVisibleJiraProjects', 'listJiraIssueComments']) {
      assert.ok(blocked({ tool_name: `mcp__${server}__${op}`, tool_input: {} }), `${server}/${op} must be blocked`);
    }
  }
});

test('Atlassian writes are blocked, Confluence included; generic execute tools are blocked when they reach Jira', () => {
  for (const op of ['executeWrite', 'executeDestructive', 'createConfluencePage', 'updateConfluencePage', 'createConfluenceFooterComment']) {
    assert.ok(blocked({ tool_name: `mcp__claude_ai_Atlassian_MCP__${op}`, tool_input: {} }), `${op} must be blocked`);
  }
  assert.ok(blocked({ tool_name: 'mcp__claude_ai_Atlassian_MCP__executeRead', tool_input: { name: 'getJiraIssue' } }));
  assert.ok(blocked({ tool_name: 'mcp__claude_ai_Atlassian_MCP__search', tool_input: { query: 'x', targetApp: 'JIRA' } }));
});

test('Confluence is retired too: reads, account info and generic Atlassian tools are all blocked', () => {
  for (const op of ['getConfluencePage', 'getConfluenceContent', 'searchConfluenceUsingCql', 'getPagesInConfluenceSpace',
    'atlassianUserInfo', 'getAccessibleAtlassianResources', 'search', 'fetch', 'discover', 'executeRead', 'getTeamworkGraphContext']) {
    assert.ok(blocked({ tool_name: `mcp__claude_ai_Atlassian_MCP__${op}`, tool_input: {} }), `${op} must be blocked`);
  }
});

test('non-Atlassian tools still work, Google Drive included (where specs live now)', () => {
  for (const tool_name of ['mcp__claude_ai_Figma__get_screenshot', 'mcp__claude_ai_Google_Drive__read_file_content', 'Read', 'Grep']) {
    assert.ok(allowed({ tool_name, tool_input: {} }), `${tool_name} must stay allowed`);
  }
});

test('Bash network calls to atlassian.net are blocked; text that only mentions it is not', () => {
  for (const command of [
    'curl -X POST https://breadfast.atlassian.net/rest/api/2/issue -d @bug.json',
    'curl -s "https://breadfast.atlassian.net/rest/api/3/issue/B10-1"',
    'wget https://breadfast.atlassian.net/rest/api/3/attachment/content/1',
    'http POST https://breadfast.atlassian.net/rest/api/2/issue summary=x',
    'node -e "fetch(\'https://breadfast.atlassian.net/rest/api/3/issue/B10-1\')"',
    'python3 -c "import requests; requests.get(\'https://breadfast.atlassian.net/rest/api/3/myself\')"',
  ]) assert.ok(blocked({ tool_name: 'Bash', tool_input: { command } }), command);
  for (const command of ['grep -rn "atlassian.net" docs/', 'grep -rn "https://breadfast.atlassian.net/browse/B10-1" docs/', 'git status', 'node scripts/doctor.mjs --json', 'curl -s https://argus-api.breadfast.app/me']) {
    assert.ok(allowed({ tool_name: 'Bash', tool_input: { command } }), command);
  }
});

test('a malformed or empty event is allowed, so the hook can never freeze a session', () => {
  assert.ok(allowed('not json'));
  assert.ok(allowed(''));
  assert.ok(allowed({}));
});

test('the hook is registered for Atlassian MCP tools and Bash in the project settings', () => {
  const settings = JSON.parse(readFileSync(path.join(repo, '.claude', 'settings.json'), 'utf8'));
  const entries = (settings.hooks && settings.hooks.PreToolUse) || [];
  const entry = entries.find((e) => (e.hooks || []).some((h) => /block-atlassian\.mjs/.test(h.command)));
  assert.ok(entry, 'PreToolUse hook for block-atlassian.mjs is missing');
  const re = new RegExp(`^(?:${entry.matcher})$`);
  for (const name of ['Bash', 'mcp__claude_ai_Atlassian_MCP__getJiraIssue', 'mcp__atlassian__createJiraIssue']) assert.ok(re.test(name), `matcher misses ${name}`);
  assert.ok(!re.test('Read') && !re.test('mcp__claude_ai_Figma__get_screenshot'), 'matcher is wider than needed');
});
