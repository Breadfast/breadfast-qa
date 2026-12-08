'use strict';

/**
 * B10-57764 — write the BrowserStack TC-xxxx ids beside the approved test cases.
 *
 * The map must exist BEFORE automation: `automation-gen` binds each Java test to its case with
 * @TmsLink("TC-xxxx"), so an unmapped suite cannot report results back to TMS.
 *
 * Reads the approved `testcases/testcases.csv` and writes a COPY, `testcases/testcases.with-tc-ids.csv`,
 * with the id in the "Test Case ID" column of each case's FIRST row (step rows stay blank).
 * The approved CSV is never written: it is the file `approve … testcases` snapshotted, and editing it
 * in place made `complete-check` report drift and the upload/reconcile approval checks refuse the suite
 * (README "Do not fill Test Case ID in testcases.csv"; §10.3 says the column is blank on import).
 * Idempotent: re-running rewrites the same copy.
 *
 * Exit codes: 0 every case got an id · 1 a case has no id, or an input is missing.
 *
 * Usage: node automation/browserstack/write_tc_ids.js --story-dir B10-xxxxx
 */

const fs = require('fs');
const path = require('path');
const { parseCsv, COLUMNS } = require('../../qa-workflow/lib/testcases/parse.js');

// Promoted 2026-08-10 out of a story folder — the story directory is an argument now, so this
// tool lives once under automation/ and works for any story.
//   node automation/browserstack/write_tc_ids.js --story-dir B10-xxxxx
const argOf = (n, d) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d; };
const STORY_DIR = path.resolve(argOf('--story-dir', process.cwd()));

const CSV = path.join(STORY_DIR, 'testcases', 'testcases.csv');
const OUT = path.join(STORY_DIR, 'testcases', 'testcases.with-tc-ids.csv');
const MAP = path.join(STORY_DIR, 'automation', 'tc-map.json');

// ask-never-block: name the missing input and where it comes from, rather than an ENOENT stack.
for (const [label, p, hint] of [
  ['the TC-id map', MAP, 'produced by automation/browserstack/upload_browserstack.js — run the upload first'],
  ['the approved test cases', CSV, 'the story\'s approved testcases/testcases.csv'],
]) {
  if (!fs.existsSync(p)) {
    console.error(`write_tc_ids: cannot find ${label}:\n  ${p}\n  -> ${hint}`);
    console.error(`  (story dir resolved from --story-dir; currently "${STORY_DIR}")`);
    process.exit(1);
  }
}

const map = new Map(JSON.parse(fs.readFileSync(MAP, 'utf8')).filter((m) => m.id).map((m) => [m.title.trim(), m.id]));
const approvedBefore = fs.readFileSync(CSV);
const rows = parseCsv(approvedBefore.toString('utf8')).filter((r) => r.length && r.some((f) => f !== ''));

const iId = COLUMNS.indexOf('Test Case ID');
const iTitle = COLUMNS.indexOf('Title');

let set = 0, missing = [];
for (let i = 1; i < rows.length; i++) {
  const title = String(rows[i][iTitle] || '').trim();
  if (!title) continue;                       // continuation (step) row
  const id = map.get(title);
  if (!id) { missing.push(title); continue; }
  rows[i][iId] = id;
  set++;
}

const esc = (v) => {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
fs.writeFileSync(OUT, rows.map((r) => r.map(esc).join(',')).join('\n') + '\n', 'utf8');

console.log(`wrote ${set} TC ids into ${OUT}`);
if (missing.length) console.log('NO ID FOR:\n  ' + missing.join('\n  '));

// read back and prove it — the copy carries the ids, the approved CSV is byte-identical
const check = parseCsv(fs.readFileSync(OUT, 'utf8'));
const ids = check.slice(1).filter((r) => String(r[iTitle] || '').trim()).map((r) => r[iId]);
console.log(`verified: ${ids.filter(Boolean).length}/${ids.length} case rows carry an id`);
console.log('ids:', ids.join(' '));
if (!fs.readFileSync(CSV).equals(approvedBefore)) {
  console.error(`write_tc_ids: ${CSV} changed while this ran — it must stay as approved`);
  process.exitCode = 1;
}
if (missing.length || ids.some((id) => !id)) {
  console.error(`write_tc_ids: ${missing.length || ids.filter((id) => !id).length} case(s) have no TC id — @TmsLink cannot bind them`);
  process.exitCode = 1;
}
