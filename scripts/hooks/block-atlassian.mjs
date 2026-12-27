#!/usr/bin/env node
// PreToolUse hook (D4, 27 Dec 2026): Jira is retired, so no active workflow may call it.
//
// Blocks, before the tool runs:
//   - every Atlassian MCP tool that reaches Jira (issues, JQL, worklogs, transitions, Jira projects/boards),
//     reads included — there is no Jira client any more;
//   - every Atlassian MCP write (create/edit/update/add/delete/transition/executeWrite/executeDestructive…),
//     Confluence included;
//   - the generic executeRead when it names a Jira operation, and Rovo search scoped to Jira;
//   - Bash commands that make a network call to atlassian.net (curl, wget, fetch, node -e, python -c…).
// Allowed: Confluence reads, account info, and Bash that only mentions atlassian.net as text (grep, sed).
//
// Exit 2 blocks the call; the reason on stderr is shown to Claude. Anything unparseable is allowed (exit 0),
// so a malformed event can never freeze a session. History lives in JIRA-ARCHIVE-20261227/ and in Argus.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REASON = 'Jira is retired (27 Dec 2026): the tracker is Argus. Use the Argus workflow (Argus connector, '
  + '`npm run argus-attach`, and the tracker contract as it lands). Jira history is in JIRA-ARCHIVE-20261227/ and '
  + 'in each imported Argus item\'s Jira block. This call was blocked by scripts/hooks/block-atlassian.mjs.';

const JIRA_OP = /jira|issue|worklog|transition|jql|sprint|board/i;
const WRITE_OP = /^(create|edit|update|add|delete|remove|move|set|transition|execute(Write|Destructive)|reply|resolve|upload|publish|watch|unwatch|link|assign)/i;
const NETWORK = /\b(curl|wget|httpie|xh|axios|urllib|Invoke-WebRequest|Invoke-RestMethod)\b|\bhttp\s+(get|post|put|patch|delete)\b|fetch\s*\(|requests\.|\bnode\s+(-e|--eval|-p)\b|\bpython3?\s+-c\b|\b(deno|bun)\s+(run|eval|-e)\b/i;

/** The decision for one PreToolUse event: null = allow, otherwise the reason to block. */
export function decide(event) {
  const name = String((event && event.tool_name) || '');
  const input = (event && event.tool_input) || {};
  if (name.startsWith('mcp__') && /atlassian/i.test(name)) {
    const op = name.split('__').pop();
    if (JIRA_OP.test(op) || WRITE_OP.test(op)) return REASON;
    if (/^executeRead$/i.test(op) && JIRA_OP.test(String(input.name || ''))) return REASON;
    if (/^search$/i.test(op) && /^jira$/i.test(String(input.targetApp || ''))) return REASON;
    return null;
  }
  if (name === 'Bash') {
    const cmd = String(input.command || '');
    if (/atlassian\.net/i.test(cmd) && NETWORK.test(cmd)) return REASON;
  }
  return null;
}

function main() {
  let event;
  try { event = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  const reason = decide(event);
  if (reason) { process.stderr.write(reason + '\n'); process.exit(2); }
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
