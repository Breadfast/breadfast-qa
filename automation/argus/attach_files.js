#!/usr/bin/env node
'use strict';

/**
 * Attach local files (bug evidence) to an Argus issue through the Argus REST API.
 *
 *   node automation/argus/attach_files.js BS-414 <file> [<file> ...] [--dry] [--replace]
 *   npm run argus-attach -- BS-414 ~/Downloads/BS-414/*.png ~/Downloads/BS-414/*.mp4
 *
 * Why a script: the claude.ai Argus connector takes a file only as base64 inside the tool call or
 * as a public URL, so evidence on disk cannot reach an issue through it. This sends the bytes
 * straight from disk; they never pass through the agent.
 *
 * Auth: a personal API key in the `x-api-key` header, from env ARGUS_API_KEY or `argusApiKey` in
 * automation/config/credentials.local.js (gitignored). Create it at
 * https://argus.breadfast.app/account/api-keys. It is shown once and carries your own permissions.
 * Never paste it into chat, an issue, a comment or a tracked file.
 *
 * Steps (API reference: https://argus-api.breadfast.app/docs):
 *   1. GET  /me                         the key must resolve to a signed-in user
 *   2. GET  /projects/<KEY>/issues/<n>  BS-414 -> numeric issue id
 *   3. GET  /issues/<id>/attachments    plan each file:
 *        same name + same size already attached -> skip (a re-run never duplicates)
 *        same name, different size              -> refused, unless --replace
 *        otherwise                              -> upload
 *   4. POST /issues/<id>/attachments    multipart, field "file", Content-Type from the extension
 *      PUT  /attachments/<publicId>     the --replace path (keeps the attachment, swaps the file)
 *   5. GET  /issues/<id>/attachments    read back: every file listed with its name, size and type
 *   6. GET  <attachment url>            download every file back and compare SHA-256 with disk
 *
 * --dry stops after step 3 and prints the plan. Exit 0 = every file verified; 1 = anything else;
 * 2 = bad arguments. An HTTP 200/201 alone is never reported as success.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.pdf': 'application/pdf', '.zip': 'application/zip',
  '.txt': 'text/plain', '.log': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.html': 'text/html',
  '.json': 'application/json', '.har': 'application/json',
};
const FLAGS = new Set(['--dry', '--replace', '--help', '-h']);

// parseIssueRef lives in keys.js (shared with the read adapter); re-exported below for existing callers.
const { parseIssueRef } = require('./keys');

function mimeFor(name) {
  return MIME[path.extname(name).toLowerCase()] || null;
}

/**
 * Decide what to do with each local file given the issue's current attachments.
 * files: [{ name, size }]  existing: [{ id, filename, sizeBytes }]
 */
function planActions(files, existing, { replace = false } = {}) {
  return files.map(f => {
    const sameName = existing.filter(a => a.filename === f.name);
    const identical = sameName.find(a => a.sizeBytes === f.size);
    if (identical) return { ...f, action: 'skip', target: identical };
    if (sameName.length) return { ...f, action: replace ? 'replace' : 'conflict', target: sameName[0] };
    return { ...f, action: 'upload' };
  });
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function usage(msg) {
  if (msg) console.error(`ERROR: ${msg}\n`);
  console.error('Usage: node automation/argus/attach_files.js <ISSUE-KEY> <file> [<file> ...] [--dry] [--replace] [--allow-project <KEY>]');
  console.error('  e.g. node automation/argus/attach_files.js BS-414 ~/Downloads/BS-414/actual.png ~/Downloads/BS-414/F-01.mp4');
  process.exit(2);
}

async function main(argv) {
  const creds = require('../config/credentials');
  // --allow-project <KEY> takes a value; take it out before the flag/file split.
  let allowProject = null;
  const ai = argv.indexOf('--allow-project');
  if (ai >= 0) { allowProject = argv[ai + 1] || ''; argv = argv.filter((_, i) => i !== ai && i !== ai + 1); }
  const flags = new Set(argv.filter(a => a.startsWith('-')));
  for (const f of flags) if (!FLAGS.has(f)) usage(`unknown option ${f}`);
  if (flags.has('--help') || flags.has('-h')) usage();
  const [issueArg, ...fileArgs] = argv.filter(a => !a.startsWith('-'));
  const ref = parseIssueRef(issueArg);
  if (!ref) usage(`"${issueArg || ''}" is not an Argus issue key like BS-414`);
  if (!fileArgs.length) usage('name at least one file to attach');

  // D11 write allowlist: evidence goes only to the team's projects, or to a story project the team tests.
  {
    const team = require('../config/team');
    let profile;
    try { profile = team.loadTeam(); } catch (e) { usage(`${e.message} (the write allowlist needs the team profile)`); }
    let ok;
    try { ok = team.checkWritable(profile, ref.project, { storyProject: ref.project, allowProject }); } catch (e) { usage(e.message); }
    if (!ok.ok) usage(ok.reason);
  }

  // Local checks first: nothing goes out for a list with a missing or duplicate file.
  const files = fileArgs.map(p => {
    const abs = path.resolve(p.replace(/^~(?=$|\/)/, require('os').homedir()));
    let st;
    try { st = fs.statSync(abs); } catch (_) { usage(`no such file: ${p}`); }
    if (!st.isFile()) usage(`not a file: ${p}`);
    if (!st.size) usage(`empty file: ${p}`);
    const name = path.basename(abs);
    const type = mimeFor(name);
    if (!type) usage(`unknown file type "${path.extname(name)}" for ${name}; known: ${Object.keys(MIME).join(' ')}`);
    return { abs, name, size: st.size, type };
  });
  const dupes = files.map(f => f.name).filter((n, i, all) => all.indexOf(n) !== i);
  if (dupes.length) usage(`two files share the name ${dupes[0]}; Argus lists attachments by name, rename one`);

  const base = creds.argus.apiBase.replace(/\/+$/, '');
  const authHeaders = creds.argus.headers(); // throws a clear "Missing credential" before any request

  async function api(method, route, body) {
    let res;
    try {
      res = await fetch(base + route, { method, headers: { ...authHeaders, accept: 'application/json' }, body });
    } catch (e) {
      throw new Error(`${method} ${route}: network error (${(e.cause && e.cause.code) || e.message})`);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) { /* non-JSON body */ }
    if (!res.ok) {
      const why = (json && json.error) || text.slice(0, 200) || res.statusText;
      const hint = {
        401: ` — the API key was refused; make a new one at ${creds.argus.webBase}/account/api-keys and set ARGUS_API_KEY or argusApiKey`,
        403: ' — your Argus user has no permission for this here',
        404: ' — not found, or not visible to your user',
        413: ' — the file is larger than Argus accepts',
      }[res.status] || '';
      throw new Error(`${method} ${route} -> HTTP ${res.status}: ${why}${hint}`);
    }
    return json;
  }

  // 1. who is this key?
  const me = await api('GET', '/me');
  if (!me || me.authenticated === false) {
    throw new Error(`the API key does not resolve to a user (GET /me says not authenticated); make a new one at ${creds.argus.webBase}/account/api-keys`);
  }
  const who = (me.user && me.user.name) || me.name || 'authenticated';
  console.log(`Argus API ${base} — key belongs to: ${who}`);

  // 2. the issue
  const issue = await api('GET', `/projects/${encodeURIComponent(ref.projectRef)}/issues/${ref.seq}`);
  if (!issue || typeof issue.id !== 'number') throw new Error(`GET issue ${ref.label} returned no numeric id`);
  console.log(`Issue ${issue.identifier || ref.label} (id ${issue.id}): ${issue.title}`);

  // 3. plan against what is already attached
  const before = await api('GET', `/issues/${issue.id}/attachments`);
  if (!Array.isArray(before)) throw new Error('attachment list is not an array');
  const plan = planActions(files, before, { replace: flags.has('--replace') });
  console.log(`\nAlready attached: ${before.length}. Plan:`);
  for (const p of plan) {
    const note = { skip: 'already attached (same name and size)', upload: 'upload', replace: 'replace the file of the existing attachment',
      conflict: `an attachment with this name but ${p.target && p.target.sizeBytes} bytes exists; pass --replace to swap it` }[p.action];
    console.log(`  ${p.action.toUpperCase().padEnd(8)} ${p.name}  ${p.size} bytes  ${p.type}  — ${note}`);
  }
  if (plan.some(p => p.action === 'conflict')) throw new Error('name conflicts; nothing was uploaded');
  if (flags.has('--dry')) { console.log('\n--dry: nothing sent.'); return 0; }

  // 4. send
  for (const p of plan.filter(x => x.action === 'upload' || x.action === 'replace')) {
    const bytes = fs.readFileSync(p.abs);
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: p.type }), p.name);
    const res = p.action === 'replace'
      ? await api('PUT', `/attachments/${encodeURIComponent(p.target.id)}`, form)
      : await api('POST', `/issues/${issue.id}/attachments`, form);
    p.sentId = res && res.id;
    console.log(`  sent ${p.name}${p.sentId ? ` -> ${p.sentId}` : ''}`);
  }

  // 5 + 6. read back and download every file
  const after = await api('GET', `/issues/${issue.id}/attachments`);
  if (!Array.isArray(after)) throw new Error('attachment list (read-back) is not an array');
  console.log('\nVerify:');
  let failed = 0;
  for (const p of plan) {
    const a = (p.sentId && after.find(x => x.id === p.sentId))
      || after.find(x => x.filename === p.name && x.sizeBytes === p.size);
    const problems = [];
    if (!a) problems.push('not in the attachment list');
    else {
      if (a.filename !== p.name) problems.push(`listed as "${a.filename}"`);
      if (a.sizeBytes !== p.size) problems.push(`listed size ${a.sizeBytes}, local ${p.size}`);
      if (a.contentType !== p.type) problems.push(`stored as ${a.contentType}, expected ${p.type}`);
      try {
        const res = await fetch(new URL(a.url, base));
        if (!res.ok) problems.push(`download -> HTTP ${res.status}`);
        else if (sha256(Buffer.from(await res.arrayBuffer())) !== sha256(fs.readFileSync(p.abs))) problems.push('downloaded bytes differ from the local file');
      } catch (e) { problems.push(`download failed (${e.message})`); }
    }
    if (problems.length) failed++;
    console.log(`  ${problems.length ? 'FAIL' : 'OK  '} ${p.name}${a ? `  ${a.url}` : ''}${problems.length ? `  — ${problems.join('; ')}` : ''}`);
  }
  const link = `${creds.argus.webBase}/${ref.team || 'breadfast'}/issue/${issue.identifier || ref.label}`;
  console.log(failed ? `\n${failed} of ${plan.length} file(s) NOT verified on ${link}` : `\nAll ${plan.length} file(s) verified on ${link}`);
  return failed ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(code => process.exit(code))
    .catch(e => { console.error(`ERROR: ${e.message}`); process.exit(1); });
}

module.exports = { parseIssueRef, mimeFor, planActions, main };
