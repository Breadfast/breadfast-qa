#!/usr/bin/env node
'use strict';
/**
 * Post a story's High Level Scenarios to Argus as a native checklist (D4 phase 4; replaces the Jira HLS comment).
 *
 *   npm run post-hls -- --story BS-31 --file <storyDir>/hls/hls.md --dry
 *   npm run post-hls -- --story BS-31 --file <storyDir>/hls/hls.md [--replace] [--max 20] [--allow-project <KEY>]
 *
 * The file holds the HLS and NOTHING ELSE (CLAUDE.md STEP 5; operator instruction 2026-08-10):
 *
 *   HLS || <Story Name>
 *   1- Verify …
 *   2- Verify …
 *
 * The first line becomes the checklist title; each numbered line one item (the number is dropped: the checklist
 * keeps the order). Any other text (a question, a note, a heading) is refused, so nothing but the HLS reaches
 * the tracker. More than --max scenarios (default 20, or QA_HLS_MAX) is refused.
 * Re-running with the same file changes nothing. A different HLS under the same title needs --replace, which edits
 * the checklist in place. Every run ends with a fresh read of the story; exit 0 only when the checklist matches.
 */
const fs = require('fs');

const TITLE = /^HLS\s*\|\|\s*\S/;
const ITEM = /^\s*(\d+)\s*[-.)]\s*(.+?)\s*$/;

/** Parse the HLS text. Returns { title, items, errors }. */
function parseHls(text, { max = Number(process.env.QA_HLS_MAX) || 20 } = {}) {
  const errors = [];
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  const body = lines.filter((l) => l.trim());
  const title = (body[0] || '').trim();
  if (!TITLE.test(title)) errors.push('the first line must be the title, "HLS || <Story Name>"');
  const items = []; let expectedN = 1;
  for (const l of body.slice(1)) {
    const m = ITEM.exec(l);
    if (!m) { errors.push(`not a scenario line (the HLS post holds the HLS and nothing else): "${l.trim().slice(0, 80)}"`); continue; }
    if (Number(m[1]) !== expectedN) errors.push(`scenario numbering jumps to ${m[1]} where ${expectedN} was expected`);
    expectedN = Number(m[1]) + 1;
    items.push(m[2]);
  }
  if (!items.length) errors.push('no scenarios found');
  if (items.length > max) errors.push(`${items.length} scenarios: the cap is ${max} (consolidate, or raise it with --max for this story)`);
  const seen = new Set();
  for (const i of items) { const k = i.toLowerCase(); if (seen.has(k)) errors.push(`duplicate scenario: "${i}"`); seen.add(k); }
  return { title, items, errors };
}

async function main(argv, deps = {}) {
  const arg = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
  const has = (f) => argv.includes(f);
  const story = arg('--story'); const file = arg('--file');
  if (!story || !file) { console.error('usage: post-hls --story <KEY> --file <hls.md> [--dry] [--replace] [--max N] [--allow-project <KEY>]'); return 2; }
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); return 2; }
  const max = arg('--max') ? Number(arg('--max')) : undefined;
  const hls = parseHls(text, max ? { max } : undefined);
  if (hls.errors.length) { console.log('Not posted. Fix the HLS file first:\n' + hls.errors.map((e) => `  - ${e}`).join('\n')); return 1; }
  const tracker = deps.tracker || require('../tracker').createTracker();
  const r = await tracker.postChecklist(story, { title: hls.title, items: hls.items }, { dry: has('--dry'), replace: has('--replace'), allowProject: arg('--allow-project') });
  if (r.dry) { console.log(`--dry: ${r.ref.key} · ${r.would.action} "${hls.title}" with ${hls.items.length} item(s); nothing sent.\n` + JSON.stringify(r.would, null, 2)); return 0; }
  if (r.unchanged) { console.log(`${r.ref.key} already has "${hls.title}" with these ${hls.items.length} items: nothing to do (read ${r.readBackAt}).`); return 0; }
  if (!r.ok) { console.log(`NOT VERIFIED on ${r.ref.key}:\n` + r.diff.map((d) => `  - ${d.field}: expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.actual)}`).join('\n')); return 1; }
  console.log(`Verified: "${hls.title}" (${hls.items.length} item(s), ${r.action}) read back on ${r.ref.key} → ${r.ref.url}`);
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; })
    .catch((e) => { console.error(`post-hls: ${e.code ? e.code + ': ' : ''}${e.message}`); process.exitCode = 1; });
}

module.exports = { parseHls, main };
