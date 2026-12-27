'use strict';

/**
 * RETIRED 27 Dec 2026: Jira is no longer the tracker (Argus migration, decision D4).
 *
 * Every invocation refuses: --spec, --dry, --update, --verify or no arguments at all. It refuses before
 * loading credentials or opening any connection, and exits 3 so a script or workflow that still calls it
 * fails loudly instead of quietly filing nowhere.
 *
 * Where bugs go now: Argus. Until the Argus bug filer lands (D4 phase 4), file through the Argus connector
 * and put the evidence on the issue with `npm run argus-attach -- <KEY> <files…>` (automation/argus/).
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
  'File the bug in Argus instead:',
  '  1. create it with the Argus connector in the story\'s project (the parent story\'s key, e.g. BS-31);',
  '  2. attach the evidence:  npm run argus-attach -- <ARGUS-KEY> <actual-*.png> <design-*.png> <F-0N-*.mp4> --dry',
  '     then again without --dry; it reads the files back and compares bytes before reporting success.',
  'The bug standard is unchanged: docs/ai/bug-reporting.md (grounding gate, operator voice, marked evidence).',
  'Old Jira bugs: JIRA-ARCHIVE-20261227/ and the Jira block of each imported Argus item.',
].join('\n');

process.stderr.write(message + '\n');
process.exitCode = EXIT_RETIRED;
