#!/usr/bin/env node
'use strict';
/**
 * Build the committed Jira → Argus key map (decision D12, 27 Dec 2026).
 *
 * The local archive (JIRA-ARCHIVE-20261227/, gitignored, never shared) holds the sweep's mapping plus
 * the Jira records themselves. Teammates do not have it. This script derives a KEYS-ONLY copy of the
 * mapping that is safe to commit: Jira key → Argus key, numeric id, kind, and the NAMES of the areas
 * the Argus copy lacks. No titles, no text, no people, no file names.
 *
 * The errata and the re-check are applied the same way the history reader applies them:
 *   sweep/mapping.json  ← sweep/validation-*.json (restricted flags, over-claimed PRD gaps)
 *                       ← sweep/recheck-*.json   (later results win)
 *
 * Usage
 *   node automation/tracker/build_key_map.js            write automation/tracker/jira-argus-keys.json
 *   node automation/tracker/build_key_map.js --check    exit 1 if the committed file differs from a rebuild
 *   QA_JIRA_ARCHIVE=<dir> overrides the archive location.
 *
 * The archive and its mapping are only read, never written.
 */

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const OUT = path.join(__dirname, 'jira-argus-keys.json');
const SCHEMA = 'jira-argus-keys/1';
const JIRA_KEY = /^[A-Z][A-Z0-9]+-[0-9]+$/;
const ARGUS_REF = /^(?:[A-Z][A-Z0-9]{0,9}-[0-9]+|PRD [0-9]+)$/;
const AREA = /^[a-zA-Z/]+$/;
const RESULTS = new Set(['matched-issue', 'matched-prd', 'not-in-argus', 'no-record-returned']);

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function build(archiveDir) {
  const sweep = path.join(archiveDir, 'sweep');
  const mapping = readJson(path.join(sweep, 'mapping.json'));
  if (!mapping) throw new Error(`no sweep mapping at ${path.join(sweep, 'mapping.json')}; set QA_JIRA_ARCHIVE`);
  const manifest = readJson(path.join(sweep, 'manifest.json')) || { entries: [] };
  const entries = Object.fromEntries((manifest.entries || []).map((e) => [e.sourceKey, e]));
  const files = fs.readdirSync(sweep).sort();
  const restricted = {}; const overClaimed = {}; const recheck = {}; const applied = [];
  for (const f of files.filter((n) => /^validation-.*\.json$/.test(n))) {
    const v = readJson(path.join(sweep, f)); if (!v || !v.issues) continue;
    applied.push(f);
    for (const c of (v.issues.restrictedNotMarkedInMapping || {}).correction || []) restricted[c.sourceKey] = true;
    for (const c of (v.issues.prdGapsOverClaimed || {}).correction || []) overClaimed[c.sourceKey] = new Set(c.overClaimed || []);
  }
  for (const f of files.filter((n) => /^recheck-.*\.json$/.test(n))) {
    const v = readJson(path.join(sweep, f)); if (!v) continue;
    applied.push(f);
    for (const r of v.results || []) recheck[r.jiraKey] = r;
  }

  const one = (jiraKey, m, { related = false } = {}) => {
    if (!JIRA_KEY.test(jiraKey)) throw new Error(`not a Jira key: ${jiraKey}`);
    if (!RESULTS.has(m.result)) throw new Error(`${jiraKey}: unknown result ${m.result}`);
    const out = { result: m.result };
    if (related && m.relation) out.relation = String(m.relation);
    if (m.result === 'matched-issue' || m.result === 'matched-prd') {
      if (!ARGUS_REF.test(String(m.argusKey))) throw new Error(`${jiraKey}: bad Argus key ${m.argusKey}`);
      out.argus = m.argusKey;
      out.id = Number.isInteger(m.argusId) ? m.argusId : null;
      out.kind = m.kind || (m.result === 'matched-prd' ? 'prd' : 'issue');
      if (!related) {
        const over = overClaimed[jiraKey] || new Set();
        let gaps = ((entries[jiraKey] && entries[jiraKey].completeness && entries[jiraKey].completeness.missing) || [])
          .map((x) => x.area).filter((a) => !over.has(a));
        let isRestricted = !!restricted[jiraKey];
        const r = recheck[jiraKey];
        if (r) {
          if (r.result === 'still-restricted') isRestricted = true;
          else {
            isRestricted = false;
            if (Number.isInteger(r.argusId)) out.id = r.argusId;
            gaps = r.result === 'complete' ? [] : (r.gaps || []).map((g) => String(g).split(':')[0]);
          }
        }
        for (const a of gaps) if (!AREA.test(a)) throw new Error(`${jiraKey}: unexpected area name ${a}`);
        out.gaps = [...new Set(gaps)].sort();
        if (isRestricted) out.restricted = true;
      }
    }
    return out;
  };

  const keys = {};
  for (const k of Object.keys(mapping.keys || {}).sort()) keys[k] = one(k, mapping.keys[k]);
  const relatedKeys = {};
  for (const k of Object.keys(mapping.relatedKeys || {}).sort()) {
    if (keys[k]) continue;
    relatedKeys[k] = one(k, mapping.relatedKeys[k], { related: true });
  }
  const unverifiedCandidates = {};
  for (const [k, c] of Object.entries(mapping.unverifiedCandidates || {}).sort()) {
    if (!JIRA_KEY.test(k) || !ARGUS_REF.test(String(c.candidate))) throw new Error(`bad candidate ${k} → ${c.candidate}`);
    unverifiedCandidates[k] = { candidate: c.candidate, status: 'UNVERIFIED' };
  }
  return {
    schema: SCHEMA,
    source: `local archive sweep of 27 Dec 2026 (mapping generated ${mapping.generatedAt || 'unknown'}), with ${applied.join(', ') || 'no errata'}`,
    note: 'Keys and ids only (decision D12): Jira key → Argus key, numeric id, kind, and the names of the areas the '
      + 'Argus copy lacks. Never a title, text or person. An unverified candidate is NOT a mapping. '
      + 'Resolve keys with `npm run tracker -- history <JIRA-KEY>`; rebuild with automation/tracker/build_key_map.js.',
    keys,
    relatedKeys,
    unverifiedCandidates,
  };
}

const stable = (o) => JSON.stringify(o, null, 2) + '\n';

if (require.main === module) {
  const archiveDir = process.env.QA_JIRA_ARCHIVE || path.join(REPO, 'JIRA-ARCHIVE-20261227');
  let map;
  try { map = build(archiveDir); } catch (e) { console.error(`build_key_map: ${e.message}`); process.exit(2); }
  const text = stable(map);
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text;
    console.log(same ? 'jira-argus-keys.json matches the archive' : 'jira-argus-keys.json is out of date: rebuild it');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(OUT, text);
  const n = Object.keys(map.keys).length; const r = Object.keys(map.relatedKeys).length;
  console.log(`wrote ${path.relative(REPO, OUT)}: ${n} keys, ${r} related keys, ${Object.keys(map.unverifiedCandidates).length} unverified candidates`);
}

module.exports = { build, SCHEMA, OUT };
