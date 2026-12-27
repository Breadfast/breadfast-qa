#!/usr/bin/env node
'use strict';
/**
 * Tracker contract on the command line (D4 phase 3). What skills run instead of calling Argus or Jira tools.
 *
 *   npm run tracker -- whoami
 *   npm run tracker -- snapshot BS-31 [--out <storyDir>/requirements-analysis/story-snapshot.json]
 *   npm run tracker -- history B10-63515 [--people] [--offline]
 *   npm run tracker -- where B10-57635          (live lookup through Argus's own Jira connection)
 *
 * JSON goes to stdout (or --out); one summary line goes to stderr. Exit 0 = answered (a history status such
 * as "unresolved" is an answer, not a failure); 1 = Argus or file error; 2 = bad arguments.
 * Never prints the API key. History results drop people fields unless --people.
 */
const fs = require('fs');
const path = require('path');
const { createTracker } = require('./index');

const USAGE = 'usage: tracker <whoami | snapshot <ARGUS-KEY> [--out <file>] | history <JIRA-KEY> [--people] [--offline] | where <JIRA-KEY>>';

async function main(argv) {
  const [cmd, arg] = argv.filter((a) => !a.startsWith('--'));
  const flag = (f) => argv.includes(f);
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 ? argv[outIdx + 1] : null;
  if (!cmd || (cmd !== 'whoami' && !arg)) { process.stderr.write(USAGE + '\n'); return 2; }
  const tracker = createTracker({ includePeople: flag('--people'), offline: flag('--offline') });
  let result;
  let summary;
  if (cmd === 'whoami') { result = await tracker.whoami(); summary = 'Argus key accepted'; }
  else if (cmd === 'snapshot') {
    result = await tracker.snapshot(arg);
    summary = `${result.ref.key} · ${result.state ? result.state.name : 'state ?'} · ${result.comments.length} comment(s) · AC sources: ${result.ac.sources.map((s) => s.kind).join(', ') || 'none'}`
      + (result.jira ? ` · imported from ${result.jira.key} (history: ${result.jira.historyStatus})` : '');
  } else if (cmd === 'history') {
    result = await tracker.history(arg);
    summary = `${result.jiraKey} · ${result.status}${result.argus ? ` · now ${result.argus.key}` : ''}`
      + (result.completeness.filledFromArchive.length ? ` · from archive: ${result.completeness.filledFromArchive.join(', ')}` : '')
      + (result.completeness.missing.length ? ` · MISSING: ${result.completeness.missing.join(', ')}` : '');
  } else if (cmd === 'where') {
    result = await tracker.whereIs(arg, { resolveId: true });
    summary = `${result.jiraKey} · ${result.status}${result.argusKey ? ` · ${result.argusKey}` : ''}${result.prdId ? ` · PRD ${result.prdId}` : ''}`;
  } else { process.stderr.write(USAGE + '\n'); return 2; }
  const json = JSON.stringify(result, null, 1);
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, json + '\n'); JSON.parse(fs.readFileSync(out, 'utf8')); summary += ` · written to ${out}`; }
  else process.stdout.write(json + '\n');
  process.stderr.write(summary + '\n');
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; })
    .catch((e) => { process.stderr.write(`tracker: ${e.code ? e.code + ': ' : ''}${e.message}\n`); process.exitCode = 1; });
}

module.exports = { main };
