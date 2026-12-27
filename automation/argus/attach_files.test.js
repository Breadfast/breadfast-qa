'use strict';

// attach_files.js against a local fake of the Argus REST API (the routes and shapes documented at
// https://argus-api.breadfast.app/docs). The script runs as a child process, as it does for real.

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { parseIssueRef, planActions, mimeFor } = require('./attach_files');

const SCRIPT = path.join(__dirname, 'attach_files.js');
const KEY = 'test-key-not-a-secret';

test('parseIssueRef reads KEY-n and team.KEY-n, and refuses anything else', () => {
  assert.deepStrictEqual(parseIssueRef('BS-414'), { team: null, projectRef: 'BS', project: 'BS', seq: 414, label: 'BS-414' });
  assert.deepStrictEqual(parseIssueRef('breadfast.BS-414'), { team: 'breadfast', projectRef: 'breadfast.BS', project: 'BS', seq: 414, label: 'BS-414' });
  for (const bad of ['', 'bs-414', 'BS414', 'BS-', '414', 'BS-4a']) assert.strictEqual(parseIssueRef(bad), null, bad);
});

test('mimeFor maps evidence types and returns null for unknown ones', () => {
  assert.strictEqual(mimeFor('a.PNG'), 'image/png');
  assert.strictEqual(mimeFor('F-01.mp4'), 'video/mp4');
  assert.strictEqual(mimeFor('x.exe'), null);
});

test('planActions skips identical files, flags same-name conflicts, uploads the rest', () => {
  const existing = [{ id: 'a', filename: 'same.png', sizeBytes: 10 }, { id: 'b', filename: 'changed.png', sizeBytes: 10 }];
  const files = [{ name: 'same.png', size: 10 }, { name: 'changed.png', size: 11 }, { name: 'new.mp4', size: 5 }];
  assert.deepStrictEqual(planActions(files, existing).map(p => p.action), ['skip', 'conflict', 'upload']);
  assert.deepStrictEqual(planActions(files, existing, { replace: true }).map(p => p.action), ['skip', 'replace', 'upload']);
});

/** Minimal fake Argus: one issue, BS-414 = id 3598. `corrupt` serves wrong bytes on download. */
function fakeArgus() {
  const state = { attachments: [], posts: 0, puts: 0, corrupt: false, keysSeen: new Set() };
  const server = http.createServer(async (req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const raw = /^\/attachments\/([^/]+)\/raw$/.exec(url.pathname);
    if (raw && req.method === 'GET') { // public, no key
      const a = state.attachments.find(x => x.id === raw[1]);
      if (!a) return send(404, { error: 'Not found' });
      res.writeHead(200, { 'content-type': a.contentType });
      return res.end(state.corrupt ? Buffer.from('not the file') : a.bytes);
    }
    state.keysSeen.add(req.headers['x-api-key']);
    const authed = req.headers['x-api-key'] === KEY;
    if (url.pathname === '/me') return send(200, authed ? { authenticated: true, user: { name: 'Fake Tester' } } : { authenticated: false });
    if (!authed) return send(401, { error: 'Authentication required' });
    const fileFrom = async () => (await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData()).get('file');
    const pub = a => ({ id: a.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, createdAt: a.createdAt, url: `http://${req.headers.host}/attachments/${a.id}/raw` });
    if (req.method === 'GET' && url.pathname === '/projects/BS/issues/414') return send(200, { id: 3598, identifier: 'BS-414', title: 'Fake bug' });
    if (req.method === 'GET' && url.pathname === '/issues/3598/attachments') return send(200, state.attachments.map(pub));
    if (req.method === 'POST' && url.pathname === '/issues/3598/attachments') {
      const f = await fileFrom();
      const bytes = Buffer.from(await f.arrayBuffer());
      const a = { id: `att-${++state.posts}`, filename: f.name, contentType: f.type, sizeBytes: bytes.length, createdAt: new Date().toISOString(), bytes };
      state.attachments.push(a);
      return send(201, pub(a));
    }
    const put = /^\/attachments\/([^/]+)$/.exec(url.pathname);
    if (req.method === 'PUT' && put) {
      const a = state.attachments.find(x => x.id === put[1]);
      if (!a) return send(404, { error: 'Not found' });
      const f = await fileFrom();
      a.bytes = Buffer.from(await f.arrayBuffer()); a.sizeBytes = a.bytes.length; a.contentType = f.type; state.puts++;
      return send(200, pub(a));
    }
    return send(404, { error: 'Not found' });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, state, base: `http://127.0.0.1:${server.address().port}` })));
}

// The uploader checks the team's write allowlist (D11), so it needs a team profile. Give it a fixture team of its
// own: without one the test depended on the developer's credentials.local.js and failed on a fresh clone or in CI
// ("No QA team selected"). Env QA_TEAM also wins over a developer's local selection, so every machine runs the same.
const TEAMS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-attach-teams-'));
fs.writeFileSync(path.join(TEAMS_DIR, 'fixture-team.json'), JSON.stringify({ id: 'fixture-team',
  tracker: { platform: 'argus', projects: ['BS'], storyProjects: [] } }));

function run(base, args, key = KEY) {
  return new Promise(resolve => {
    execFile(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ARGUS_API_BASE: base, ARGUS_API_KEY: key, ARGUS_WEB_BASE: 'http://web.test',
      QA_TEAMS_DIR: TEAMS_DIR, QA_TEAM: 'fixture-team' } },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, out: stdout + stderr }));
  });
}

test('end to end: upload, verify, re-run skips, conflict, replace, bad key, corrupted download', async () => {
  const { server, state, base } = await fakeArgus();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-attach-'));
  const png = path.join(dir, 'actual-x.png');
  const mp4 = path.join(dir, 'F-01-x.mp4');
  fs.writeFileSync(png, Buffer.from('PNG-BYTES-1'));
  fs.writeFileSync(mp4, Buffer.from('MP4-BYTES-12345'));
  try {
    let r = await run(base, ['BS-414', png, mp4, '--dry']);
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /--dry: nothing sent/);
    assert.strictEqual(state.posts, 0);

    r = await run(base, ['BS-414', png, mp4]);
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /All 2 file\(s\) verified on http:\/\/web\.test\/breadfast\/issue\/BS-414/);
    assert.deepStrictEqual(state.attachments.map(a => [a.filename, a.contentType]), [['actual-x.png', 'image/png'], ['F-01-x.mp4', 'video/mp4']]);

    r = await run(base, ['BS-414', png, mp4]);
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /SKIP {5}actual-x\.png/);
    assert.strictEqual(state.posts, 2, 're-run must not upload again');

    fs.writeFileSync(png, Buffer.from('PNG-BYTES-CHANGED'));
    r = await run(base, ['BS-414', png]);
    assert.strictEqual(r.code, 1, r.out);
    assert.match(r.out, /name conflicts; nothing was uploaded/);

    r = await run(base, ['BS-414', png, '--replace']);
    assert.strictEqual(r.code, 0, r.out);
    assert.strictEqual(state.puts, 1);
    assert.strictEqual(state.attachments.length, 2, 'replace keeps the attachment count');

    r = await run(base, ['BS-414', png], 'wrong-key');
    assert.strictEqual(r.code, 1, r.out);
    assert.match(r.out, /does not resolve to a user/);
    assert.ok(!r.out.includes('wrong-key'), 'the key is never printed');

    state.corrupt = true;
    r = await run(base, ['BS-414', mp4]);
    assert.strictEqual(r.code, 1, r.out);
    assert.match(r.out, /FAIL F-01-x\.mp4 .*downloaded bytes differ/);

    r = await run(base, ['BS-414', path.join(dir, 'missing.png')]);
    assert.strictEqual(r.code, 2, r.out);
    assert.ok(!state.keysSeen.has(undefined), 'every API call carried the key header');
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
