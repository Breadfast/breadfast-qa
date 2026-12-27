'use strict';
/**
 * story-snapshot.json: the one shape every skill reads about a story (D4 phase 3).
 *
 * Current data comes from Argus through the adapter; for an imported story, `history` adds what Jira said
 * (history reader: local mapping → Argus Jira block → archive). Acceptance criteria are collected from every
 * source with its origin; decomposing them into clauses stays with the story-analysis skill.
 * Attachment download URLs are left out on purpose: Argus serves them publicly, without auth.
 */
const crypto = require('crypto');
const { normalizeJira } = require('../../qa-workflow/lib/freshness/fingerprint');

const SCHEMA = 'story-snapshot/1';

/** The freshness hash: the same normalisation as the Jira-era hash, over the Argus content. */
function snapshotHash(s) {
  const acText = (s.ac.sources || []).filter((x) => x.kind !== 'description')
    .map((x) => x.text || (x.items || []).join('\n') || x.url || '').join('\n##\n');
  const canonical = normalizeJira({ summary: s.title, description: s.description, ac: acText,
    comments: (s.comments || []).map((c) => ({ id: String(c.id), body: c.body })) });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * @param {string|number} key  an Argus key (BS-31, breadfast.BS-31) or id
 * @param {{ argus: object, history?: object }} deps
 */
async function buildSnapshot(key, { argus, history }) {
  const { ref, item } = await argus.getIssue(key);
  const [state, comments, attachments, project, block] = await Promise.all([
    argus.stateOf(item), argus.listComments(item.id), argus.listAttachments(item.id), argus.getProject(ref.project), argus.jiraBlock(item.id),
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
  if (prd && prd.doc && prd.doc.kind === 'external') {
    ac.sources.push({ kind: 'prdDocLink', url: prd.doc.url, note: 'External spec (usually a Google Doc): read it with the Google Drive connector and record its text with the read time.' });
  }
  if (hist && hist.historical && (hist.historical.checklist || []).length) ac.sources.push({ kind: 'jiraChecklist', from: hist.jiraKey, items: hist.historical.checklist });

  const parentKey = item.parent ? (item.parent.identifier || item.parent.key || null) : null;
  const s = {
    schema: SCHEMA,
    fetchedAt: new Date().toISOString(),
    ref,
    type: type ? type.name : null,
    title: item.title,
    state,
    priority: item.priority || null,
    description: item.description || '',
    prd,
    ac,
    comments,
    attachments: (attachments || []).map((a) => ({ id: a.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, createdAt: a.createdAt })),
    links: argus.linksOf(item),
    parent: parentKey || item.parentId ? { key: parentKey, id: (item.parent && item.parent.id) || item.parentId || null } : null,
    children: argus.childrenOf(item),
    checklists: item.checklists || [],
    jira: block && block.key ? { key: block.key, historyStatus: hist ? hist.status : 'not-resolved' } : null,
    history: hist,
  };
  s.hash = snapshotHash(s);
  return s;
}

module.exports = { buildSnapshot, snapshotHash, SCHEMA };
