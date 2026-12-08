'use strict';
/**
 * write_tc_ids.js must NEVER rewrite the approved testcases.csv. It used to write the TC ids into
 * that file in place, which changed the bytes `approve … testcases` snapshotted, so `complete-check`
 * reported drift and the upload/reconcile approval checks refused the suite. Eleven stories carry a
 * hand-made testcases.with-tc-ids.csv because of it.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { COLUMNS, parseCsv } = require('../qa-workflow/lib/testcases/parse.js');

const SCRIPT = path.join(__dirname, 'browserstack', 'write_tc_ids.js');

function row(fields) { return COLUMNS.map((c) => fields[c] || '').join(','); }
function story(mapEntries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcids-'));
  fs.mkdirSync(path.join(dir, 'testcases'));
  fs.mkdirSync(path.join(dir, 'automation'));
  const csv = [
    COLUMNS.join(','),
    row({ Title: 'Verify case one', Steps: 'open', 'Expected Result': 'opens' }),
    row({ Steps: 'close', 'Expected Result': 'closes' }),
    row({ Title: 'Verify case two', Steps: 'tap', 'Expected Result': 'taps' }),
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'testcases', 'testcases.csv'), csv);
  fs.writeFileSync(path.join(dir, 'automation', 'tc-map.json'), JSON.stringify(mapEntries));
  return { dir, csv };
}
const run = (dir) => spawnSync(process.execPath, [SCRIPT, '--story-dir', dir], { encoding: 'utf8' });

test('writes the ids to testcases.with-tc-ids.csv and leaves the approved CSV byte-identical', () => {
  const { dir, csv } = story([{ title: 'Verify case one', id: 'TC-1' }, { title: 'Verify case two', id: 'TC-2' }]);
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'testcases', 'testcases.csv'), 'utf8'), csv);
  const out = parseCsv(fs.readFileSync(path.join(dir, 'testcases', 'testcases.with-tc-ids.csv'), 'utf8'));
  const iId = COLUMNS.indexOf('Test Case ID');
  assert.deepEqual(out.slice(1).filter((x) => x.length > 1).map((x) => x[iId]), ['TC-1', '', 'TC-2']);
});

test('a case with no TC id exits 1 instead of reporting success', () => {
  const { dir } = story([{ title: 'Verify case one', id: 'TC-1' }]);
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /NO ID FOR:\s+Verify case two/);
  assert.match(r.stderr, /1 case\(s\) have no TC id/);
});
