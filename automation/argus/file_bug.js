#!/usr/bin/env node
'use strict';
/**
 * File a bug in Argus the one correct way (D4 phase 4). Replaces automation/file_jira_bug.js (retired 27 Dec 2026).
 * Standard: docs/ai/bug-reporting.md (grounding gate, operator voice, marked evidence). Run /humanizer first.
 *
 *   npm run file-bug -- --spec <bug.json> --dry                 validate + show the payload, no write
 *   npm run file-bug -- --spec <bug.json>                       file it, attach the evidence, read it back
 *   npm run file-bug -- --spec <bug.json> --update BS-1500 [--attach] [--fields severity,category,…]
 *                                                               rewrite an existing bug's report (and fields)
 *   npm run file-bug -- --verify BS-1500                        audit an existing bug against the standard
 *   options: --allow-project <KEY> (D11 override) · --allow-duplicate
 *
 * THE ARGUS BUG SHAPE (decision D9: recommended, pending the operator's ratification)
 *   Argus has no Steps / Actual / Expected fields, so the report lives in the markdown DESCRIPTION, in the
 *   shape the squad has used since 23 Dec 2026 (BS-414): "**Steps :**" with "1-" lines, "**Actual Result :**",
 *   "**Expected Result :**", each line ending in two spaces (a markdown hard break). A mobile bug opens with
 *   an Environment block of version + build number only. Required fields on the Bug type: Bug type
 *   (System Bug | Live Bug), Bug Category, Severity, Testing Phase, Platform. Components are Argus labels.
 *   A story bug is a sub-item of the story, in the story's project; a live bug is standalone in the team's
 *   project and joins the team's live-bugs PRD. Environment (KSA/Egypt) and Huawei have no Argus field.
 *
 * Every field and option id is resolved BY NAME from the target project (GET /projects/{key}), because ids
 * differ between projects and a story bug is filed where its story lives (MA for the coupons stories).
 * Order: validate → resolve the parent and the project → write allowlist (D11) → duplicate check →
 * [--dry stops] → create → attach evidence (attach_files.js, which reads back and compares bytes) →
 * re-read the bug and compare every intended value. Exit 0 only when all of that matched.
 *
 * Spec (JSON; an array of specs is filed one by one):
 *   {
 *     "parent":      "BS-31",                 // the story; omit for a live bug
 *     "kind":        "live",                  // live bugs only, with "area": ["Pay"] and optional "platformTag": "BE"
 *     "combo":       "android-en",            // web | be | ios-en | ios-ar | android-en | android-ar
 *     "title":       "<the wrong behaviour, plainly>",   // the [System Testing][combo] / [Live][…] prefix is added
 *     "builds":      { "ios": {"version":"2026.31.0","build":"11084"}, "android": {…} },   // mobile only
 *     "language":    "Arabic",                // only when the bug is locale-specific
 *     "precondition":["…"],                   // only when genuinely needed to reproduce
 *     "stepList":    ["open …", "navigate to …", "check …"],
 *     "actual":      "…", "expected": "… should …",
 *     "severity":    "Major",                 // Blocker | Critical | High | Major | Minor | Enhancement
 *     "category":    "Functional",            // Functional | UI/UX | Performance | Change request | Security
 *     "testingPhase":"System testing",        // default: System testing (story) / Regression testing (live)
 *     "platform":    "Android",               // IOS | Android | BE | FE | Both (IOS,Android)
 *     "priority":    "high",                  // urgent | high | medium | low (default from severity)
 *     "components":  ["BCard"],               // Argus labels; default: the team profile's for this surface
 *     "related":     ["BS-69"],               // optional "Related :" line
 *     "attachments": ["…/actual-x.png", "…/design-x.png", "…/F-01-x.mp4"]
 *   }
 */
const fs = require('fs');
const path = require('path');

const ALLOWED = {
  severity: ['Blocker', 'Critical', 'High', 'Major', 'Minor', 'Enhancement'],
  category: ['Functional', 'UI/UX', 'Performance', 'Change request', 'Security'],
  testingPhase: ['System testing', 'Regression testing', 'Sanity testing', 'Production (Bug/Incidence)'],
  platform: ['IOS', 'Android', 'BE', 'FE', 'Both (IOS,Android)'],
  priority: ['urgent', 'high', 'medium', 'low'],
  combo: ['web', 'be', 'ios-en', 'ios-ar', 'android-en', 'android-ar'],
};
/** The Argus field names on the Bug type, and which spec value fills each. */
const FIELD_NAMES = { bugType: 'Bug type', category: 'Bug Category', severity: 'Severity', testingPhase: 'Testing Phase', platform: 'Platform', tester: 'Tester Assignee' };
const SEVERITY_TO_PRIORITY = { Blocker: 'urgent', Critical: 'high', High: 'high', Major: 'high', Minor: 'medium', Enhancement: 'low' };
const STORY_PREFIX = /^\[(System Testing|Live)\]/i;

const isLive = (spec) => spec.kind === 'live';
const isWeb = (spec) => spec.combo === 'web' || spec.combo === 'be';
const canon = (key, value) => {
  if (value == null) return value;
  const hit = (ALLOWED[key] || []).find((v) => v.toLowerCase() === String(value).trim().toLowerCase());
  return hit == null ? value : hit;
};
const categoryOf = (spec) => canon('category', spec.category || spec.bugType || 'Functional');

function titleOf(spec) {
  if (!isLive(spec)) return `[System Testing][${spec.combo}] ${spec.title}`;
  const tags = ['Live', ...[spec.area || []].flat(), spec.platformTag || spec.platform];
  return tags.filter(Boolean).map((x) => `[${x}]`).join('') + ' ' + spec.title;
}

/** The markdown report: Environment (mobile), Language, Precondition, Steps, Actual, Expected, Related. */
function buildDescription(spec) {
  const br = (lines) => lines.map((l, i) => (i < lines.length - 1 ? `${l}  ` : l)).join('\n');
  const blocks = [];
  const b = spec.builds || {};
  if (!isWeb(spec) && (b.ios || b.android)) {
    const env = ['**Environment :**'];
    if (b.ios) env.push(`IOS : Version: ${b.ios.version}`, `Build Number: ${b.ios.build}`);
    if (b.ios && b.android) env.push('');
    if (b.android) env.push(`Android : Version: ${b.android.version}`, `Build Number: ${b.android.build}`);
    blocks.push(br(env).replace(/  \n  \n/g, '  \n\n'));
  }
  if (spec.language) blocks.push(`**Language :** ${spec.language}`);
  if (spec.precondition && spec.precondition.length) blocks.push(br(['**Precondition :**', ...spec.precondition.map((p) => `- ${p}`)]));
  blocks.push(br(['**Steps :**', ...(spec.stepList || []).map((s, i) => `${i + 1}-${s}`)]));
  blocks.push(br(['**Actual Result :**', String(spec.actual || '').trim()]));
  blocks.push(br(['**Expected Result :**', String(spec.expected || '').trim()]));
  if (spec.related && spec.related.length) blocks.push(`**Related :** ${[spec.related].flat().join(', ')}`);
  return blocks.join('\n\n');
}

// Hedging / meta-commentary that makes a field read as machine-written (ported from the Jira filer).
const AI_TELLS = [
  /\bmeasured from the live\b/i, /\bso these are exact\b/i, /\brather than estimates\b/i,
  /\bnote for triage\b/i, /\bit is worth noting\b/i, /\bit should be noted\b/i,
  /\bthis (?:may|might) (?:well )?be\b/i, /\bplausibly\b/i, /\barguably\b/i,
  /\bin other words\b/i, /\bas such\b/i, /\bthat said\b/i, /\bfurthermore\b/i, /\bmoreover\b/i,
  /\bcomprehensive\b/i, /\brobust\b/i, /\bseamless\b/i, /\bdelve\b/i,
];

/** Validation that needs no network. Returns { errors, warn }; any error stops before a write. */
function validate(spec) {
  const errors = []; const warn = [];
  const need = isLive(spec)
    ? ['combo', 'title', 'actual', 'expected', 'severity', 'platform', 'area']
    : ['parent', 'combo', 'title', 'actual', 'expected', 'severity', 'platform'];
  for (const k of need) {
    const v = spec[k];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) errors.push(`missing required: ${k}`);
  }
  if (isLive(spec) && spec.parent) errors.push('a live bug is standalone: drop `parent`');
  if (spec.description) errors.push('do not pass `description`: the script builds it from stepList / actual / expected');
  if (spec.steps) errors.push('pass `stepList` (an array); a pre-assembled `steps` block is not accepted');
  if (spec.environment) warn.push('Argus has no Environment field (D9); "environment" is ignored');
  if (spec.squad) warn.push('Argus has no Squad field: the project is the squad; "squad" is ignored');
  for (const [k, list] of Object.entries(ALLOWED)) {
    const v = k === 'category' ? (spec.category || spec.bugType) : spec[k];
    if (v != null && !list.some((x) => x.toLowerCase() === String(v).trim().toLowerCase())) {
      errors.push(`${k} = "${v}" is not an Argus option. Allowed: ${list.map((x) => `"${x}"`).join(' | ')}`);
    }
  }
  if (spec.title) {
    if (/\bAC-?\d+/i.test(spec.title)) errors.push('title contains an AC number: forbidden in the title and in every field');
    if (STORY_PREFIX.test(spec.title)) errors.push('title must NOT include the [System Testing]/[Live] prefix: it is added from combo / area');
    if (spec.title.length < 25) warn.push(`title is short (${spec.title.length} chars): it must describe the defect on its own`);
  }
  const steps = (spec.stepList || []).join('\n');
  for (const [k, v] of Object.entries({ steps, actual: spec.actual, expected: spec.expected })) {
    if (v && /\bAC-?\d+/i.test(v)) errors.push(`${k} contains an AC number: quote the AC's wording instead`);
    if (v && /severity\s*[:=]/i.test(v)) errors.push(`${k} restates Severity: it belongs in the field only`);
  }
  if (!(spec.stepList && spec.stepList.length)) errors.push('missing required: stepList');
  const hasBuilds = !!(spec.builds && (spec.builds.ios || spec.builds.android));
  if (isWeb(spec) && hasBuilds) errors.push('web and backend bugs carry NO Environment block: drop `builds`');
  if (spec.combo && !isWeb(spec) && !hasBuilds) errors.push('mobile bugs need `builds`, e.g. {"ios":{"version":"2026.31.0","build":"11084"}}');
  for (const p of ['ios', 'android']) {
    const v = spec.builds && spec.builds[p];
    if (v && (!v.version || !v.build)) errors.push(`builds.${p} needs both "version" and "build"`);
    if (v) for (const extra of Object.keys(v).filter((x) => !['version', 'build'].includes(x))) errors.push(`builds.${p}.${extra}: the Environment block holds version and build number ONLY`);
  }
  if (spec.language && !/-ar$/.test(spec.combo || '')) warn.push(`language "${spec.language}" is set but combo is "${spec.combo}": add it only when the bug is locale-specific`);
  if (spec.precondition && spec.precondition.length) warn.push('precondition present: omit it unless it is genuinely mandatory to reproduce');
  for (const k of ['actual', 'expected']) {
    const v = spec[k] || '';
    const tell = AI_TELLS.find((re) => re.test(v));
    if (tell) warn.push(`${k} reads as machine-written ("${(v.match(tell) || [''])[0]}"): state the fact plainly`);
    const words = v.split(/\s+/).filter(Boolean).length;
    if (words > 50) warn.push(`${k} is ${words} words: the operator's own bugs are one short line; move measurements to the story artifacts`);
    if (/^\s*(?:I |We )/m.test(v)) warn.push(`${k} is written in the first person: describe the behaviour, not the tester`);
    const lab = v.match(/rgb\(|#[0-9a-f]{6}\b|font-weight|\bink ratio\b|\bmedian stem\b|\bcomputed style\b/i);
    if (lab) warn.push(`${k} contains a measurement ("${lab[0]}"): keep it in visual-findings.md / defects.md`);
  }
  if (spec.expected && !/\bshould\b/i.test(spec.expected)) warn.push('expected does not use "should": the standard is one line with "should"');
  const att = spec.attachments || [];
  if (!att.length) errors.push('NO ATTACHMENTS: every bug needs the actual screenshot, the design frame (when a design exists) and a screen recording, each marked');
  const missing = att.filter((f) => !fs.existsSync(f));
  if (missing.length) errors.push('attachment file(s) not found: ' + missing.join(', '));
  const names = att.map((f) => path.basename(f).toLowerCase());
  if (att.length && !names.some((n) => n.startsWith('actual-'))) warn.push('no `actual-*` screenshot among the attachments');
  if (att.length && !names.some((n) => /\.(mp4|webm|mov)$/.test(n))) warn.push('no screen recording among the attachments: strongly expected');
  if (names.some((n) => /^(image|screenshot|video)\d*\./.test(n))) errors.push('generic attachment name (image1.png / video.webm): use actual-<slug>.png, design-<slug>.png, F-0N-<slug>.mp4');
  for (const f of att) if (path.extname(f).toLowerCase() === '.webm') warn.push(`${path.basename(f)} is .webm: convert to .mp4 so it previews inline`);
  return { errors, warn };
}

/** The Bug type's field and option ids in one project, by name. Throws on anything it cannot resolve. */
function resolveSchema(project, spec, components) {
  const errors = [];
  const bugType = (project.issueTypes || []).find((t) => String(t.name).toLowerCase() === 'bug');
  if (!bugType) return { errors: ['this project has no "Bug" issue type'] };
  const fields = (project.customFields || []).filter((f) => Number(f.issueTypeId) === Number(bugType.id));
  const field = (name) => fields.find((f) => String(f.name).toLowerCase() === name.toLowerCase());
  const option = (name, value) => {
    const f = field(name);
    if (!f) { errors.push(`the Bug type has no "${name}" field in this project`); return null; }
    const o = (f.options || []).find((x) => String(x.name ?? x.label ?? x.value).trim().toLowerCase() === String(value).trim().toLowerCase());
    if (!o) { errors.push(`"${name}" has no option "${value}" in this project (options: ${(f.options || []).map((x) => x.name ?? x.label ?? x.value).join(', ')})`); return null; }
    return { fieldId: f.id, optionIds: [o.id] };
  };
  const fieldValues = [
    option(FIELD_NAMES.bugType, isLive(spec) ? 'Live Bug' : 'System Bug'),
    option(FIELD_NAMES.category, categoryOf(spec)),
    option(FIELD_NAMES.severity, canon('severity', spec.severity)),
    option(FIELD_NAMES.testingPhase, canon('testingPhase', spec.testingPhase) || (isLive(spec) ? 'Regression testing' : 'System testing')),
    option(FIELD_NAMES.platform, canon('platform', spec.platform)),
  ].filter(Boolean);
  const required = fields.filter((f) => f.isRequired).map((f) => f.id);
  const unset = required.filter((id) => !fieldValues.some((v) => v.fieldId === id));
  if (unset.length) errors.push(`the project requires field(s) this filer does not fill: ${unset.map((id) => fields.find((f) => f.id === id).name).join(', ')}`);
  const labels = (project.labels || []);
  const labelIds = [];
  for (const c of components || []) {
    const l = labels.find((x) => String(x.name).toLowerCase() === String(c).toLowerCase());
    if (!l) errors.push(`no Argus label "${c}" (components are labels; check the name)`); else labelIds.push(l.id);
  }
  const tester = field(FIELD_NAMES.tester);
  return { errors, typeId: bugType.id, fieldValues, labelIds, testerFieldId: tester ? tester.id : null };
}

/**
 * Everything up to the write, with no side effects: the target project, the payload and what the read-back
 * must find. deps: { argus, profile, team } (team = automation/config/team.js).
 */
async function prepare(spec, { argus, profile, team }, { allowProject = null, allowDuplicate = false } = {}) {
  const { errors, warn } = validate(spec);
  if (errors.length) return { errors, warn };
  let defaults;
  try { defaults = team.trackerBugDefaults(profile, spec); } catch (e) { return { errors: [e.message], warn }; }
  let project; let parent = null; let storyProject = null;
  if (!isLive(spec)) {
    let got;
    try { got = await argus.getIssue(spec.parent); } catch (e) { return { errors: [`parent ${spec.parent}: ${e.code || ''} ${e.message}`], warn }; }
    parent = got;
    project = got.ref.project; storyProject = project;
    if (got.item.parentId != null) errors.push(`parent ${spec.parent} is itself a sub-item; a bug goes under the story`);
  } else {
    project = defaults.defaultProject;
  }
  const allowed = team.checkWritable(profile, project, { storyProject, allowProject });
  if (!allowed.ok) errors.push(allowed.reason);
  if (errors.length) return { errors, warn };
  const p = await argus.getProject(project);
  const schema = resolveSchema(p, spec, defaults.components);
  if (schema.errors.length) return { errors: schema.errors.map((e) => `${project}: ${e}`), warn };
  const me = await argus.requireAuth();
  const title = titleOf(spec);
  // duplicate check: the same title already under the story (system) or in the project (live)
  let dupes = [];
  if (parent) dupes = (parent.item.subtasks || []).filter((s) => !s.archived && s.title === title).map((s) => s.identifier);
  else dupes = (await argus.search(title, { project, limit: 50 })).filter((r) => !r.archived && r.title === title).map((r) => r.ref.key);
  if (dupes.length && !allowDuplicate) return { errors: [`a bug with this exact title already exists: ${dupes.join(', ')}. Update it with --update ${dupes[0]}, or pass --allow-duplicate`], warn };
  const priority = canon('priority', spec.priority) || SEVERITY_TO_PRIORITY[canon('severity', spec.severity)];
  const fieldValues = [...schema.fieldValues];
  if (schema.testerFieldId && spec.testerAssignee !== false && me.userId) fieldValues.push({ fieldId: schema.testerFieldId, value: me.userId });
  const payload = { typeId: schema.typeId, title, description: buildDescription(spec), priority, labelIds: schema.labelIds, fieldValues };
  if (parent) payload.parentId = parent.item.id;
  if (isLive(spec)) payload.prdId = defaults.livePrdId;
  const expected = { title, description: payload.description, priority, labelIds: schema.labelIds,
    parentId: payload.parentId ?? null, ...(payload.prdId ? { prdId: payload.prdId } : {}), fields: fieldValues };
  return { errors: [], warn, project, payload, expected, parent: parent && parent.ref, allowed: allowed.reason };
}

function printList(label, list) { if (list.length) console.log(`${label}\n` + list.map((x) => `  - ${x}`).join('\n')); }

/** Create one bug. Returns { ok, key, result }. deps also takes attach(key, files) → exit code. */
async function create(spec, deps, opts = {}) {
  const prep = await prepare(spec, deps, opts);
  printList('Warnings:', prep.warn || []);
  if (prep.errors.length) { printList('Not filed. Fix these first:', prep.errors); return { ok: false, errors: prep.errors }; }
  console.log(`Target: ${prep.project}${prep.parent ? ` under ${prep.parent.key}` : ' (standalone live bug)'} · allowed as ${prep.allowed}`);
  if (opts.dry) {
    console.log('--dry: payload (nothing sent):\n' + JSON.stringify(prep.payload, null, 2));
    return { ok: true, dry: true, payload: prep.payload };
  }
  const created = await deps.argus.writes.createIssue(prep.project, prep.payload);
  const id = created && created.id;
  if (!id) { console.log('Argus answered without an id: read the project before retrying, the bug may exist.'); return { ok: false }; }
  const fresh0 = (await deps.argus.getIssue(id));
  const key = fresh0.ref.key;
  console.log(`Created ${key} → ${fresh0.ref.url}`);
  const attachCode = await deps.attach(key, spec.attachments || []);
  const { item } = await deps.argus.getIssue(id);
  const v = require('./verify').diffIssue(item, prep.expected);
  report(key, item, v, attachCode);
  return { ok: v.diff.length === 0 && attachCode === 0, key, diff: v.diff, attachCode };
}

function report(key, item, v, attachCode) {
  console.log(`Read back ${key}: title ${JSON.stringify(item.title)}`);
  for (const f of (item.fields || []).filter((x) => (x.optionIds && x.optionIds.length) || x.value)) console.log(`  ${f.name}: ${f.optionIds && f.optionIds.length ? f.optionIds.join(',') : '(set)'}`);
  printList('Warnings:', v.warnings);
  if (v.diff.length) printList(`NOT VERIFIED: ${v.diff.length} value(s) differ from what was sent:`, v.diff.map((d) => `${d.field}: expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.actual)}`));
  if (attachCode !== 0) console.log('Evidence upload did NOT verify (see the attach output above).');
  if (!v.diff.length && attachCode === 0) console.log(`Verified: every value and every attachment read back on ${key}.`);
}

/** Rewrite an existing bug's title + description (and the listed fields), optionally add evidence; read back. */
async function update(key, spec, deps, { attachFiles = false, fields = [], allowProject = null } = {}) {
  const { item, ref } = await deps.argus.getIssue(key);
  const s = { ...spec, parent: spec.parent || null };
  const prep = await prepare(isLive(s) ? s : { ...s, parent: s.parent || (item.parent && item.parent.identifier) }, deps, { allowProject, allowDuplicate: true });
  printList('Warnings:', prep.warn || []);
  if (prep.errors.length) { printList('Not updated. Fix these first:', prep.errors); return { ok: false }; }
  if (prep.project !== ref.project) { console.log(`${key} is in ${ref.project}, the spec targets ${prep.project}: not updated`); return { ok: false }; }
  await deps.argus.writes.updateIssue(item.id, { title: prep.payload.title, description: prep.payload.description });
  const keep = new Set(fields.map((f) => FIELD_NAMES[f]).filter(Boolean).map((n) => n.toLowerCase()));
  const unknown = fields.filter((f) => !FIELD_NAMES[f]);
  if (unknown.length) console.log(`  ! --fields: ${unknown.join(', ')} not one of ${Object.keys(FIELD_NAMES).join(', ')}`);
  const project = await deps.argus.getProject(ref.project);
  const names = Object.fromEntries((project.customFields || []).map((f) => [f.id, String(f.name).toLowerCase()]));
  const toSet = prep.expected.fields.filter((f) => keep.has(names[f.fieldId]));
  for (const f of toSet) await deps.argus.writes.setField(item.id, f.fieldId, f.optionIds ? { optionIds: f.optionIds } : { value: f.value });
  const attachCode = attachFiles ? await deps.attach(key, spec.attachments || []) : 0;
  const fresh = (await deps.argus.getIssue(item.id)).item;
  const v = require('./verify').diffIssue(fresh, { title: prep.payload.title, description: prep.payload.description, fields: toSet });
  report(key, fresh, v, attachCode);
  return { ok: v.diff.length === 0 && attachCode === 0, key, diff: v.diff };
}

/** Audit a filed bug against the standard. Returns { ok, problems }. */
async function audit(key, deps) {
  const { item } = await deps.argus.getIssue(key);
  const problems = [];
  const d = item.description || '';
  for (const h of ['**Steps :**', '**Actual Result :**', '**Expected Result :**']) if (!d.includes(h)) problems.push(`description has no ${h} section`);
  if (/\bAC-?\d+/i.test(`${item.title}\n${d}`)) problems.push('an AC number appears in the title or description');
  if (!STORY_PREFIX.test(item.title || '')) problems.push('title has no [System Testing][…] or [Live][…] prefix');
  for (const name of ['Bug type', 'Bug Category', 'Severity', 'Testing Phase', 'Platform']) {
    const f = (item.fields || []).find((x) => x.name === name);
    if (!f || !(f.optionIds && f.optionIds.length)) problems.push(`field "${name}" is not set`);
  }
  const att = await deps.argus.listAttachments(item.id);
  const names = att.map((a) => String(a.filename).toLowerCase());
  if (!names.some((n) => n.startsWith('actual-'))) problems.push('no actual-* screenshot attached');
  if (!names.some((n) => /\.(mp4|mov|webm)$/.test(n))) problems.push('no screen recording attached');
  console.log(problems.length ? `${key}: ${problems.length} problem(s)\n` + problems.map((p) => `  - ${p}`).join('\n') : `${key}: conforms to the standard`);
  return { ok: !problems.length, problems };
}

async function main(argv, deps = {}) {
  const arg = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
  const has = (f) => argv.includes(f);
  const usage = 'usage: file-bug --spec <bug.json> [--dry] [--allow-project <KEY>] [--allow-duplicate]\n'
    + '       file-bug --spec <bug.json> --update <KEY> [--attach] [--fields severity,category,…]\n'
    + '       file-bug --verify <KEY>';
  const team = deps.team || require('../config/team');
  const argus = deps.argus || require('./index').createArgus();
  const attach = deps.attach || (async (key, files) => require('./attach_files').main([key, ...files]));
  const verifyKey = arg('--verify');
  if (verifyKey) return (await audit(verifyKey, { argus })).ok ? 0 : 1;
  const specPath = arg('--spec');
  if (!specPath) { console.error(usage); return 2; }
  let specs;
  try { specs = [JSON.parse(fs.readFileSync(specPath, 'utf8'))].flat(); } catch (e) { console.error(`cannot read ${specPath}: ${e.message}`); return 2; }
  let profile;
  try { profile = deps.profile || team.loadTeam(); } catch (e) { console.error(e.message); return 2; }
  const ctx = { argus, profile, team, attach };
  const opts = { dry: has('--dry'), allowProject: arg('--allow-project'), allowDuplicate: has('--allow-duplicate') };
  const updateKey = arg('--update');
  if (updateKey) {
    if (specs.length !== 1) { console.error(`--update takes exactly one spec, got ${specs.length}`); return 2; }
    const fields = (arg('--fields') || '').split(',').map((x) => x.trim()).filter(Boolean);
    return (await update(updateKey, specs[0], ctx, { attachFiles: has('--attach'), fields, allowProject: opts.allowProject })).ok ? 0 : 1;
  }
  let ok = true;
  for (const spec of specs) ok = (await create(spec, ctx, opts)).ok && ok;
  return ok ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; })
    .catch((e) => { console.error(`file-bug: ${e.code ? e.code + ': ' : ''}${e.message}`); process.exitCode = 1; });
}

module.exports = { validate, buildDescription, titleOf, resolveSchema, prepare, create, update, audit, main, ALLOWED, FIELD_NAMES };
