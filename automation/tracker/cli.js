#!/usr/bin/env node
'use strict';
/**
 * Tracker contract on the command line (D4). What skills run instead of calling Argus or Jira tools.
 *
 *   npm run tracker -- whoami
 *   npm run tracker -- snapshot BS-31 [--out <storyDir>/requirements-analysis/story-snapshot.json] [--doc-text <file> | --keep-doc-text]
 *   npm run tracker -- snapshot "PRD 233" …     (a Jira-era story Argus imported as a PRD)
 *   npm run tracker -- attachments BS-31 --out <storyDir>/requirements-analysis/attachments [--no-prd] [--max-mb 100]
 *   npm run tracker -- children BS-31 [--type Bug] [--open]
 *   npm run tracker -- search "<text>" --project BS [--limit 20]
 *   npm run tracker -- remove-attachment BS-1500 <filename> [--id <attachmentId>] [--dry]   (cannot be undone)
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
 *
 * --doc-text <file>: the text of the story's external spec (a Google Doc), read by the agent with the Google Drive
 * connector and saved to a file; it is recorded with the read time and becomes part of the story's hash.
 * --keep-doc-text: carry the text recorded in the existing --out file over to the new snapshot (same link only),
 * marked as carried over. Without either, only the link is recorded and hashed.
 */
const fs = require('fs');
const path = require('path');
const { createTracker } = require('./index');

const USAGE = 'usage: tracker <whoami | snapshot <ARGUS-KEY|"PRD n"> [--out <file>] [--doc-text <file> | --keep-doc-text] | history <JIRA-KEY> [--people] [--offline]\n'
  + '               | where <JIRA-KEY> | children <KEY> [--type Bug] [--open] | search <text> --project <KEY> [--limit n]\n'
  + '               | attachments <ARGUS-KEY|"PRD n"> --out <dir> [--no-prd] [--max-mb n]\n'
  + '               | comment <ARGUS-KEY> --file <body.md> [--dry] | set-parent <ARGUS-KEY> <STORY-KEY> [--dry]\n'
  + '               | remove-attachment <ARGUS-KEY> <filename> [--id <attachmentId>] [--dry]>   [--allow-project <KEY>]';
const VALUE_FLAGS = new Set(['--out', '--file', '--allow-project', '--doc-text', '--type', '--project', '--limit', '--id', '--max-mb']);

/** The doc text to record: a fresh read handed in as a file, or the text already recorded in the --out file. */
function docTextFrom(val, flags, out) {
  if (val['--doc-text']) {
    const text = fs.readFileSync(val['--doc-text'], 'utf8');
    if (!text.trim()) throw Object.assign(new Error(`${val['--doc-text']} is empty`), { code: 'INVALID' });
    return { text, readAt: new Date().toISOString(), readWith: 'google-drive' };
  }
  if (flags.has('--keep-doc-text') && out && fs.existsSync(out)) {
    const old = JSON.parse(fs.readFileSync(out, 'utf8'));
    const src = ((old.ac && old.ac.sources) || []).find((x) => x.kind === 'prdDocLink' && x.text);
    if (src) return { text: src.text, readAt: src.readAt, readWith: src.readWith, carriedOver: true, url: src.url };
  }
  return null;
}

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
    const docText = docTextFrom(val, flags, out);
    result = await tracker.snapshot(arg, { docText });
    const link = result.ac.sources.find((x) => x.kind === 'prdDocLink');
    if (docText && docText.carriedOver && link && link.url !== docText.url) {
      link.text = undefined; link.readAt = undefined; link.note = 'The spec link changed since the text was recorded, so the old text was NOT carried over: read the new doc with the Google Drive connector.';
      result.hash = require('./snapshot').snapshotHash(result);
    }
    summary = `${result.ref.key} · ${result.state ? result.state.name : 'state ?'} · ${result.comments.length} comment(s) · AC sources: ${result.ac.sources.map((s) => s.kind).join(', ') || 'none'}`
      + (result.jira ? ` · imported from ${result.jira.key} (history: ${result.jira.historyStatus})` : '')
      + (link ? (link.text ? ` · external spec text recorded (read ${link.readAt}${docText && docText.carriedOver ? ', carried over' : ''})`
        : link.access === 'unavailable' ? ` · SPEC INACCESSIBLE: the PRD spec is a ${link.linkType} page (retired, blocked); record it as a missing requirement source`
          : ' · EXTERNAL SPEC NOT RECORDED: read it with the Google Drive connector (download_file_content, text/markdown) and pass --doc-text') : '')
      + (result.discovered ? ` · links: ${result.discovered.figma.length} Figma, ${result.discovered.docs.length} doc` : '')
      + (result.attachments.length || (result.prd && result.prd.attachments && result.prd.attachments.length) ? ' · has attachments: run `tracker attachments`' : '');
  } else if (cmd === 'attachments') {
    if (!out) { process.stderr.write(USAGE + '\n'); return 2; }
    result = await tracker.attachments(arg, { outDir: out, includePrd: !flags.has('--no-prd'), ...(val['--max-mb'] ? { maxBytes: Number(val['--max-mb']) * 1024 * 1024 } : {}) });
    const m = result.summary;
    summary = `${result.key} · ${m.total} attachment(s) (${result.owners.map((o) => `${o.key}: ${o.attachments}`).join(', ')}) · retrieved ${m.retrieved}`
      + ` · text read ${m.textExtracted} · LOOK AT ${m.needsVisualReview} (images/videos/scanned PDFs)`
      + (m.unreadable ? ` · UNREADABLE ${m.unreadable}` : '') + (m.notRetrieved ? ` · NOT RETRIEVED ${m.notRetrieved}` : '')
      + ` · manifest ${path.join(out, 'manifest.json')}`;
    if (m.notRetrieved) code = 1;
    process.stderr.write(summary + '\n');
    return code;
  } else if (cmd === 'children') {
    result = await tracker.children(arg, { open: flags.has('--open'), type: val['--type'] || null });
    summary = `${result.ref.key} · ${result.children.length} sub-item(s)${val['--type'] ? ` of type ${val['--type']}` : ''}${flags.has('--open') ? ' not closed (check the column names: Bug Deferred, Known issue and the like are still listed)' : ''}`;
  } else if (cmd === 'search') {
    if (!val['--project']) { process.stderr.write(USAGE + '\n'); return 2; }
    result = await tracker.search(arg, { project: val['--project'], limit: val['--limit'] ? Number(val['--limit']) : 20 });
    summary = `${result.length} result(s) in ${val['--project']} for "${arg}" (an empty answer is not proof that nothing exists)`;
  } else if (cmd === 'remove-attachment') {
    if (!arg2 && !val['--id']) { process.stderr.write(USAGE + '\n'); return 2; }
    result = await tracker.removeAttachment(arg, arg2 || null, { id: val['--id'] || null, ...writeOpts });
    summary = result.dry ? `${result.ref.key} · --dry: would delete ${result.would.filename}` : `${result.ref.key} · ${result.removed.filename} ${result.ok ? 'removed, verified by a fresh read' : 'NOT VERIFIED as removed'}`;
    if (!result.ok) code = 1;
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
