'use strict';
/**
 * Historical Jira reader (D4 phase 3). Jira is retired; this never contacts it.
 *
 * Resolution order for a Jira key (e.g. B10-63515):
 *   1. the local mapping   <archive>/sweep/mapping.json, with the errata and re-check files laid over it
 *                          (sweep/validation-*.json, sweep/recheck-*.json; later files win). Never inferred:
 *                          a key the mapping does not hold is "not-in-sweep"; unverified candidates are only listed.
 *   2. the Argus Jira block  the read-only Jira snapshot Argus keeps on an imported issue, read through the Argus
 *                          adapter; if Argus cannot be reached, the copy taken during the sweep (sweep/argus/…),
 *                          labelled with its capture time.
 *   3. the Jira archive    <archive>/<KEY>.json and <archive>/attachments/<KEY>/, for every area Argus lacks.
 *
 * Statuses: complete · complete-from-archive · incomplete · restricted · archive-only · unresolved · not-in-sweep ·
 * archive-unavailable. Historical data never mixes with current Argus data: `historical` holds what Jira said,
 * `argus` holds where the record lives now. People fields (assignee, reporter, comment authors) are dropped unless
 * `includePeople` is set: the archive is personal data and must never reach a shared document.
 *
 * Archive location: opts.archiveDir, else env QA_JIRA_ARCHIVE, else <repo>/JIRA-ARCHIVE-20261227.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const AREAS = ['description', 'comments', 'customFields', 'status', 'people', 'dates', 'sprints', 'changeHistory', 'links', 'parent', 'children', 'checklist/AC', 'attachments'];

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/** Plain text of a Jira value: string, number, ADF document, option, list. People objects become null. */
function toText(v) {
  if (v == null) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) { const parts = v.map(toText).filter((x) => x != null && x !== ''); return parts.length ? parts.join(', ') : null; }
  if (typeof v === 'object') {
    if (v.accountId || v.emailAddress || v.displayName) return null; // a person: dropped
    if (v.type === 'doc' || Array.isArray(v.content)) {
      const out = []; const walk = (n) => { if (!n) return; if (n.text) out.push(n.text); if (n.type === 'hardBreak' || n.type === 'paragraph' || n.type === 'listItem') out.push('\n'); (n.content || []).forEach(walk); };
      walk(v); return out.join('').replace(/\n{2,}/g, '\n').trim() || null;
    }
    if (v.value != null) return toText(v.value);
    if (v.name != null) return String(v.name);
  }
  return null;
}

/** Everything the workflow needs from one archived Jira record. */
function fromArchive(A, { includePeople }) {
  const f = A.issue.fields; const names = A.issue.names || {};
  const custom = {};
  for (const [id, v] of Object.entries(f)) {
    if (!id.startsWith('customfield_')) continue;
    const t = toText(v); if (t != null && t !== '') custom[names[id] || id] = t;
  }
  const checklistField = Object.entries(f).find(([id, v]) => names[id] === 'Checklist Text' && v);
  const acProps = Object.entries(A.properties || {}).filter(([k]) => /^acceptance-criteria/.test(k));
  return {
    summary: f.summary || null,
    type: f.issuetype ? f.issuetype.name : null,
    status: f.status ? f.status.name : null,
    created: f.created || null,
    updated: f.updated || null,
    people: includePeople ? { assignee: f.assignee ? f.assignee.displayName : null, reporter: f.reporter ? f.reporter.displayName : null } : undefined,
    description: toText(f.description),
    customFields: custom,
    sprints: (() => { const sid = Object.keys(names).find((id) => names[id] === 'Sprint'); return sid && Array.isArray(f[sid]) ? f[sid].map((s) => s && s.name).filter(Boolean) : []; })(),
    comments: (A.comments || []).map((c) => ({ id: String(c.id), created: c.created, body: toText(c.body) || '', ...(includePeople ? { author: c.author && c.author.displayName } : {}) })),
    changeHistoryCount: (A.changelog || []).length,
    checklist: checklistField ? (toText(checklistField[1]) || '').split('\n').map((s) => s.trim()).filter(Boolean) : [],
    checklistSources: [checklistField ? 'Checklist Text field' : null, ...acProps.map(([k]) => `property ${k}`)].filter(Boolean),
    links: (f.issuelinks || []).map((l) => ({ type: l.type && l.type.name, key: (l.outwardIssue || l.inwardIssue || {}).key, direction: l.outwardIssue ? 'outward' : 'inward' })),
    parent: f.parent ? f.parent.key : null,
    subtasks: (f.subtasks || []).map((s) => s.key),
    attachments: (f.attachment || []).map((a) => ({ id: String(a.id), filename: a.filename, size: a.size, mimeType: a.mimeType })),
  };
}

/** The same view from the Argus Jira block (+ the Argus item for title/description, + Jira-imported comments). */
function fromBlock(block, item, comments, { includePeople }) {
  const custom = {};
  for (const fld of block.fields || []) { const t = toText(fld.value); if (t != null && t !== '') custom[fld.name] = t; }
  return {
    summary: item ? item.title : null,
    type: block.type || null,
    status: block.status || null,
    created: block.created || null,
    updated: block.updated || null,
    people: includePeople ? { assignee: block.assignee || null, reporter: block.reporter || null } : undefined,
    description: item ? (item.description || null) : null,
    customFields: custom,
    sprints: (block.sprints || []).map((s) => (s && (s.name || s)) || null).filter(Boolean),
    comments: (comments || []).filter((c) => c.importedFromJira).map((c) => ({ id: String(c.id), created: c.createdAt, body: c.body || '', ...(includePeople ? { author: c.author } : {}) })),
    changeHistoryCount: (block.changelog || []).length,
    checklist: [],
    checklistSources: [],
    links: (block.links || []).map((l) => ({ type: l.type || l.kind || null, key: l.key || (l.issue && l.issue.key) || null, direction: l.direction || null })),
    parent: null,
    subtasks: [],
    attachments: (block.attachments || []).map((a) => ({ id: a.id != null ? String(a.id) : null, filename: a.filename || a.name, size: a.size ?? a.sizeBytes ?? null })),
  };
}

/** Which manifest area a historical field belongs to. */
const FIELD_AREA = { description: 'description', comments: 'comments', customFields: 'customFields', status: 'status', people: 'people',
  created: 'dates', updated: 'dates', sprints: 'sprints', changeHistoryCount: 'changeHistory', links: 'links', parent: 'parent',
  subtasks: 'children', checklist: 'checklist/AC', checklistSources: 'checklist/AC', attachments: 'attachments', summary: null, type: null };

/**
 * @param {object} [opts]
 * @param {string} [opts.archiveDir]
 * @param {object} [opts.argus]   the Argus adapter (createArgus()); omit to work from local files only
 * @param {boolean} [opts.offline] never call Argus; use the sweep's Argus copies
 * @param {boolean} [opts.includePeople]
 */
function createHistory(opts = {}) {
  const archiveDir = opts.archiveDir || process.env.QA_JIRA_ARCHIVE || path.join(REPO, 'JIRA-ARCHIVE-20261227');
  const sweep = path.join(archiveDir, 'sweep');
  let loaded = null;

  /**
   * Without the archive (a teammate's machine), the committed keys-only map (D12) still resolves keys:
   * Jira key → Argus key/id and the names of the areas Argus lacks. The data for those areas lives only
   * in the archive, so they are reported missing, never guessed.
   */
  function loadCommittedMap() {
    const file = opts.keyMap || path.join(__dirname, 'jira-argus-keys.json');
    const km = readJson(file);
    if (!km || km.schema !== 'jira-argus-keys/1') return { available: false };
    const asMapping = (e) => ({ result: e.result, argusKey: e.argus || null, argusId: e.id ?? null, kind: e.kind || null, relation: e.relation });
    const conv = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([k, e]) => [k, asMapping(e)]));
    const mapping = { keys: conv(km.keys), relatedKeys: conv(km.relatedKeys),
      unverifiedCandidates: Object.fromEntries(Object.entries(km.unverifiedCandidates || {}).map(([k, c]) => [k, { candidate: c.candidate, evidence: 'details are in the local archive' }])) };
    const entries = Object.fromEntries(Object.entries(km.keys || {}).map(([k, e]) => [k, { completeness: { missing: (e.gaps || []).map((area) => ({ area })) } }]));
    const restricted = Object.fromEntries(Object.entries(km.keys || {}).filter(([, e]) => e.restricted).map(([k]) => [k, { source: path.basename(file) }]));
    return { available: true, committed: true, file, source: km.source || null, mapping, entries, inventory: {},
      overlays: { restricted, overClaimed: {}, recheck: {} } };
  }

  function load() {
    if (loaded) return loaded;
    const mapping = readJson(path.join(sweep, 'mapping.json'));
    if (!mapping) return (loaded = loadCommittedMap());
    const manifest = readJson(path.join(sweep, 'manifest.json')) || { entries: [] };
    const inventory = readJson(path.join(sweep, 'inventory.json')) || { keys: [] };
    const entries = Object.fromEntries((manifest.entries || []).map((e) => [e.sourceKey, e]));
    const overlays = { restricted: {}, overClaimed: {}, recheck: {} };
    const files = fs.existsSync(sweep) ? fs.readdirSync(sweep).sort() : [];
    for (const f of files.filter((n) => /^validation-.*\.json$/.test(n))) {
      const v = readJson(path.join(sweep, f)); if (!v || !v.issues) continue;
      for (const c of (v.issues.restrictedNotMarkedInMapping || {}).correction || []) overlays.restricted[c.sourceKey] = { ...c, source: f };
      for (const c of (v.issues.prdGapsOverClaimed || {}).correction || []) overlays.overClaimed[c.sourceKey] = new Set(c.overClaimed || []);
    }
    for (const f of files.filter((n) => /^recheck-.*\.json$/.test(n))) {
      const v = readJson(path.join(sweep, f)); for (const r of (v && v.results) || []) overlays.recheck[r.jiraKey] = { ...r, source: f };
    }
    return (loaded = { available: true, mapping, entries, inventory: Object.fromEntries((inventory.keys || []).map((k) => [k.key, k])), overlays });
  }

  /** A sweep-time copy of the Argus side, for when Argus cannot be reached. */
  function sweepSnapshot(jiraKey) {
    for (const dir of fs.existsSync(sweep) ? fs.readdirSync(sweep).filter((n) => /^argus-recheck-/.test(n)).sort().reverse().concat(['argus']) : []) {
      const s = readJson(path.join(sweep, dir, jiraKey + '.json'));
      if (s && (s.item || s.block)) return { item: s.item || null, block: s.block || null, comments: s.comments || [], asOf: s.capturedAt || null, file: path.join(dir, jiraKey + '.json') };
    }
    return null;
  }

  async function resolve(jiraKey) {
    const includePeople = !!opts.includePeople;
    const L = load();
    const base = { jiraKey, status: null, argus: null, sources: [], completeness: { missing: [], filledFromArchive: [], argusGaps: [] }, historical: null, candidates: [], notes: [] };
    if (!L.available) {
      return { ...base, status: 'archive-unavailable', notes: [`No local mapping at ${path.join(sweep, 'mapping.json')} and no committed key map. Set QA_JIRA_ARCHIVE to the archive folder. Nothing was inferred.`] };
    }
    if (L.committed) {
      base.sources.push({ kind: 'committed-map', path: 'automation/tracker/jira-argus-keys.json', asOf: L.source });
      base.notes.push('The local Jira archive is not on this machine: the key comes from the committed keys-only map, and any area Argus lacks can only be read from the archive.');
    } else base.sources.push({ kind: 'local-mapping', path: 'sweep/mapping.json' });
    const m = (L.mapping.keys || {})[jiraKey] || (L.mapping.relatedKeys || {})[jiraKey] || null;
    const cand = (L.mapping.unverifiedCandidates || {})[jiraKey];
    if (cand) base.candidates.push({ argus: cand.candidate, status: 'unverified', evidence: cand.evidence });
    const archivePath = path.join(archiveDir, `${jiraKey}.json`);
    const A = readJson(archivePath);
    const archived = A && A.issue && A.issue.key === jiraKey ? fromArchive(A, { includePeople }) : null;
    if (archived) base.sources.push({ kind: 'jira-archive', path: `${jiraKey}.json`, archivedAt: A.archivedAt || null });
    const localAttachment = (att) => {
      const dir = path.join(archiveDir, 'attachments', jiraKey);
      const n = fs.existsSync(dir) ? fs.readdirSync(dir).find((x) => x.startsWith(`${att.id}-`)) : null;
      return n ? path.join(dir, n) : null;
    };

    if (!m) {
      return { ...base, status: 'not-in-sweep', historical: archived, notes: ['This key was not among the keys swept from the story folders on 27 Dec. Nothing was inferred.'] };
    }
    const result = m.result;
    if (result === 'no-record-returned') {
      const inv = L.inventory[jiraKey];
      return { ...base, status: 'unresolved', historical: archived,
        references: inv ? { folders: inv.folders, files: inv.files, occurrences: inv.occurrences } : null,
        notes: ['Argus returned no record and Jira answered 404 during the sweep (deleted, or not visible to that account). Not assumed deleted; the local story folders are the only record found.'] };
    }
    if (result === 'not-in-argus') {
      if (archived) archived.attachments = archived.attachments.map((a) => ({ ...a, localPath: localAttachment(a) }));
      return { ...base, status: archived || L.committed ? 'archive-only' : 'incomplete', historical: archived,
        completeness: { ...base.completeness, missing: archived ? [] : ['all'] },
        notes: [...base.notes, archived ? 'Not in Argus; the archive is the only copy.'
          : L.committed ? 'Not in Argus; the only copy is the local Jira archive, which is not on this machine.'
            : 'Not in Argus, and the archive file is missing.'] };
    }

    // matched: an Argus issue or PRD
    const kind = m.kind || (result === 'matched-prd' ? 'prd' : 'issue');
    base.argus = { kind, key: m.argusKey, id: m.argusId ?? null, ref: m.ref || null };
    const entry = L.entries[jiraKey] || {};
    const over = L.overlays.overClaimed[jiraKey] || new Set();
    const recheck = L.overlays.recheck[jiraKey];
    let missingInArgus = ((entry.completeness && entry.completeness.missing) || []).map((x) => x.area).filter((a) => !over.has(a));
    let restricted = !!L.overlays.restricted[jiraKey];
    if (recheck) {
      if (recheck.result === 'still-restricted') restricted = true;
      else { restricted = false; base.argus.id = recheck.argusId ?? base.argus.id; missingInArgus = recheck.result === 'complete' ? [] : (recheck.gaps || []).map((g) => String(g).split(':')[0]); base.notes.push(`Re-checked ${recheck.checkedAt || ''} (${recheck.source}).`); }
    }

    let live = null;
    if (kind === 'issue' && !restricted) {
      if (opts.argus && !opts.offline) {
        try {
          const { item } = await opts.argus.getIssue(base.argus.id || base.argus.key);
          const [block, comments] = await Promise.all([opts.argus.jiraBlock(item.id), opts.argus.listComments(item.id)]);
          live = { item, block, comments, asOf: 'live' };
          base.argus.id = item.id;
        } catch (e) {
          if (e && e.code === 'FORBIDDEN') { restricted = true; base.notes.push('Argus answered 403 now: this key cannot read the item.'); }
          else base.notes.push(`Argus unavailable (${(e && e.code) || 'error'}); using the sweep's copy.`);
        }
      }
      if (!live && !restricted) {
        const s = sweepSnapshot(jiraKey);
        if (s && s.block) { live = s; base.sources.push({ kind: 'argus-snapshot', path: `sweep/${s.file}`, asOf: s.asOf }); }
      } else if (live) {
        base.sources.push({ kind: 'argus-jira-block', asOf: 'live' });
      }
    }

    if (restricted) {
      base.status = 'restricted';
      base.historical = archived;
      base.notes.push('Argus holds this item but the key cannot read it; historical data comes from the archive.');
      if (!archived) base.completeness.missing = ['all'];
      return base;
    }

    // assemble: Argus first for areas Argus holds; archive for the rest
    const fromArgus = live && live.block ? fromBlock(live.block, live.item, live.comments, { includePeople }) : null;
    if (kind === 'issue' && live && live.item && fromArgus) {
      fromArgus.parent = archived ? archived.parent : null; // parent/children keys are Jira keys; the archive names them
      fromArgus.subtasks = archived ? archived.subtasks : [];
    }
    const historical = {};
    // people are dropped by policy unless asked for: that is an omission by design, not a gap in the data
    const needs = new Set((kind === 'prd' ? AREAS : missingInArgus).filter((x) => !over.has(x) && (includePeople || x !== 'people')));
    for (const [field, area] of Object.entries(FIELD_AREA)) {
      if (field === 'people' && !includePeople) continue;
      const argusHas = fromArgus && fromArgus[field] !== undefined && !(area && needs.has(area));
      if (argusHas) { historical[field] = fromArgus[field]; continue; }
      if (archived && archived[field] !== undefined) {
        historical[field] = archived[field];
        if (area && needs.has(area) && !base.completeness.filledFromArchive.includes(area)) base.completeness.filledFromArchive.push(area);
        continue;
      }
      if (area && !base.completeness.missing.includes(area) && (needs.has(area) || !fromArgus)) base.completeness.missing.push(area);
    }
    if (historical.attachments) historical.attachments = historical.attachments.map((a) => ({ ...a, localPath: a.id ? localAttachment(a) : null }));
    if (!includePeople) delete historical.people;
    base.historical = historical;
    base.completeness.argusGaps = [...needs];
    if (kind === 'prd') base.notes.push('Argus PRDs keep no Jira block: status, dates, history, links and checklist come from the archive.');
    if (!fromArgus && archived && kind === 'issue') base.notes.push('Argus was not consulted (offline, or no copy of its Jira block); everything above comes from the archive.');
    if (base.completeness.missing.length) base.status = 'incomplete';
    else if (base.completeness.filledFromArchive.length) base.status = 'complete-from-archive';
    else base.status = 'complete';
    return base;
  }

  /** The Jira key(s) a given Argus item ("BS-31", "PRD 233") was imported from, from the mapping only. */
  function jiraKeysFor(argusRef) {
    const L = load();
    if (!L.available) return [];
    const all = { ...(L.mapping.relatedKeys || {}), ...(L.mapping.keys || {}) };
    return Object.entries(all).filter(([, m]) => m && m.argusKey === argusRef).map(([k]) => k).sort();
  }

  return { resolve, jiraKeysFor, archiveDir };
}

module.exports = { createHistory, toText };
