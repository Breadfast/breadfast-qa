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
  const s = { kind: 'prdDocLink', url };
  if (docText && String(docText.text || '').trim()) {
    Object.assign(s, { text: String(docText.text), readAt: docText.readAt, readWith: docText.readWith || 'google-drive' });
    if (docText.carriedOver) s.note = `Text carried over from the read of ${docText.readAt}; read the doc again with the Google Drive connector to catch edits.`;
  } else {
    s.note = 'External spec (usually a Google Doc): read it with the Google Drive connector and pass the text with --doc-text <file>; until then only its link is hashed.';
  }
  return s;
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
    prd = { ref: p.ref, title: p.prd ? p.prd.title : null, status: p.prd ? p.prd.status : null, doc: p.doc, stories: p.stories };
  }
  const hist = block && block.key && history ? await history.resolve(block.key) : null;

  const ac = { sources: [] };
  if (item.description) ac.sources.push({ kind: 'description', text: item.description });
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
  };
  s.hash = snapshotHash(s);
  return s;
}

module.exports = { buildSnapshot, buildPrdSnapshot, docLinkSource, snapshotHash, SCHEMA };
