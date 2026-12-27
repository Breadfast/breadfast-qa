#!/usr/bin/env node
// PreToolUse hook (D4, 27 Dec 2026): Jira and Confluence are retired. Argus is the tracker; specs and PRDs
// live in Argus docs or Google Docs. No active workflow may call Atlassian.
//
// Blocks, before the tool runs:
//   - every Atlassian MCP tool, on any server name (Jira and Confluence, reads and writes alike);
//   - Bash commands that make a network call to atlassian.net (curl, wget, fetch, node -e, python -c…).
// Allowed: everything else, including Bash that only mentions atlassian.net as text (grep, sed).
//
// Exit 2 blocks the call; the reason on stderr is shown to Claude. Anything unparseable is allowed (exit 0),
// so a malformed event can never freeze a session. Jira history lives in JIRA-ARCHIVE-20261227/ and in Argus.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REASON = 'Jira and Confluence are retired (27 Dec 2026): the tracker is Argus, and specs/PRDs live in Argus docs '
  + 'or Google Docs (read them with the Google Drive connector). Use the Argus workflow (Argus connector, `npm run argus-attach`, '
  + 'and the tracker contract as it lands). Jira history is in JIRA-ARCHIVE-20261227/ and in each imported Argus item\'s '
  + 'Jira block. This call was blocked by scripts/hooks/block-atlassian.mjs.';

const NETWORK = /\b(curl|wget|httpie|xh|axios|urllib|Invoke-WebRequest|Invoke-RestMethod)\b|\bhttp\s+(get|post|put|patch|delete)\b|fetch\s*\(|requests\.|\bnode\s+(-e|--eval|-p)\b|\bpython3?\s+-c\b|\b(deno|bun)\s+(run|eval|-e)\b/i;

/** The decision for one PreToolUse event: null = allow, otherwise the reason to block. */
export function decide(event) {
  const name = String((event && event.tool_name) || '');
  const input = (event && event.tool_input) || {};
  if (name.startsWith('mcp__') && /atlassian/i.test(name)) return REASON;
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
