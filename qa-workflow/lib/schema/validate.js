'use strict';

/**
 * Zero-dependency validator for qa-state.json.
 * Mirrors the canonical JSON Schema: docs/ai/architecture/qa-state.schema.json.
 * Returns { valid:boolean, errors:Array<{path,message}> }.
 *
 * (The JSON Schema remains the formal spec; this runtime validator avoids an ajv
 * dependency so qa-workflow stays self-contained. Keep the two in sync.)
 */

const SHA256 = /^[a-f0-9]{64}$/;
const TICKET = /^[A-Z][A-Z0-9]+-[0-9]+$/;
const ARGUS_KEY = /^[A-Z][A-Z0-9]{0,9}-[0-9]+$/;
/** A story's Argus item: an issue key (BS-31) or a PRD ("PRD 233": a Jira-era story imported as a PRD). */
const ARGUS_PRD = /^PRD [0-9]+$/;
const KEY = /^[a-z][a-z0-9-]*$/;
const GEN = /^[a-z0-9-]+@[0-9]+\.[0-9]+$/;
const NODE = /^[0-9]+[:-][0-9]+$/;
const VER = /^[0-9]+\.[0-9]+$/;
const STATUS = ['complete', 'partial', 'missing', 'stale', 'modified'];
const CC_ID = /^[a-z0-9][a-z0-9-]*$/;
const CC_SOURCES = ['clarification', 'exploratory', 'test-design', 'testcase-review', 'reconciliation', 'figma-analysis', 'prerequisites', 'operator'];
const CC_KINDS = ['removes-ac-coverage', 'narrows-ac-coverage', 'removes-state', 'removes-route',
  'removes-visual-validation', 'visual-to-behavioural', 'automated-to-manual', 'merges-requirements',
  'declared-not-testable', 'other'];
const CC_STATUSES = ['proposed', 'approved', 'rejected'];
const FIELDS = ['summary', 'description', 'ac', 'comments', 'attachments', 'links'];
const TEAM_ID = /^[a-z0-9][a-z0-9-]*$/;
const SURFACES = ['web', 'mobile', 'backend'];

function validateQaState(s) {
  const errors = [];
  const err = (path, message) => errors.push({ path, message });
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

  if (!isObj(s)) { return { valid: false, errors: [{ path: '', message: 'root must be an object' }] }; }

  if (s.schemaVersion !== 1) err('schemaVersion', 'must be 1');
  if (typeof s.ticket !== 'string' || !TICKET.test(s.ticket)) err('ticket', 'must match ' + TICKET);
  if (s.updatedAt != null && typeof s.updatedAt !== 'string') err('updatedAt', 'must be a string date-time');
  if (s.generatedBy != null && !GEN.test(String(s.generatedBy))) err('generatedBy', 'must match <name>@<major.minor>');

  // sources
  if (!isObj(s.sources)) err('sources', 'required object');
  else {
    // The story source: sources.tracker (Argus, since D4) or the legacy sources.jira (Jira-era stories).
    const t = s.sources.tracker, j = s.sources.jira;
    if (t == null && j == null) err('sources', 'requires sources.tracker (or the legacy sources.jira)');
    for (const [name, src] of [['tracker', t], ['jira', j]]) {
      if (src == null) continue;
      if (!isObj(src)) { err(`sources.${name}`, 'must be an object'); continue; }
      if (typeof src.updated !== 'string') err(`sources.${name}.updated`, 'required date-time string');
      if (!SHA256.test(String(src.hash))) err(`sources.${name}.hash`, 'must be sha256');
      if (src.fieldsHashed != null && (!Array.isArray(src.fieldsHashed) || !src.fieldsHashed.every((f) => FIELDS.includes(f))))
        err(`sources.${name}.fieldsHashed`, 'must be a subset of ' + FIELDS.join('|'));
      if (name === 'tracker' && !['argus', 'jira'].includes(src.platform)) err('sources.tracker.platform', 'must be argus or jira');
    }
    const f = s.sources.figma;
    if (f != null) {
      if (!isObj(f)) err('sources.figma', 'must be an object');
      else {
        if (typeof f.fileKey !== 'string' || !f.fileKey) err('sources.figma.fileKey', 'required string');
        if (f.nodeIds != null && (!Array.isArray(f.nodeIds) || !f.nodeIds.every((n) => NODE.test(String(n)))))
          err('sources.figma.nodeIds', 'each must match ' + NODE);
        if (f.framesHash != null && !SHA256.test(String(f.framesHash)))
          err('sources.figma.framesHash', 'must be sha256 or null');
      }
    }
  }

  // tracker (optional, D4): where the story lives now, and the Jira key it was imported from
  if (s.tracker != null) {
    const tr = s.tracker;
    if (!isObj(tr)) err('tracker', 'must be an object');
    else {
      if (tr.platform !== 'argus') err('tracker.platform', 'must be argus');
      if (typeof tr.key !== 'string' || !(ARGUS_KEY.test(tr.key) || ARGUS_PRD.test(tr.key))) err('tracker.key', 'must be an Argus key (' + ARGUS_KEY + ') or "PRD <n>"');
      if (tr.kind != null && !['issue', 'prd'].includes(tr.kind)) err('tracker.kind', 'must be issue or prd');
      if (typeof tr.key === 'string' && tr.kind != null && (tr.kind === 'prd') !== ARGUS_PRD.test(tr.key)) err('tracker.kind', `${tr.kind} does not match the key ${tr.key}`);
      if (tr.id != null && !Number.isInteger(tr.id)) err('tracker.id', 'must be an integer or null');
      if (tr.importedFrom != null && !TICKET.test(String(tr.importedFrom))) err('tracker.importedFrom', 'must be a Jira key or null');
    }
  }
  // rebaselines (optional, D4): operator-attributed moves of a story's provenance from Jira to the tracker
  if (s.rebaselines != null) {
    if (!Array.isArray(s.rebaselines)) err('rebaselines', 'must be an array');
    else s.rebaselines.forEach((r, i) => {
      if (!isObj(r) || typeof r.by !== 'string' || !r.by) err(`rebaselines.${i}.by`, 'required string');
      if (!isObj(r) || typeof r.reason !== 'string' || !r.reason) err(`rebaselines.${i}.reason`, 'required string');
    });
  }

  // domains (optional)
  if (s.domains != null) {
    if (!isObj(s.domains)) err('domains', 'must be an object');
    else for (const [id, d] of Object.entries(s.domains)) {
      if (!KEY.test(id)) err(`domains.${id}`, 'domain id must match ' + KEY);
      if (!isObj(d) || !VER.test(String(d.version))) err(`domains.${id}.version`, 'required <major.minor>');
      if (d && d.checksum != null && !SHA256.test(String(d.checksum))) err(`domains.${id}.checksum`, 'must be sha256');
    }
  }

  // deferrals / approvals (optional) — operator decisions, always with a name attached
  if (s.deferrals != null) {
    if (!isObj(s.deferrals)) err('deferrals', 'must be an object');
    else for (const [key, d] of Object.entries(s.deferrals)) {
      if (!KEY.test(key)) err(`deferrals.${key}`, 'key must match ' + KEY);
      if (!isObj(d) || typeof d.approvedBy !== 'string' || !d.approvedBy) err(`deferrals.${key}.approvedBy`, 'required string');
      if (!isObj(d) || typeof d.reason !== 'string' || !d.reason) err(`deferrals.${key}.reason`, 'required string');
    }
  }
  if (s.approvals != null) {
    if (!isObj(s.approvals)) err('approvals', 'must be an object');
    else for (const [key, a] of Object.entries(s.approvals)) {
      if (!KEY.test(key)) err(`approvals.${key}`, 'key must match ' + KEY);
      if (!isObj(a) || typeof a.approvedBy !== 'string' || !a.approvedBy) err(`approvals.${key}.approvedBy`, 'required string');
      if (isObj(a) && a.checksum != null && !SHA256.test(String(a.checksum))) err(`approvals.${key}.checksum`, 'must be sha256');
      if (isObj(a) && a.history != null) {
        if (!Array.isArray(a.history)) err(`approvals.${key}.history`, 'must be an array');
        else a.history.forEach((h, i) => {
          if (!isObj(h) || typeof h.approvedBy !== 'string' || !h.approvedBy) err(`approvals.${key}.history[${i}].approvedBy`, 'required string');
        });
      }
    }
  }
  // coverageChanges (optional) — decisions that REDUCE or CHANGE planned validation.
  // Authoritative only once approved; `proposed` blocks `approve <dir> testcases`.
  // Spec: docs/ai/QA_PROCESS.md Principles — "Coverage-changing decisions".
  if (s.coverageChanges != null) {
    if (!isObj(s.coverageChanges)) err('coverageChanges', 'must be an object');
    else for (const [id, c] of Object.entries(s.coverageChanges)) {
      if (!CC_ID.test(id)) err(`coverageChanges.${id}`, 'id must match ' + CC_ID);
      if (!isObj(c)) { err(`coverageChanges.${id}`, 'must be an object'); continue; }
      if (!CC_SOURCES.includes(String(c.source))) err(`coverageChanges.${id}.source`, 'must be one of ' + CC_SOURCES.join('|'));
      if (!Array.isArray(c.affects) || !c.affects.length || !c.affects.every((a) => typeof a === 'string' && a))
        err(`coverageChanges.${id}.affects`, 'required non-empty array of strings');
      if (!Array.isArray(c.kind) || !c.kind.length || !c.kind.every((k) => CC_KINDS.includes(String(k))))
        err(`coverageChanges.${id}.kind`, 'required non-empty array, each one of ' + CC_KINDS.join('|'));
      if (typeof c.reason !== 'string' || !c.reason) err(`coverageChanges.${id}.reason`, 'required string');
      if (!CC_STATUSES.includes(String(c.status))) err(`coverageChanges.${id}.status`, 'must be one of ' + CC_STATUSES.join('|'));
      if (c.status !== 'proposed' && (typeof c.approvedBy !== 'string' || !c.approvedBy))
        err(`coverageChanges.${id}.approvedBy`, 'required once the decision is approved or rejected');
    }
  }

  if (s.skips != null) {
    if (!isObj(s.skips)) err('skips', 'must be an object');
    else for (const [key, k] of Object.entries(s.skips)) {
      if (!KEY.test(key)) err(`skips.${key}`, 'key must match ' + KEY);
      if (!isObj(k) || typeof k.decidedBy !== 'string' || !k.decidedBy) err(`skips.${key}.decidedBy`, 'required string');
      if (!isObj(k) || typeof k.reason !== 'string' || !k.reason) err(`skips.${key}.reason`, 'required string');
    }
  }

  // team scope (optional — states written before 2026-11-24 have none)
  if (s.team != null && (typeof s.team !== 'string' || !TEAM_ID.test(s.team))) err('team', 'must match ' + TEAM_ID);
  if (s.storySurfaces != null) {
    if (!Array.isArray(s.storySurfaces) || !s.storySurfaces.length || s.storySurfaces.some((x) => !SURFACES.includes(x))) {
      err('storySurfaces', 'must be a non-empty array of ' + SURFACES.join('|'));
    }
  }
  if (s.crossDomains != null) {
    if (!isObj(s.crossDomains)) err('crossDomains', 'must be an object');
    else for (const [id, c] of Object.entries(s.crossDomains)) {
      if (!KEY.test(id)) err(`crossDomains.${id}`, 'domain id must match ' + KEY);
      if (!isObj(c) || typeof c.approvedBy !== 'string' || !c.approvedBy) err(`crossDomains.${id}.approvedBy`, 'required string');
      if (!isObj(c) || typeof c.reason !== 'string' || !c.reason) err(`crossDomains.${id}.reason`, 'required string');
    }
  }

  // artifacts
  if (!isObj(s.artifacts)) err('artifacts', 'required object');
  else for (const [key, r] of Object.entries(s.artifacts)) {
    const p = `artifacts.${key}`;
    if (!KEY.test(key)) err(p, 'artifact key must match ' + KEY);
    if (!isObj(r)) { err(p, 'must be an object'); continue; }
    if (typeof r.path !== 'string' || !r.path) err(`${p}.path`, 'required string');
    if (!STATUS.includes(r.status)) err(`${p}.status`, 'must be one of ' + STATUS.join('|'));
    if (!GEN.test(String(r.generator))) err(`${p}.generator`, 'must match <name>@<major.minor>');
    if (r.generatedAt != null && typeof r.generatedAt !== 'string') err(`${p}.generatedAt`, 'must be a string');
    if (r.derivedFrom != null) {
      if (!isObj(r.derivedFrom)) err(`${p}.derivedFrom`, 'must be an object');
      else for (const [k, v] of Object.entries(r.derivedFrom)) {
        if (!KEY.test(k)) err(`${p}.derivedFrom.${k}`, 'key must match ' + KEY);
        if (!SHA256.test(String(v))) err(`${p}.derivedFrom.${k}`, 'value must be sha256');
      }
    }
    if (r.checksum != null && !SHA256.test(String(r.checksum))) err(`${p}.checksum`, 'must be sha256');
    if (r.domains != null && (!Array.isArray(r.domains) || !r.domains.every((d) => KEY.test(String(d)))))
      err(`${p}.domains`, 'each must match ' + KEY);
  }

  return { valid: errors.length === 0, errors };
}

module.exports = { validateQaState, CC_SOURCES, CC_KINDS, CC_STATUSES };
