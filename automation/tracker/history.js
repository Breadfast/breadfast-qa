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
 * A key the sweep never saw (most imported records: the sweep covered 155 keys) is looked up in Argus itself:
 * the story snapshot hands over the item and Jira block it already read, or the reader searches Argus's projects for
 * the key and accepts a hit ONLY when that item's Jira block names exactly this key (never a title match, never a
 * guess). That search reads Argus's own data; it does not go through Argus's Jira connection.
 *
 * Statuses: complete · complete-from-archive · incomplete · argus-only · restricted · archive-only · unresolved ·
 * not-in-sweep · archive-unavailable. Historical data never mixes with current Argus data: `historical` holds what Jira said,
 * `argus` holds where the record lives now. People fields (assignee, reporter, comment authors) are dropped unless
 * `includePeople` is set: the archive is personal data and must never reach a shared document.
 *
 * Archive location: opts.archiveDir, else env QA_JIRA_ARCHIVE, else <repo>/JIRA-ARCHIVE-20261227.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const ARCHIVE_NAME = 'JIRA-ARCHIVE-20261227';

/** The main checkout of a git worktree (its .git is a file pointing at <main>/.git/worktrees/<name>), else null. */
function mainCheckoutOf(repo) {
  try {
    const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(path.join(repo, '.git'), 'utf8'));
    if (!m) return null;
    const gitdir = path.resolve(repo, m[1].trim());
    const marker = `${path.sep}.git${path.sep}worktrees${path.sep}`;
    const i = gitdir.lastIndexOf(marker);
    return i >= 0 ? gitdir.slice(0, i) : null;
  } catch { return null; }
}

/** env QA_JIRA_ARCHIVE, else <repo>/JIRA-ARCHIVE-20261227, else the same folder in the main checkout of a worktree. */
function defaultArchiveDir() {
  if (process.env.QA_JIRA_ARCHIVE) return process.env.QA_JIRA_ARCHIVE;
  const here = path.join(REPO, ARCHIVE_NAME);
  if (fs.existsSync(here)) return here;
  const main = mainCheckoutOf(REPO);
  if (main && fs.existsSync(path.join(main, ARCHIVE_NAME))) return path.join(main, ARCHIVE_NAME);
  return here;
}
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

/**
 * How many checklist items Jira had, from the block's "Checklist Progress %" field ("Checklist: 17/17" → 17;
 * "0" → 0). null when the block does not say.
 */
function checklistTotal(block) {
  const f = (block.fields || []).find((x) => /^checklist progress/i.test(String(x.name || '')));
  if (!f) return null;
  const m = /(\d+)\s*\/\s*(\d+)/.exec(String(f.value));
  if (m) return Number(m[2]);
  return /^\s*0\s*%?\s*$/.test(String(f.value)) ? 0 : null;
}

/** The same view from the Argus Jira block (+ the Argus item for title/description, + Jira-imported comments). */
function fromBlock(block, item, comments, { includePeople }) {
  const ckTotal = checklistTotal(block);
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
    // Argus never imports a Jira checklist's items: its Jira block keeps only "Checklist Progress %" with the count
    // (checked 27 Dec 2026). A count of 0 is a known-empty checklist. Otherwise the items are left undefined so the
    // archive supplies them, or the area is reported missing; never an empty list that reads as "there was none".
    checklist: ckTotal === 0 ? [] : undefined,
    checklistSources: ckTotal === 0 ? ['Checklist Progress % (0 items)'] : undefined,
    checklistExisted: ckTotal == null ? false : ckTotal > 0,
    checklistItemCount: ckTotal,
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
  const archiveDir = opts.archiveDir || defaultArchiveDir();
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

  /**
   * Find the Argus item imported from this Jira key without the sweep mapping: the caller's hint first (the
   * snapshot already holds the item and its block), then a text search of every visible project. A hit counts only
   * when the item's own Jira block names exactly this key. Returns { item, block, comments, via } or null.
   */
  async function findInArgus(jiraKey, hint) {
    const filesOf = async (id) => { try { return typeof opts.argus.listAttachments === 'function' ? await opts.argus.listAttachments(id) : null; } catch { return null; } };
    if (hint && hint.item && hint.block && hint.block.key === jiraKey) {
      const comments = hint.comments || await opts.argus.listComments(hint.item.id);
      return { item: hint.item, block: hint.block, comments, attachments: await filesOf(hint.item.id), via: 'snapshot' };
    }
    if (!opts.argus || opts.offline || typeof opts.argus.search !== 'function') return null;
    let projects = [];
    try { projects = (await opts.argus.client.get('/projects') || []).map((p) => p.ref || p.key).filter(Boolean); } catch { return null; }
    for (const project of projects) {
      let hits = [];
      try { hits = await opts.argus.search(jiraKey, { project, limit: 5 }); } catch { continue; }
      for (const h of hits) {
        try {
          const { item } = await opts.argus.getIssue(h.ref.id || h.ref.key);
          const block = await opts.argus.jiraBlock(item.id);
          if (block && block.key === jiraKey) return { item, block, comments: await opts.argus.listComments(item.id), attachments: await filesOf(item.id), via: `search ${project}` };
        } catch { /* unreadable hit: not a match we can confirm */ }
      }
    }
    return null;
  }

  /** A key outside the sweep, found in Argus: history from Argus's Jira block, archive only if it has the record. */
  function fromArgusOnly(base, found, archived, includePeople) {
    const fromArgus = fromBlock(found.block, found.item, found.comments, { includePeople });
    const historical = {};
    const filled = [];
    for (const [field, area] of Object.entries(FIELD_AREA)) {
      if (field === 'people' && !includePeople) continue;
      if (fromArgus[field] !== undefined) historical[field] = fromArgus[field];
      else if (archived && archived[field] !== undefined) { historical[field] = archived[field]; if (area && !filled.includes(area)) filled.push(area); }
    }
    if (archived && (archived.checklist || []).length && fromArgus.checklistItemCount !== 0) { historical.checklist = archived.checklist; if (!filled.includes('checklist/AC')) filled.push('checklist/AC'); }
    if (!includePeople) delete historical.people;
    const missing = [];
    if (historical.checklist === undefined && fromArgus.checklistExisted) missing.push('checklist/AC');
    const jiraFiles = (found.block.attachments || []).length;
    const argusFiles = Array.isArray(found.attachments) ? found.attachments : null;
    if (argusFiles && argusFiles.length < jiraFiles) missing.push('attachments');
    base.argus = { kind: 'issue', key: found.item.identifier, id: found.item.id, ref: null };
    base.sources.push({ kind: 'argus-jira-block', asOf: 'live', via: found.via });
    base.historical = historical;
    base.completeness.missing = missing;
    base.completeness.filledFromArchive = archived ? filled : [];
    base.status = missing.length ? 'incomplete' : archived ? (filled.length ? 'complete-from-archive' : 'complete') : 'argus-only';
    base.notes.push('Not in the 27 Dec sweep mapping: found in Argus, confirmed by the Jira key in its Jira block. '
      + (archived ? `The local archive also holds the Jira record${filled.length ? ` and filled: ${filled.join(', ')}` : ''}.`
        : 'There is no local archive copy to check it against, so Jira parent/sub-task keys and files the importer skipped (over 25 MB) cannot be verified.'));
    if (missing.includes('checklist/AC')) base.notes.push(`Jira had a ${fromArgus.checklistItemCount}-item checklist on this issue. Argus never imports checklist items and no archive copy exists, so the items are only in Jira.`);
    if (argusFiles && argusFiles.length < jiraFiles) base.notes.push(`Jira listed ${jiraFiles} attachment(s); Argus holds ${argusFiles.length} (the importer skipped files over 25 MB). The missing files exist only in Jira.`);
    if (!argusFiles) base.notes.push('Argus attachments could not be listed, so the attachment count was not compared.');
    return base;
  }

  async function resolve(jiraKey, { hint = null } = {}) {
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
      let found = null;
      try { found = await findInArgus(jiraKey, hint); } catch { found = null; }
      if (found) return fromArgusOnly(base, found, archived, includePeople);
      return { ...base, status: 'not-in-sweep', historical: archived, notes: ['This key was not among the keys swept from the story folders on 27 Dec, '
        + (opts.argus && !opts.offline ? 'and no Argus item names it in its Jira block (a Jira PRD becomes an Argus PRD, which keeps no Jira block: try `tracker where`). ' : 'and Argus was not consulted. ')
        + 'Nothing was inferred.'] };
    }
    const result = m.result;
    if (result === 'no-record-returned') {
      // Imports kept running after the sweep: look again, with the same exact-key rule, before calling it unresolved.
      let found = null;
      try { found = await findInArgus(jiraKey, hint); } catch { found = null; }
      if (found) { base.notes.push('The 27 Dec sweep found no record for this key; Argus has one now.'); return fromArgusOnly(base, found, archived, includePeople); }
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
    // The block's own count settles an empty Jira checklist: nothing was lost, so nothing is "filled" from the archive.
    if (fromArgus && fromArgus.checklistItemCount === 0) needs.delete('checklist/AC');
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
    // The checklist never comes from Argus (see fromBlock): when the archive supplied items, say so; when nothing
    // could supply them and the Jira block shows a checklist existed, report the area missing.
    if (kind === 'issue' && fromArgus) {
      if (archived && (archived.checklist || []).length && !base.completeness.filledFromArchive.includes('checklist/AC')) base.completeness.filledFromArchive.push('checklist/AC');
      if (historical.checklist === undefined && fromArgus.checklistExisted && !base.completeness.missing.includes('checklist/AC')) {
        base.completeness.missing.push('checklist/AC');
        base.notes.push(`Jira had a ${fromArgus.checklistItemCount}-item checklist; Argus never imports checklist items and the archive has no copy.`);
      }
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

module.exports = { createHistory, toText, mainCheckoutOf, checklistTotal };
