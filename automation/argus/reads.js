'use strict';
/**
 * Argus read operations (D4 phase 2). Every function only reads; writes arrive in phase 4.
 *
 * Shapes follow the live API (checked 27 Dec 2026) and its OpenAPI reference (/docs/json):
 *   - GET /projects/{key}/issues/{n} returns the full issue (links, subtasks, checklists, fields, prd, parent)
 *   - GET /issues/{id}/jira answers 200 with { panel: null } for an issue that was not imported from Jira
 *   - GET /issues/{id}/feed is paginated: { items, nextCursor }
 *   - a PRD's `document` is { id, projectRef } or null; its `url` is an external link (e.g. a Google Doc) or null
 *   - GET /projects/{key}/jira/search goes through Argus's own Jira connection; an empty answer is NOT proof
 *     that a key is absent (transient empty answers were seen on 27 Dec 2026)
 */
const { parseIssueRef, isJiraKey } = require('./keys');
const { ArgusError } = require('./client');

const invalid = (message) => new ArgusError({ code: 'INVALID', route: '', message });

/**
 * @param {ReturnType<import('./client').createClient>} client
 * @param {{ team?: string, lookupProject?: string, sleep?: Function, lookupAttempts?: number }} [opts]
 *   team: the team slug in web URLs (argus.breadfast.app/<team>/issue/<KEY>), default "breadfast"
 *   lookupProject: any project the key can see, used as the path of the Jira lookup route, default "BS"
 */
function createReads(client, opts = {}) {
  const team = opts.team || 'breadfast';
  const lookupProject = opts.lookupProject || 'BS';
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const lookupAttempts = opts.lookupAttempts ?? 3;
  const projects = new Map();

  const issueUrl = (key) => `${client.webBase}/${team}/issue/${key}`;
  const refOf = (item) => ({ platform: 'argus', kind: 'issue', key: item.identifier, id: item.id,
    project: String(item.identifier || '').split('-')[0], url: issueUrl(item.identifier) });

  /** A project's board columns, issue types, custom fields and labels (cached per run). */
  async function getProject(key) {
    if (!projects.has(key)) projects.set(key, client.get(`/projects/${encodeURIComponent(key)}`));
    return projects.get(key);
  }

  /** "BS-31", "breadfast.BS-31" or a numeric id → { ref, item }. */
  async function getIssue(keyOrId) {
    if (typeof keyOrId === 'number' || /^\d+$/.test(String(keyOrId))) {
      const item = await client.get(`/issues/${Number(keyOrId)}`);
      return { ref: refOf(item), item };
    }
    const k = parseIssueRef(keyOrId);
    if (!k) throw invalid(`not an Argus issue key: "${keyOrId}"`);
    const item = await client.get(`/projects/${encodeURIComponent(k.projectRef)}/issues/${k.seq}`);
    return { ref: refOf(item), item };
  }

  /** The board column (the state) an issue sits in: { id, name, stateType } or null. */
  async function stateOf(item) {
    const project = String(item.identifier || '').split('-')[0];
    const p = await getProject(project);
    const col = (p.columns || []).find((c) => c.id === item.columnId);
    return col ? { id: col.id, name: col.name, stateType: col.stateType } : null;
  }

  /** The read-only Jira snapshot Argus keeps for an imported issue, or null when it was not imported. */
  async function jiraBlock(issueId) {
    const r = await client.get(`/issues/${Number(issueId)}/jira`);
    return (r && r.panel) || null;
  }

  /** Every comment on an issue, oldest first, following the feed's cursor to the end. */
  async function listComments(issueId) {
    const out = [];
    let cursor;
    for (let page = 0; page < 200; page++) {
      const r = await client.get(`/issues/${Number(issueId)}/feed`, { limit: 100, cursor });
      for (const e of (r && r.items) || []) {
        if (e && e.kind === 'comment') {
          out.push({ id: e.id, createdAt: e.createdAt, editedAt: e.editedAt || null, author: e.actorName || null,
            body: e.body == null ? '' : String(e.body), replyToId: e.replyToId || null,
            importedFromJira: !!e.jiraUrl, jiraUrl: e.jiraUrl || null });
        }
      }
      cursor = r && r.nextCursor;
      if (!cursor) break;
    }
    return out.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  /**
   * Argus answers with a RELATIVE download path ("/attachments/<id>/raw"); fetch() cannot use it as it is.
   * Resolve it against the API base so every consumer gets a URL it can download.
   */
  const resolveUrl = (u) => { try { return new URL(u, client.apiBase + '/').href; } catch { return u; } };
  const absolute = (list) => (Array.isArray(list) ? list : []).map((a) => (a && a.url ? { ...a, url: resolveUrl(a.url) } : a));

  /** [{ id, filename, contentType, sizeBytes, createdAt, url }], url absolute. Download URLs are public: never share them. */
  async function listAttachments(issueId) {
    return absolute(await client.get(`/issues/${Number(issueId)}/attachments`));
  }

  /** Issue links: [{ kind, direction, target: { key, id, title } }]. */
  function linksOf(item) {
    return (item.links || []).map((l) => ({ kind: l.kind, direction: l.direction,
      target: l.issue ? { key: l.issue.identifier, id: l.issue.id, title: l.issue.title } : null }));
  }

  /** Sub-items (child bugs, sub-tasks), archived ones included and flagged. */
  function childrenOf(item) {
    return (item.subtasks || []).map((s) => ({ key: s.identifier, id: s.id, title: s.title, typeId: s.typeId,
      columnId: s.columnId, archived: !!s.archived }));
  }

  /**
   * Sub-items with their type name and board column. The column's stateType is NOT a reliable open/closed
   * signal (in BS, "Cancelled", "Non Reproducible" and "Bug Deferred" are stateType "backlog" and "PM Review" is
   * "completed"), so the column name is returned too and the caller decides what counts as open.
   */
  async function childrenWithState(item) {
    const children = childrenOf(item);
    if (!children.length) return children;
    const p = await getProject(String(item.identifier || '').split('-')[0]);
    const types = new Map(((p && p.issueTypes) || []).map((t) => [t.id, t.name]));
    const cols = new Map(((p && p.columns) || []).map((c) => [c.id, { name: c.name, stateType: c.stateType }]));
    return children.map((c) => ({ ...c, type: types.get(c.typeId) || null, state: cols.get(c.columnId) || null }));
  }

  /** Text search inside one project. */
  async function search(q, { project = lookupProject, limit = 20 } = {}) {
    const r = await client.get(`/projects/${encodeURIComponent(project)}/issues/search`, { q, limit });
    return (Array.isArray(r) ? r : []).map((i) => ({ ref: refOf(i), title: i.title, archived: !!i.archived, prdId: i.prdId ?? null, parentId: i.parentId ?? null }));
  }

  /**
   * A PRD with what QA needs from it: its stories, comments, attachments and its spec.
   * doc is { kind: "argus", id, title, markdown, version, updatedAt } for an Argus doc,
   *        { kind: "external", url } for a link (a Google Doc is read with the Google Drive connector),
   *        or null when the PRD has neither.
   */
  async function prdContext(prdId) {
    const id = Number(prdId);
    const [prd, issues, comments, attachments] = await Promise.all([
      client.get(`/prds/${id}`), client.get(`/prds/${id}/issues`), client.get(`/prds/${id}/comments`), client.get(`/prds/${id}/attachments`),
    ]);
    let doc = null;
    if (prd && prd.document && prd.document.id) {
      const projectRef = prd.document.projectRef || lookupProject;
      const d = await client.get(`/projects/${encodeURIComponent(projectRef)}/documents/${Number(prd.document.id)}`);
      doc = { kind: 'argus', id: d.id, title: d.title, markdown: d.content == null ? '' : String(d.content), version: d.version, updatedAt: d.updatedAt };
    } else if (prd && prd.url) {
      doc = { kind: 'external', url: prd.url };
    }
    return {
      ref: { platform: 'argus', kind: 'prd', id, title: prd && prd.title },
      prd,
      stories: (Array.isArray(issues) ? issues : []).map((i) => ({ key: i.identifier, id: i.id, title: i.title, type: i.typeName, state: i.columnName })),
      comments: Array.isArray(comments) ? comments : [],
      attachments: absolute(attachments),
      doc,
    };
  }

  /** Argus docs linked to an issue: [{ documentId, title, archived }]. */
  async function docsForIssue(projectKey, issueId) {
    const r = await client.get(`/projects/${encodeURIComponent(projectKey)}/documents/for-issue/${Number(issueId)}`);
    return Array.isArray(r) ? r : [];
  }

  /** An Argus doc's exported text: { filename, mimeType, content, version, exportedAt }. */
  async function exportDoc(projectKey, documentId) {
    return client.get(`/projects/${encodeURIComponent(projectKey)}/documents/${Number(documentId)}/export`);
  }

  /**
   * Where a Jira key went, according to Argus's own record. Never inferred.
   *   { status: "issue", jiraKey, argusKey, projectRef, id? , jira }   (id when resolveId is set; "restricted" on 403)
   *   { status: "prd", jiraKey, prdId, jira }
   *   { status: "not-imported", jiraKey, jira }        Jira knows the key; Argus holds no copy
   *   { status: "no-record", jiraKey, attempts, note } nothing came back, even after retries
   * Throws ArgusError when the lookup itself fails (and keeps failing).
   */
  async function whereIs(jiraKey, { resolveId = false } = {}) {
    if (!isJiraKey(jiraKey)) throw invalid(`not a Jira key: "${jiraKey}"`);
    let hit = null;
    let attempts = 0;
    while (attempts < lookupAttempts && !hit) {
      attempts++;
      const r = await client.get(`/projects/${encodeURIComponent(lookupProject)}/jira/search`, { q: jiraKey });
      hit = (Array.isArray(r) ? r : []).find((x) => x && x.key === jiraKey) || null;
      if (!hit && attempts < lookupAttempts) await sleep(700 * attempts);
    }
    if (!hit) {
      return { status: 'no-record', jiraKey, attempts,
        note: 'Argus returned no record. This is not proof of absence: the key may be deleted or hidden in Jira, '
          + 'Argus\'s Jira connection may be unavailable, or the search failed transiently. Use the local mapping and archive.' };
    }
    const jira = { summary: hit.summary, status: hit.status, type: hit.type };
    if (hit.issue) {
      const project = String(hit.issue.ref).split('.').pop();
      const out = { status: 'issue', jiraKey, argusKey: `${project}-${hit.issue.sequenceNumber}`, projectRef: hit.issue.ref, jira };
      if (resolveId) {
        try { const { item } = await getIssue(`${hit.issue.ref}-${hit.issue.sequenceNumber}`); out.id = item.id; }
        catch (e) { if (e.code === 'FORBIDDEN') { out.status = 'restricted'; out.note = 'Argus has this issue but the key cannot read it (403).'; } else throw e; }
      }
      return out;
    }
    if (hit.prd) return { status: 'prd', jiraKey, prdId: hit.prd.id, projectRef: hit.prd.ref, jira };
    return { status: 'not-imported', jiraKey, jira };
  }

  return { getProject, getIssue, stateOf, jiraBlock, listComments, listAttachments, linksOf, childrenOf, childrenWithState, search, prdContext, docsForIssue, exportDoc, whereIs, issueUrl };
}

module.exports = { createReads };
