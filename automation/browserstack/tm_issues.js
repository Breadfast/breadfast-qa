'use strict';
/**
 * What may go in BrowserStack Test Management's `issues` field (cases, runs, results) since Jira was retired.
 *
 * Every case, run and result used to carry the story's Jira key in `issues`, which BrowserStack links to Jira.
 * Jira is retired (27 Dec 2026, D4) and it is UNVERIFIED whether BrowserStack accepts a non-Jira key there
 * (open item A8). Until A8 is checked:
 *   - a Jira-era key (the team's legacy jira.projectKey; B10 org-wide, D-15) is sent exactly as before;
 *   - an Argus key (BS-31) is left out, and the caller prints omittedNotice() once;
 *   - any other value (empty, free text) passes through unchanged, so nothing else moves.
 * Nothing here touches a run or case that already exists: it only shapes the next write.
 */
const team = require('../config/team');

/** The legacy Jira project: the profile's jira.projectKey, else B10 (every squad filed in B10, D-15). */
function jiraProject(profile) {
  const k = profile && profile.jira && profile.jira.projectKey;
  return k && k !== team.UNFILLED ? String(k) : 'B10';
}

/** True when `value` is exactly one issue key (any pattern team.js recognises), nothing around it. */
function isIssueKey(value, profile) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return false;
  return [team.TRACKER_KEY, team.storyKeyPattern(profile), team.ANY_ISSUE_KEY].some((re) => {
    const m = s.match(re);
    return !!m && m[0] === s;
  });
}

const projectOf = (key) => String(key).trim().slice(0, String(key).trim().lastIndexOf('-'));

/** A Jira-era key (B10-<n>): the only kind of key BrowserStack's `issues` field is known to accept. */
function isJiraEraKey(value, profile) {
  return isIssueKey(value, profile) && projectOf(value) === jiraProject(profile);
}

/** An issue key from any project other than the legacy Jira one, i.e. an Argus key. */
function isArgusKey(value, profile) {
  return isIssueKey(value, profile) && projectOf(value) !== jiraProject(profile);
}

/**
 * Split `issues` values into what is sent and what is left out until A8.
 * @param {Array<string>} values  the values the caller would have sent before
 * @param {object|null} profile   the team profile (team.tryLoadTeam()), or null
 * @param {{ scope?: 'case'|'run' }} [opts]  A8 was checked on 27 Dec 2026 for TEST CASES: Test Management stores
 *   an Argus key in a case's `issues` (it types every key as a Jira issue). Runs and results were not checked, so
 *   with scope 'run' (the default) an Argus key is still left out there.
 * @returns {{ issues: string[], omitted: string[] }} `issues` keeps the original order and values
 */
function splitIssues(values, profile, { scope = 'run' } = {}) {
  const issues = [];
  const omitted = [];
  for (const v of values || []) (scope !== 'case' && isArgusKey(v, profile) ? omitted : issues).push(v);
  return { issues, omitted: [...new Set(omitted.map((k) => String(k).trim()))] };
}

/** The one line a script prints when it left keys out. '' when nothing was left out. */
function omittedNotice(omitted) {
  if (!omitted || !omitted.length) return '';
  return `BrowserStack "issues": left out ${omitted.join(', ')} (Argus key${omitted.length > 1 ? 's' : ''}). `
    + 'A8 confirmed it for test cases on 27 Dec 2026, not yet for runs and results; Jira-era keys are still sent.';
}

module.exports = { jiraProject, isIssueKey, isJiraEraKey, isArgusKey, splitIssues, omittedNotice };
