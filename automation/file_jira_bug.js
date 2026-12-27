'use strict';

/**
 * RETIRED 27 Dec 2026: Jira is no longer the tracker (Argus migration, decision D4).
 *
 * Every invocation refuses: --spec, --dry, --update, --verify or no arguments at all. It refuses before
 * loading credentials or opening any connection, and exits 3 so a script or workflow that still calls it
 * fails loudly instead of quietly filing nowhere.
 *
 * Where bugs go now: Argus, through `npm run file-bug` (automation/argus/file_bug.js). It applies the write
 * allowlist, attaches the evidence and reads the bug back before reporting success; the Argus connector's create
 * tool does none of that. `npm run argus-attach -- <KEY> <files…>` adds evidence to a bug that already exists.
 * The same standard still applies: grounding gate, operator voice, marked evidence (docs/ai/bug-reporting.md).
 *
 * The last working Jira filer, with its validation, voice and evidence rules, is kept in history for the
 * Argus port:  git show 086bb18:automation/file_jira_bug.js
 * Jira history (bugs filed before the cutover) is in JIRA-ARCHIVE-20261227/ and in each imported Argus
 * item's Jira block.
 */

const EXIT_RETIRED = 3;

const message = [
  'file_jira_bug.js is retired: Jira is no longer the tracker (27 Dec 2026). Nothing was sent.',
  '',
  'File the bug in Argus instead, with the Argus filer:',
  '  npm run file-bug -- --spec <bug.json> --dry    check the spec and see exactly what would be sent',
  '  npm run file-bug -- --spec <bug.json>          file it under the story, attach its evidence, read it back',
  'To add evidence to a bug that already exists:  npm run argus-attach -- <ARGUS-KEY> <files…> --dry',
  'Do not create bugs with the Argus connector: it skips the write allowlist and the read-back.',
  'The bug standard is unchanged: docs/ai/bug-reporting.md (grounding gate, operator voice, marked evidence).',
  'Old Jira bugs: JIRA-ARCHIVE-20261227/ and the Jira block of each imported Argus item.',
].join('\n');

process.stderr.write(message + '\n');
process.exitCode = EXIT_RETIRED;
