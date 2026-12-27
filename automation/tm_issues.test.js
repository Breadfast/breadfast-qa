'use strict';
/**
 * BrowserStack's `issues` field after Jira (automation/browserstack/tm_issues.js): a Jira-era key is sent
 * exactly as before, an Argus key is left out until open item A8 says BrowserStack accepts one, and every
 * other value passes through untouched.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { isJiraEraKey, isArgusKey, splitIssues, omittedNotice, jiraProject } = require('./browserstack/tm_issues');

const CARD = { id: 'card-core', jira: { projectKey: 'B10' }, tracker: { projects: ['BS'], storyProjects: ['MA', 'CA', 'PS'] } };

test('a Jira-era key is sent exactly as before, with or without a team profile', () => {
  for (const profile of [CARD, null]) {
    assert.deepEqual(splitIssues(['B10-61975'], profile), { issues: ['B10-61975'], omitted: [] });
    assert.ok(isJiraEraKey('B10-5303', profile));
  }
});

test('an Argus key is left out, and the notice names it and A8', () => {
  for (const profile of [CARD, null]) {
    assert.deepEqual(splitIssues(['BS-31'], profile), { issues: [], omitted: ['BS-31'] });
    assert.ok(isArgusKey('MA-9', profile));
  }
  const notice = omittedNotice(['BS-31']);
  assert.match(notice, /BS-31/);
  assert.match(notice, /A8/);
  assert.equal(notice.split('\n').length, 1, 'one line');
  assert.equal(omittedNotice([]), '');
});

test('a mixed list keeps the Jira-era keys in their order and reports each Argus key once', () => {
  const r = splitIssues(['B10-61985', 'BS-414', 'B10-63594', 'BS-414', 'MA-12'], CARD);
  assert.deepEqual(r.issues, ['B10-61985', 'B10-63594']);
  assert.deepEqual(r.omitted, ['BS-414', 'MA-12']);
});

test('values that are not one issue key pass through unchanged (nothing else moves)', () => {
  const odd = [undefined, '', 'see story', 'UTF-8 notes'];
  assert.deepEqual(splitIssues(odd, CARD), { issues: odd, omitted: [] });
  assert.deepEqual(splitIssues(undefined, CARD), { issues: [], omitted: [] });
});

test('the legacy Jira project comes from the profile, B10 when there is none or it is TODO', () => {
  assert.equal(jiraProject(CARD), 'B10');
  assert.equal(jiraProject(null), 'B10');
  assert.equal(jiraProject({ jira: { projectKey: 'TODO' } }), 'B10');
  assert.ok(isArgusKey('B10-1', { jira: { projectKey: 'OPS' } }), 'a team whose Jira project was not B10 treats B10 as foreign');
});

test('A8 (27 Dec 2026): test cases carry Argus keys; runs and results still leave them out', () => {
  const profile = { jira: { projectKey: 'B10' }, tracker: { projects: ['BS'] } };
  assert.deepEqual(splitIssues(['BS-31', 'B10-1'], profile, { scope: 'case' }), { issues: ['BS-31', 'B10-1'], omitted: [] });
  assert.deepEqual(splitIssues(['BS-31', 'B10-1'], profile), { issues: ['B10-1'], omitted: ['BS-31'] });
  assert.match(omittedNotice(['BS-31']), /not yet for runs and results/);
});
