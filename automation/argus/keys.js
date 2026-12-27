'use strict';
/**
 * Argus and Jira key parsing, shared by every Argus module.
 *
 * Argus keys: "<PROJECT>-<n>" (BS-31, MA-9, CMS-12), or "<team>.<PROJECT>-<n>" when two teams share a
 * project key. A project key is upper-case letters and digits starting with a letter, up to 10 characters
 * (Argus's own rule, ^[A-Z][A-Z0-9]{0,9}$).
 * Jira keys (history only, Jira is retired): "<PROJECT>-<n>", e.g. B10-63515.
 */

/** "BS-414" or "breadfast.BS-414" -> { team, projectRef, project, seq, label }. Null when it is not an issue key. */
function parseIssueRef(ref) {
  const m = /^(?:([A-Za-z0-9_-]+)\.)?([A-Z][A-Z0-9]{0,9})-(\d+)$/.exec(String(ref || '').trim());
  if (!m) return null;
  const [, team, key, n] = m;
  return { team: team || null, projectRef: team ? `${team}.${key}` : key, project: key, seq: Number(n), label: `${key}-${n}` };
}

/** True for a Jira-shaped key (B10-63515). Says nothing about whether the issue exists. */
const isJiraKey = (k) => /^[A-Z][A-Z0-9]+-\d+$/.test(String(k || ''));

module.exports = { parseIssueRef, isJiraKey };
