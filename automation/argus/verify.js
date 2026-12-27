'use strict';
/**
 * Read-back verification (D4 condition: every write is verified with a fresh read before success is reported).
 *
 * Argus's create answer lists `fieldValues: []` even when every field landed, and an issue read keeps custom
 * field values in `fields` ([{ fieldId, optionIds, value }]), not in `fieldValues` (both seen 27 Dec 2026).
 * So nothing here trusts a write's own answer: it re-reads the item and compares what was intended.
 *
 * A result is { ok, verified, ref, readBackAt, diff: [{ field, expected, actual }], warnings: [] }.
 * ok is false whenever anything differs. Text is compared after normalising line endings and trailing
 * spaces; if Argus dropped the two trailing spaces that make a markdown hard break, that is a warning.
 */

const norm = (s) => String(s ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
const sameSet = (a, b) => { const x = [...new Set(a || [])].map(String).sort(); const y = [...new Set(b || [])].map(String).sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };

/**
 * Compare an issue read back from Argus with what a write intended.
 * expected: { title?, description?, parentId?, prdId?, priority?, columnId?, labelIds? (must all be present),
 *             fields?: [{ fieldId, optionIds? , value? }] }
 */
function diffIssue(item, expected = {}) {
  const diff = []; const warnings = [];
  const d = (field, e, a) => diff.push({ field, expected: e, actual: a });
  if ('title' in expected && item.title !== expected.title) d('title', expected.title, item.title);
  if ('description' in expected) {
    if (norm(item.description) !== norm(expected.description)) d('description', norm(expected.description).slice(0, 200), norm(item.description).slice(0, 200));
    else if (/ {2}$/m.test(expected.description || '') && !/ {2}$/m.test(item.description || '')) warnings.push('description: Argus stored the text without the trailing double spaces, so markdown hard breaks may render as one paragraph');
  }
  if ('parentId' in expected && (item.parentId ?? null) !== (expected.parentId ?? null)) d('parentId', expected.parentId, item.parentId ?? null);
  if ('prdId' in expected) { const a = item.prd ? item.prd.id : (item.prdId ?? null); if ((a ?? null) !== (expected.prdId ?? null)) d('prdId', expected.prdId, a ?? null); }
  if ('priority' in expected && (item.priority ?? null) !== (expected.priority ?? null)) d('priority', expected.priority, item.priority ?? null);
  if ('columnId' in expected && Number(item.columnId) !== Number(expected.columnId)) d('columnId', expected.columnId, item.columnId);
  if (expected.labelIds) {
    const have = new Set((item.labelIds || []).map(Number));
    const missing = expected.labelIds.map(Number).filter((x) => !have.has(x));
    if (missing.length) d('labelIds', expected.labelIds, item.labelIds || []);
  }
  for (const f of expected.fields || []) {
    const got = (item.fields || []).find((x) => Number(x.fieldId) === Number(f.fieldId));
    if (!got) { d(`field ${f.fieldId}`, f, null); continue; }
    if (f.optionIds && !sameSet(got.optionIds, f.optionIds)) d(`field ${f.fieldId}${got.name ? ` (${got.name})` : ''}`, f.optionIds, got.optionIds || []);
    if ('value' in f && String(got.value ?? '') !== String(f.value ?? '')) d(`field ${f.fieldId}${got.name ? ` (${got.name})` : ''}`, f.value, got.value ?? null);
  }
  return { diff, warnings };
}

/** The checklist with this title on the item, items in position order. Two with the same title is a diff. */
function findChecklist(item, title) {
  const all = (item.checklists || []).filter((c) => norm(c.title) === norm(title));
  if (!all.length) return { checklist: null, duplicates: 0 };
  const sorted = (c) => ({ ...c, items: [...(c.items || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)) });
  return { checklist: sorted(all[0]), duplicates: all.length - 1 };
}

function diffChecklist(item, { title, items }) {
  const diff = [];
  const { checklist, duplicates } = findChecklist(item, title);
  if (!checklist) return { diff: [{ field: 'checklist', expected: title, actual: null }], warnings: [] };
  if (duplicates) diff.push({ field: 'checklist', expected: `one checklist "${title}"`, actual: `${duplicates + 1} checklists with that title` });
  const got = checklist.items.map((i) => norm(i.content));
  const want = items.map(norm);
  if (got.length !== want.length) diff.push({ field: 'checklist items', expected: want.length, actual: got.length });
  want.forEach((w, i) => { if (got[i] !== w) diff.push({ field: `checklist item ${i + 1}`, expected: w, actual: got[i] ?? null }); });
  return { diff, warnings: [] };
}

function diffComment(comments, { id, body }) {
  const c = (comments || []).find((x) => String(x.id) === String(id));
  if (!c) return { diff: [{ field: 'comment', expected: `comment ${id}`, actual: null }], warnings: [] };
  return { diff: norm(c.body) === norm(body) ? [] : [{ field: 'comment body', expected: norm(body).slice(0, 200), actual: norm(c.body).slice(0, 200) }], warnings: [] };
}

/** Shape a verification into the contract's WriteResult. */
function result(ref, { diff, warnings }, extra = {}) {
  return { ok: diff.length === 0, verified: diff.length === 0, ref, readBackAt: new Date().toISOString(), diff, warnings, ...extra };
}

module.exports = { diffIssue, diffChecklist, diffComment, findChecklist, result, norm };
