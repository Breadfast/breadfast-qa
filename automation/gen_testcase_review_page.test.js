'use strict';
/**
 * The review page names the story. An Argus story (D4) carries its title in the tracker snapshot
 * (requirements-analysis/story-snapshot.json); a Jira-era story has no snapshot and keeps using the
 * requirements.md heading exactly as before.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { COLUMNS } = require('../qa-workflow/lib/testcases/parse.js');

const SCRIPT = path.join(__dirname, 'gen_testcase_review_page.js');

function story(key, { snapshot, requirements } = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'review-page-')), key);
  fs.mkdirSync(path.join(dir, 'testcases'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'requirements-analysis'), { recursive: true });
  const row = (f) => COLUMNS.map((c) => f[c] || '').join(',');
  fs.writeFileSync(path.join(dir, 'testcases', 'testcases.csv'),
    [COLUMNS.join(','), row({ Title: 'Verify case one', Steps: 'open', 'Expected Result': 'opens' })].join('\n') + '\n');
  if (snapshot) fs.writeFileSync(path.join(dir, 'requirements-analysis', 'story-snapshot.json'), JSON.stringify(snapshot));
  if (requirements) fs.writeFileSync(path.join(dir, 'requirements-analysis', 'requirements.md'), requirements);
  return dir;
}

function heading(dir) {
  const r = spawnSync(process.execPath, [SCRIPT, '--story', dir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return (fs.readFileSync(path.join(dir, 'testcases', 'review-page.html'), 'utf8').match(/<h1>(.*?)<\/h1>/) || [])[1];
}

test('an Argus story takes its title from the tracker snapshot', () => {
  const dir = story('BS-31', {
    snapshot: { schema: 'story-snapshot/1', ref: { platform: 'argus', key: 'BS-31' }, title: 'Coupons at checkout' },
    requirements: '# Requirements Analysis — BS-31 · Something older\n',
  });
  assert.equal(heading(dir), 'BS-31 — Coupons at checkout');
});

test('no snapshot: the requirements.md heading is used, as before', () => {
  const dir = story('B10-61975', { requirements: '# Requirements Analysis — B10-61975 · Pay Home Notification Cards\n' });
  assert.equal(heading(dir), 'B10-61975 — Pay Home Notification Cards');
});

test('a snapshot without a title, or a file that is not a snapshot, falls back the same way', () => {
  const req = '# Requirements Analysis — BS-32 · From the heading\n';
  assert.equal(heading(story('BS-32', { snapshot: { schema: 'story-snapshot/1', title: '' }, requirements: req })), 'BS-32 — From the heading');
  assert.equal(heading(story('BS-32', { snapshot: { summary: 'a Jira issue' }, requirements: req })), 'BS-32 — From the heading');
});
