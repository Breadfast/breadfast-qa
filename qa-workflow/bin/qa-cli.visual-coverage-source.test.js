'use strict';
/**
 * Where the VISUAL-COVERAGE gate gets its frame list.
 *
 * The figma-analysis skill and testing-process.md write the capture spec at
 * figma-analysis/frames/spec.json (capture_frames.js reads it from there), but the gate read only
 * figma-analysis/capture-spec.json. A story that followed the documented path was therefore
 * "skipped — no design frames were exported" with its frames on disk, and complete-check passed.
 * The gate now reads capture-spec.json, then frames/spec.json, then the exported `<frame>_2x.png` files.
 *
 * Kept apart from qa-cli.visual-coverage.test.js so the two suites can grow without editing each other.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

// Hermetic: pin the QA team so these tests never depend on the developer's QA_TEAM or credentials.local.js.
process.env.QA_TEAM = 'card-core';

const CLI = path.join(__dirname, 'qa-cli.js');
const run = (args, input) => execFileSync(process.execPath, [CLI, ...args],
  { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], input: input || '' });
const runFail = (args) => {
  const cp = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { code: cp.status, out: String(cp.stdout || ''), err: String(cp.stderr || '') };
};

/** A story with frames exported under figma-analysis/, declared by whichever sources are given. */
function story({ captureSpec, frameSpec, pngs, coverage } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-src-'));
  run(['init', dir, 'B10-58669']);
  run(['fingerprint-jira', dir],
    JSON.stringify({ updated: '2026-09-07T00:00:00Z', summary: 's', description: 'd', ac: 'a', comments: [] }));
  const fa = path.join(dir, 'figma-analysis');
  fs.mkdirSync(path.join(fa, 'frames', 'export'), { recursive: true });
  if (captureSpec) fs.writeFileSync(path.join(fa, 'capture-spec.json'), JSON.stringify({ fileKey: 'k', frames: captureSpec }));
  if (frameSpec) fs.writeFileSync(path.join(fa, 'frames', 'spec.json'), JSON.stringify({ fileKey: 'k', frames: frameSpec }));
  for (const p of pngs || []) fs.writeFileSync(path.join(fa, 'frames', 'export', p), 'png');
  if (coverage) fs.writeFileSync(path.join(fa, 'frame-coverage.json'), JSON.stringify(coverage));
  return dir;
}
const TWO = [{ node: '1:1', name: 'f01_default' }, { node: '1:2', name: 'f02_picker_open' }];

test('frames declared only in figma-analysis/frames/spec.json are gated, not skipped', () => {
  const r = runFail(['visual-coverage', story({ frameSpec: TWO })]);
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(r.out, /skipped/);
  assert.match(r.err, /no-frame-coverage/);
  assert.match(r.err, /figma-analysis\/frames\/spec\.json/);
});

test('exported PNGs with no spec at all are gated by their file names', () => {
  const dir = story({
    pngs: ['f01_default_2x.png', 'f02_picker_open_2x.png', 'MANIFEST.json'],
    coverage: { frames: [{ frame: 'f01_default', compared: true, comparedVia: 'manual:a01' }] },
  });
  const r = runFail(['visual-coverage', dir]);
  assert.equal(r.code, 1);
  assert.match(r.err, /uncovered-frame/);
  assert.match(r.err, /f02_picker_open/);
});

test('capture-spec.json still wins when both specs exist', () => {
  const dir = story({
    captureSpec: TWO,
    frameSpec: [{ node: '9:9', name: 'f09_other' }],
    coverage: { frames: [
      { frame: 'f01_default', compared: true, comparedVia: 'manual:a01' },
      { frame: 'f02_picker_open', compared: false, reason: 'r' },
    ] },
  });
  const r = runFail(['visual-coverage', dir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /"frameSource": "figma-analysis\/capture-spec\.json"/);
});

test('no spec and no exported PNG is still a skip: nothing was exported', () => {
  const r = runFail(['visual-coverage', story()]);
  assert.equal(r.code, 0);
  assert.match(r.out, /skipped/);
});

test('complete-check FAILS for a story whose frames sit only at the documented spec path', () => {
  const r = runFail(['complete-check', story({ frameSpec: [{ node: '1:1', name: 'f01_default' }] }), '--expect', 'visual-findings']);
  assert.equal(r.code, 1);
  assert.match(r.err, /visual-coverage/);
});
