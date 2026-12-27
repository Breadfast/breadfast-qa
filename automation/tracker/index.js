'use strict';
/**
 * The tracker contract (D4). Skills and scripts call this, never Argus or Jira tools directly.
 *
 *   const tracker = require('./automation/tracker').createTracker();
 *   await tracker.whoami();                         // fails unless the Argus key is accepted
 *   const s = await tracker.snapshot('BS-31');      // story-snapshot.json content
 *   const h = await tracker.history('B10-63515');   // what Jira said, from local files and Argus; never Jira
 *
 * Current data: Argus (automation/argus/). History: automation/tracker/history.js.
 *
 * Writes (D4 phase 4). Every write:
 *   1. reads the target first and checks the write allowlist (D11, teams/<team>.json `tracker`); a refusal is
 *      a NOT_ALLOWED error before anything is sent;
 *   2. with { dry: true } stops there and returns what it would send;
 *   3. sends, then re-reads the item and compares (automation/argus/verify.js). It returns a WriteResult
 *      { ok, verified, ref, readBackAt, diff, warnings }: ok is false unless the fresh read matches.
 * Bugs are filed through automation/argus/file_bug.js and HLS checklists through automation/argus/post_hls.js,
 * which use these same rules; evidence goes through automation/argus/attach_files.js (it checks the allowlist too).
 */
const { createArgus, ArgusError } = require('../argus');
const { createHistory } = require('./history');
const { buildSnapshot, buildPrdSnapshot } = require('./snapshot');
const { fetchAttachments } = require('./attachments');
const verify = require('../argus/verify');
const team = require('../config/team');

const fail = (code, message) => new ArgusError({ code, method: 'WRITE', route: '', message });
/** "PRD 233", "PRD-233" or "prd:233" → 233; anything else → null. */
const prdIdOf = (key) => { const m = /^(?:PRD[\s-]?|prd:)(\d+)$/i.exec(String(key || '').trim()); return m ? Number(m[1]) : null; };
/** Columns that close an item whatever their stateType says (BS: "Cancelled" is stateType backlog). */
const CLOSED_NAMES = /^(cancelled|canceled|duplicate|not a bug)$/i;

/**
 * @param {object} [opts]  passed to createArgus and createHistory (apiKey, archiveDir, offline, includePeople…)
 * @param {object} [opts.argus]    an adapter to use instead of creating one (tests)
 * @param {object} [opts.history]  a history reader to use instead of creating one (tests)
 * @param {object|null} [opts.team] the team profile for the write allowlist; default: the selected team
 */
function createTracker(opts = {}) {
  const argus = opts.argus || createArgus(opts);
  const history = opts.history || createHistory({ ...opts, argus });
  let profile = opts.team;

  /** D11: throws NOT_ALLOWED unless the team may write to this project. */
  function guard(targetProject, { storyProject = null, allowProject = null } = {}) {
    if (profile === undefined) profile = team.loadTeam(); // throws a TeamProfileError naming the missing value
    if (!profile) throw fail('NOT_ALLOWED', 'no team profile selected: the write allowlist (D11) needs one');
    const c = team.checkWritable(profile, targetProject, { storyProject, allowProject });
    if (!c.ok) throw fail('NOT_ALLOWED', c.reason);
    return c;
  }

  /**
   * A PRD belongs to projects by id (prd.projectIds). The write is allowed when one of them is a project the
   * team may write to (its own, or one whose stories it tests).
   */
  async function guardPrd(prd, allowProject) {
    if (profile === undefined) profile = team.loadTeam();
    const t = team.trackerProfile(profile);
    const keys = [...new Set([...t.projects, ...t.storyProjects, ...(allowProject ? [allowProject] : [])])];
    const ids = new Map();
    for (const k of keys) { try { const p = await argus.getProject(k); if (p && p.project) ids.set(p.project.id, k); } catch { /* unreadable project: not writable */ } }
    const hit = (prd.projectIds || []).map((id) => ids.get(id)).find(Boolean);
    if (!hit) throw fail('NOT_ALLOWED', `PRD ${prd.id} belongs to no project in this team's write allowlist (${keys.join(', ')}). Pass --allow-project <KEY> only if you mean to write there.`);
    return hit;
  }

  /** Add a markdown comment to an issue (or to a PRD: "PRD <n>") and read it back. */
  async function addComment(key, body, { dry = false, allowProject = null } = {}) {
    if (!String(body || '').trim()) throw fail('INVALID', 'the comment is empty');
    const prdId = prdIdOf(key);
    if (prdId != null) {
      const ctx = await argus.prdContext(prdId);
      const ref = { platform: 'argus', kind: 'prd', key: `PRD ${prdId}`, id: prdId, project: await guardPrd({ ...(ctx.prd || {}), id: prdId }, allowProject), url: null };
      if (dry) return { ok: true, dry: true, ref, would: { route: `POST /prds/${prdId}/comments`, body } };
      const c = await argus.writes.addPrdComment(prdId, body);
      const fresh = await argus.prdContext(prdId);
      return verify.result(ref, verify.diffComment(fresh.comments, { id: c && c.id, body }), { commentId: c && c.id });
    }
    const { ref, item } = await argus.getIssue(key);
    guard(ref.project, { storyProject: ref.project, allowProject });
    if (dry) return { ok: true, dry: true, ref, would: { route: `POST /issues/${item.id}/comments`, body } };
    const c = await argus.writes.addComment(item.id, body);
    const comments = await argus.listComments(item.id);
    return verify.result(ref, verify.diffComment(comments, { id: c && c.id, body }), { commentId: c && c.id });
  }

  /**
   * Post a checklist (the HLS) on an issue: one item per entry, read back.
   * An identical checklist already there → { ok, unchanged }. A different one with the same title → CONFLICT,
   * unless { replace: true }, which edits it in place (changed items updated, new ones added, extra ones removed).
   */
  async function postChecklist(key, { title, items }, { dry = false, replace = false, allowProject = null } = {}) {
    if (!String(title || '').trim()) throw fail('INVALID', 'the checklist needs a title');
    if (!Array.isArray(items) || !items.length || items.some((i) => !String(i || '').trim())) throw fail('INVALID', 'the checklist needs at least one item, and no empty items');
    const { ref, item } = await argus.getIssue(key);
    guard(ref.project, { storyProject: ref.project, allowProject });
    const { checklist, duplicates } = verify.findChecklist(item, title);
    if (duplicates) throw fail('CONFLICT', `${ref.key} already has ${duplicates + 1} checklists titled "${title}"; tidy them by hand first`);
    const same = checklist && verify.diffChecklist(item, { title, items }).diff.length === 0;
    if (same) return { ok: true, verified: true, unchanged: true, ref, readBackAt: new Date().toISOString(), diff: [], warnings: [] };
    if (checklist && !replace) throw fail('CONFLICT', `${ref.key} already has a checklist "${title}" with different items; pass --replace to update it in place`);
    const plan = checklist
      ? { action: 'replace', checklistId: checklist.id,
        update: items.map((c, i) => ({ i, c })).filter(({ i, c }) => checklist.items[i] && verify.norm(checklist.items[i].content) !== verify.norm(c)).map(({ i, c }) => ({ itemId: checklist.items[i].id, content: c })),
        add: items.slice(checklist.items.length), remove: checklist.items.slice(items.length).map((x) => x.id) }
      : { action: 'create', add: items };
    if (dry) return { ok: true, dry: true, ref, would: plan };
    let checklistId = plan.checklistId;
    if (plan.action === 'create') { const c = await argus.writes.createChecklist(item.id, title); checklistId = c && c.id; }
    for (const u of plan.update || []) await argus.writes.updateChecklistItem(u.itemId, { content: u.content });
    for (const c of plan.add) await argus.writes.addChecklistItem(checklistId, c);
    for (const id of plan.remove || []) await argus.writes.deleteChecklistItem(id);
    const fresh = (await argus.getIssue(item.id)).item;
    return verify.result(ref, verify.diffChecklist(fresh, { title, items }), { checklistId, action: plan.action });
  }

  /**
   * Sub-items with type and column. `open` keeps those not in a completed column and not Cancelled / Duplicate /
   * Not a bug; columns such as "Bug Deferred", "Known issue" or "Non Reproducible" stay in, because whether they
   * still count is a human call: the column name is always shown. `type` filters by type name (e.g. "Bug").
   */
  async function children(key, { open = false, type = null } = {}) {
    const { ref, item } = await argus.getIssue(key);
    let list = argus.childrenWithState ? await argus.childrenWithState(item) : argus.childrenOf(item);
    list = list.filter((c) => !c.archived);
    if (type) list = list.filter((c) => String(c.type || '').toLowerCase() === String(type).toLowerCase());
    if (open) list = list.filter((c) => !(c.state && (c.state.stateType === 'completed' || CLOSED_NAMES.test(c.state.name))));
    return { ref, children: list };
  }

  /**
   * Delete one attachment by file name (cannot be undone): the name must match exactly one attachment, or pass
   * the attachment id. Read back: the attachment list no longer has it.
   */
  async function removeAttachment(key, filename, { id = null, dry = false, allowProject = null } = {}) {
    const { ref, item } = await argus.getIssue(key);
    guard(ref.project, { storyProject: ref.project, allowProject });
    const all = await argus.listAttachments(item.id);
    const hits = all.filter((a) => (id ? String(a.id) === String(id) : a.filename === filename));
    if (!hits.length) throw fail('NOT_FOUND', `${ref.key} has no attachment ${id ? `with id ${id}` : `named "${filename}"`}`);
    if (hits.length > 1) throw fail('CONFLICT', `${ref.key} has ${hits.length} attachments named "${filename}" (ids ${hits.map((a) => a.id).join(', ')}); pass --id`);
    const target = hits[0];
    if (dry) return { ok: true, dry: true, ref, would: { route: `DELETE /attachments/${target.id}`, filename: target.filename, sizeBytes: target.sizeBytes } };
    await argus.writes.deleteAttachment(target.id);
    const after = await argus.listAttachments(item.id);
    const still = after.some((a) => String(a.id) === String(target.id));
    return verify.result(ref, { diff: still ? [{ field: 'attachment', expected: `${target.filename} removed`, actual: 'still listed' }] : [], warnings: [] }, { removed: { id: target.id, filename: target.filename } });
  }

  /** Make a bug a sub-item of a story (same project, the parent not itself a sub-item), read back. */
  async function setParent(key, parentKey, { dry = false, allowProject = null } = {}) {
    const [{ ref, item }, { ref: pref, item: parent }] = await Promise.all([argus.getIssue(key), argus.getIssue(parentKey)]);
    if (ref.project !== pref.project) throw fail('INVALID', `${ref.key} and ${pref.key} are in different projects; Argus only nests items within one project`);
    if (parent.parentId != null) throw fail('INVALID', `${pref.key} is itself a sub-item; Argus does not nest deeper`);
    guard(ref.project, { storyProject: pref.project, allowProject });
    if ((item.parentId ?? null) === parent.id) return { ok: true, verified: true, unchanged: true, ref, readBackAt: new Date().toISOString(), diff: [], warnings: [] };
    if (dry) return { ok: true, dry: true, ref, would: { route: `PATCH /issues/${item.id}`, body: { parentId: parent.id } } };
    await argus.writes.updateIssue(item.id, { parentId: parent.id });
    const fresh = (await argus.getIssue(item.id)).item;
    return verify.result(ref, verify.diffIssue(fresh, { parentId: parent.id }), { parent: pref });
  }

  const api = {
    platform: 'argus',
    whoami: () => argus.requireAuth(),
    getItem: (key) => argus.getIssue(key),
    state: (item) => argus.stateOf(item),
    prdContext: (prdId) => argus.prdContext(prdId),
    listComments: (issueId) => argus.listComments(issueId),
    listAttachments: (issueId) => argus.listAttachments(issueId),
    links: (item) => argus.linksOf(item),
    children,
    search: (q, o) => argus.search(q, o),
    /** Live lookup through Argus's own Jira connection; for history prefer `history()`, which is local-first. */
    whereIs: (jiraKey, o) => argus.whereIs(jiraKey, o),
    history: (jiraKey) => history.resolve(jiraKey),
    /** An issue key, or "PRD <n>" for a story Argus imported as a PRD. docText: the external spec's recorded text. */
    snapshot: (key, { docText = null } = {}) => (prdIdOf(key) != null
      ? buildPrdSnapshot(prdIdOf(key), { argus, history, docText })
      : buildSnapshot(key, { argus, history, docText })),
    // writes (D4 phase 4)
    guard,
    addComment,
    postChecklist,
    setParent,
    removeAttachment,
    argus,
  };
  /** Download an issue's (and its PRD's) attachments into outDir, read what can be read, write manifest.json. */
  api.attachments = (key, o = {}) => fetchAttachments(api, key, o);
  return api;
}

module.exports = { createTracker };
