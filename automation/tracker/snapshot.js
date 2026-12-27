'use strict';
/**
 * story-snapshot.json: the one shape every skill reads about a story (D4 phase 3).
 *
 * Current data comes from Argus through the adapter; for an imported story, `history` adds what Jira said
 * (history reader: local mapping → Argus Jira block → archive). Acceptance criteria are collected from every
 * source with its origin; decomposing them into clauses stays with the story-analysis skill.
 * Attachment download URLs are left out on purpose: Argus serves them publicly, without auth.
 */
const { fingerprintTracker } = require('../../qa-workflow/lib/freshness/fingerprint');
const { discoverLinks, linkType } = require('./links');

const SCHEMA = 'story-snapshot/1';

/** The freshness hash: qa-workflow's own snapshot fingerprint, so a story's hash is computed one way only. */
const snapshotHash = (s) => fingerprintTracker(s).hash;

/**
 * The external spec's text, read by the agent with the Google Drive connector (a script cannot read a Google Doc
 * with the Argus key) and handed in as a file. Recorded with its read time; it is part of the hash, so an edit to
 * the doc shows up as a change once it is read again.
 * docText: { text, readAt, readWith, carriedOver? }
 */
function docLinkSource(url, docText) {
  const { type, access } = linkType(url);
  const s = { kind: 'prdDocLink', url, linkType: type, access };
  if (docText && String(docText.text || '').trim()) {
    Object.assign(s, { text: String(docText.text), readAt: docText.readAt, readWith: docText.readWith || 'google-drive' });
    if (docText.carriedOver) s.note = `Text carried over from the read of ${docText.readAt}; read the doc again with the Google Drive connector to catch edits.`;
  } else if (access === 'unavailable') {
    // Readiness check 27 Dec 2026: 45 PRDs keep their spec only in Confluence, which is retired and blocked here.
    s.note = 'INACCESSIBLE REQUIREMENT SOURCE: this spec is a Confluence page. Confluence is retired and blocked, and no local copy exists. '
      + 'Record it as a missing requirement source and ask the PRD owner for the spec as an Argus doc or Google Doc; never treat the PRD as fully read.';
  } else if (access === 'google-drive') {
    s.note = 'External spec: read it IN FULL with the Google Drive connector (download_file_content, exportMimeType text/markdown: complete and keeps links; '
      + 'read_file_content can cut long docs off), save it to a file and pass it with --doc-text <file>; until then only its link is hashed.';
  } else {
    s.note = `External spec (${type}): read it if you can, save the text and pass it with --doc-text <file>; until then only its link is hashed.`;
  }
  return s;
}

/** Every text a snapshot holds, labelled with where it came from, for link discovery. */
function textsOf(s) {
  const out = [['description', s.description]];
  (s.comments || []).forEach((c, i) => out.push([`comment ${i + 1}${c.importedFromJira ? ' (imported)' : ''}`, c.body]));
  for (const src of (s.ac && s.ac.sources) || []) if (src.kind !== 'description' && src.text) out.push([src.kind === 'prdDescription' ? 'PRD description' : src.kind === 'prdDocLink' ? 'PRD spec (recorded text)' : src.kind, src.text]);
  if (s.prd && s.prd.doc && s.prd.doc.url) out.push(['PRD spec link', s.prd.doc.url]);
  const h = s.history && s.history.historical;
  if (h) { out.push(['Jira history description', h.description]); (h.comments || []).forEach((c, i) => out.push([`Jira history comment ${i + 1}`, c.body])); }
  return out;
}

/**
 * @param {string|number} key  an Argus key (BS-31, breadfast.BS-31) or id
 * @param {{ argus: object, history?: object, docText?: object }} deps
 */
async function buildSnapshot(key, { argus, history, docText = null }) {
  const { ref, item } = await argus.getIssue(key);
  const [state, comments, attachments, project, block, children] = await Promise.all([
    argus.stateOf(item), argus.listComments(item.id), argus.listAttachments(item.id), argus.getProject(ref.project), argus.jiraBlock(item.id),
    argus.childrenWithState ? argus.childrenWithState(item) : argus.childrenOf(item),
  ]);
  const type = ((project && project.issueTypes) || []).find((t) => t.id === item.typeId);
  let prd = null;
  if (item.prd && item.prd.id) {
    const p = await argus.prdContext(item.prd.id);
    prd = { ref: p.ref, title: p.prd ? p.prd.title : null, status: p.prd ? p.prd.status : null, description: (p.prd && p.prd.description) || '',
      doc: p.doc, stories: p.stories,
      // the PRD's own files and discussion are requirement sources too; download URLs are public, so none are kept
      attachments: (p.attachments || []).map((a) => ({ id: a.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, createdAt: a.createdAt })),
      comments: (p.comments || []).map((c) => ({ id: c.id, createdAt: c.createdAt, body: c.body == null ? '' : String(c.body) })) };
  }
  // The item and its Jira block are already in hand: the history reader uses them for a key outside the sweep.
  const hist = block && block.key && history ? await history.resolve(block.key, { hint: { item, block, comments } }) : null;

  const ac = { sources: [] };
  if (item.description) ac.sources.push({ kind: 'description', text: item.description });
  if (prd && prd.description.trim()) ac.sources.push({ kind: 'prdDescription', prdId: prd.ref.id, title: prd.title, text: prd.description });
  if (prd && prd.doc && prd.doc.kind === 'argus') ac.sources.push({ kind: 'prdDoc', docId: prd.doc.id, title: prd.doc.title, text: prd.doc.markdown });
  if (prd && prd.doc && prd.doc.kind === 'external') ac.sources.push(docLinkSource(prd.doc.url, docText));
  if (hist && hist.historical && (hist.historical.checklist || []).length) ac.sources.push({ kind: 'jiraChecklist', from: hist.jiraKey, items: hist.historical.checklist });

  const parentKey = item.parent ? (item.parent.identifier || item.parent.key || null) : null;
  const s = {
    schema: SCHEMA,
    fetchedAt: new Date().toISOString(),
    ref,
    type: type ? type.name : null,
    title: item.title,
    state,
    updated: item.updatedAt || null,
    priority: item.priority || null,
    description: item.description || '',
    prd,
    ac,
    comments,
    attachments: (attachments || []).map((a) => ({ id: a.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, createdAt: a.createdAt })),
    links: argus.linksOf(item),
    parent: parentKey || item.parentId ? { key: parentKey, id: (item.parent && item.parent.id) || item.parentId || null } : null,
    children,
    checklists: item.checklists || [],
    jira: block && block.key ? { key: block.key, historyStatus: hist ? hist.status : 'not-resolved' } : null,
    history: hist,
  };
  s.discovered = discoverLinks(textsOf(s));
  s.hash = snapshotHash(s);
  return s;
}

/**
 * A Jira-era story that Argus imported as a PRD (B10-57635 → PRD 233). Same schema; ref.kind is "prd", ref.key
 * "PRD <n>"; the PRD's stories are its children; history comes from the Jira key the mapping names for it.
 */
async function buildPrdSnapshot(prdId, { argus, history, docText = null }) {
  const id = Number(prdId);
  const p = await argus.prdContext(id);
  const prd = p.prd || {};
  const key = `PRD ${id}`;
  const jiraKeys = history && history.jiraKeysFor ? history.jiraKeysFor(key) : [];
  const hist = jiraKeys.length === 1 && history ? await history.resolve(jiraKeys[0]) : null;
  const ac = { sources: [] };
  if (prd.description) ac.sources.push({ kind: 'description', text: prd.description });
  if (p.doc && p.doc.kind === 'argus') ac.sources.push({ kind: 'prdDoc', docId: p.doc.id, title: p.doc.title, text: p.doc.markdown });
  if (p.doc && p.doc.kind === 'external') ac.sources.push(docLinkSource(p.doc.url, docText));
  if (hist && hist.historical && (hist.historical.checklist || []).length) ac.sources.push({ kind: 'jiraChecklist', from: hist.jiraKey, items: hist.historical.checklist });
  const s = {
    schema: SCHEMA,
    fetchedAt: new Date().toISOString(),
    ref: { platform: 'argus', kind: 'prd', key, id, project: null, url: null },
    type: 'PRD',
    title: prd.title || null,
    state: prd.status ? { name: prd.status, stateType: null } : null,
    updated: prd.updatedAt || null,
    priority: prd.priority || null,
    description: prd.description || '',
    prd: null,
    ac,
    comments: (p.comments || []).map((c) => ({ id: c.id, createdAt: c.createdAt, editedAt: null, author: c.actorName || null, body: c.body == null ? '' : String(c.body), replyToId: null, importedFromJira: false, jiraUrl: null })),
    attachments: (p.attachments || []).map((a) => ({ id: a.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, createdAt: a.createdAt })),
    links: [],
    parent: null,
    children: (p.stories || []).map((c) => ({ key: c.key, id: c.id, title: c.title, type: c.type || null, state: c.state ? { name: c.state, stateType: null } : null })),
    checklists: [],
    jira: jiraKeys.length ? { key: jiraKeys.length === 1 ? jiraKeys[0] : jiraKeys, historyStatus: hist ? hist.status : (jiraKeys.length > 1 ? 'ambiguous: several Jira keys map here' : 'not-resolved') } : null,
    history: hist,
    // Readiness check 27 Dec 2026: GET /prds/{id}/issues omitted stories that name the PRD (PRD 230 listed none of
    // its stories, PRD 247 listed bugs but not BS-906). Story → PRD is reliable; PRD → stories is not.
    notes: ['children come from Argus\'s PRD issue list, which has been seen to omit stories that name this PRD: a story you know of is read with its own key'],
  };
  s.discovered = discoverLinks(textsOf(s));
  s.hash = snapshotHash(s);
  return s;
}

module.exports = { buildSnapshot, buildPrdSnapshot, docLinkSource, snapshotHash, textsOf, SCHEMA };
