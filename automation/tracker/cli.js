#!/usr/bin/env node
'use strict';
/**
 * Tracker contract on the command line (D4). What skills run instead of calling Argus or Jira tools.
 *
 *   npm run tracker -- whoami
 *   npm run tracker -- snapshot BS-31 [--out <storyDir>/requirements-analysis/story-snapshot.json]
 *   npm run tracker -- history B10-63515 [--people] [--offline]
 *   npm run tracker -- where B10-57635          (live lookup through Argus's own Jira connection)
 *   npm run tracker -- comment BS-31 --file <body.md> [--dry] [--allow-project <KEY>]
 *   npm run tracker -- set-parent BS-1500 BS-31 [--dry] [--allow-project <KEY>]
 *
 * JSON goes to stdout (or --out); one summary line goes to stderr. Exit 0 = answered, or a write verified by a
 * fresh read (a history status such as "unresolved" is an answer, not a failure); 1 = Argus or file error, a
 * refused write (allowlist, conflict) or a write that did not read back; 2 = bad arguments.
 * Never prints the API key. History results drop people fields unless --people.
 * Bugs: npm run file-bug. HLS: npm run post-hls. Evidence: npm run argus-attach.
 */
const fs = require('fs');
const path = require('path');
const { createTracker } = require('./index');

const USAGE = 'usage: tracker <whoami | snapshot <ARGUS-KEY> [--out <file>] | history <JIRA-KEY> [--people] [--offline] | where <JIRA-KEY>\n'
  + '               | comment <ARGUS-KEY> --file <body.md> [--dry] | set-parent <ARGUS-KEY> <STORY-KEY> [--dry]>   [--allow-project <KEY>]';
const VALUE_FLAGS = new Set(['--out', '--file', '--allow-project']);

function parse(argv) {
  const pos = []; const val = {}; const flags = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_FLAGS.has(a)) { val[a] = argv[++i]; continue; }
    if (a.startsWith('--')) { flags.add(a); continue; }
    pos.push(a);
  }
  return { pos, val, flags };
}

async function main(argv, deps = {}) {
  const { pos: [cmd, arg, arg2], val, flags } = parse(argv);
  const out = val['--out'] || null;
  if (!cmd || (cmd !== 'whoami' && !arg)) { process.stderr.write(USAGE + '\n'); return 2; }
  const tracker = deps.tracker || createTracker({ includePeople: flags.has('--people'), offline: flags.has('--offline') });
  const writeOpts = { dry: flags.has('--dry'), allowProject: val['--allow-project'] || null };
  let result;
  let summary;
  let code = 0;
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
  } else if (cmd === 'comment') {
    if (!val['--file']) { process.stderr.write(USAGE + '\n'); return 2; }
    let body;
    try { body = fs.readFileSync(val['--file'], 'utf8'); } catch (e) { process.stderr.write(`cannot read ${val['--file']}: ${e.message}\n`); return 2; }
    result = await tracker.addComment(arg, body, writeOpts);
    summary = result.dry ? `${result.ref.key} · --dry: comment not sent` : `${result.ref.key} · comment ${result.commentId} · ${result.ok ? 'verified by a fresh read' : 'NOT VERIFIED'}`;
    if (!result.ok) code = 1;
  } else if (cmd === 'set-parent') {
    if (!arg2) { process.stderr.write(USAGE + '\n'); return 2; }
    result = await tracker.setParent(arg, arg2, writeOpts);
    summary = result.dry ? `${result.ref.key} · --dry: parent not changed` : `${result.ref.key} · parent ${arg2} · ${result.unchanged ? 'already set' : result.ok ? 'verified by a fresh read' : 'NOT VERIFIED'}`;
    if (!result.ok) code = 1;
  } else { process.stderr.write(USAGE + '\n'); return 2; }
  const json = JSON.stringify(result, null, 1);
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, json + '\n'); JSON.parse(fs.readFileSync(out, 'utf8')); summary += ` · written to ${out}`; }
  else process.stdout.write(json + '\n');
  process.stderr.write(summary + '\n');
  return code;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; })
    .catch((e) => { process.stderr.write(`tracker: ${e.code ? e.code + ': ' : ''}${e.message}\n`); process.exitCode = 1; });
}

module.exports = { main, parse };
