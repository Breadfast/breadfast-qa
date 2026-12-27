'use strict';
/**
 * Readiness fixes (27 Dec 2026): PRD content in the snapshot, link discovery, external-spec classification,
 * attachment retrieval and reading, history beyond the sweep, checklist accounting, worktree archive path, pasted
 * Argus links. No network: fake adapters, fake fetch, fixture files.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { discoverLinks, linkType, parseFigma } = require('./links');
const { docLinkSource } = require('./snapshot');
const { createTracker } = require('./index');
const { createHistory, mainCheckoutOf, checklistTotal } = require('./history');
const { extract, openZip, imageSize, fetchAttachments } = require('./attachments');
const { parseIssueRef } = require('../argus/keys');

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────

/** A ZIP with the given entries; `deflate` names are compressed (method 8), the rest stored (method 0). */
function zip(entries, deflate = []) {
  const locals = []; const central = []; let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text, 'utf8');
    const method = deflate.includes(name) ? 8 : 0;
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const n = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, data); central.push(ch, n); offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8); end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const png = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const FIG = 'https://www.figma.com/design/zrH7PQQsmemqWVJT3C1L0I/Partial?node-id=2603-1671&t=abc';

/** A minimal fake Argus adapter for snapshots. */
function fakeArgus({ item, prd = null, block = null, comments = [], attachments = [], searchHits = {}, items = {}, blocks = {} }) {
  const byId = { [item.id]: item, ...Object.fromEntries(Object.values(items).map((i) => [i.id, i])) };
  return {
    client: { get: async (route) => (route === '/projects' ? [{ key: 'BS', ref: 'breadfast.BS' }, { key: 'PS', ref: 'breadfast.PS' }] : null) },
    async getIssue(k) { const i = byId[k] || [item, ...Object.values(items)].find((x) => x.identifier === k); if (!i) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
      return { ref: { platform: 'argus', kind: 'issue', key: i.identifier, id: i.id, project: i.identifier.split('-')[0], url: 'u' }, item: i }; },
    async jiraBlock(id) { return blocks[id] !== undefined ? blocks[id] : (id === item.id ? block : null); },
    async listComments() { return comments; },
    async listAttachments() { return attachments; },
    async stateOf() { return { id: 1, name: 'Open', stateType: 'unstarted' }; },
    async getProject() { return { issueTypes: [{ id: 7, name: 'Story' }] }; },
    async prdContext(id) { return prd || { ref: { kind: 'prd', id }, prd: {}, stories: [], comments: [], attachments: [], doc: null }; },
    async search(q, { project }) { return (searchHits[project] || []).map((id) => ({ ref: { key: byId[id].identifier, id } })); },
    linksOf: () => [], childrenOf: () => [],
  };
}

// ── links ───────────────────────────────────────────────────────────────────────────────────────────

test('links: Figma file key and node id from every text, deduplicated, with every place it appears', () => {
  const d = discoverLinks([['description', `**Figma** <${FIG}>`], ['comment 2', `newer: ${FIG}.`],
    ['PRD description', '[design](https://www.figma.com/design/kyspsx61WsmZgAgjMpimcu/Admin?node-id=5704-2776)'],
    ['PRD description', 'branch https://www.figma.com/design/AAAAAAAAAAAAAAAAAAAAAA/branch/BBBBBBBBBBBBBBBBBBBBBB/X']]);
  assert.equal(d.figma.length, 3);
  assert.deepEqual(d.figma[0], { url: FIG, kind: 'design', fileKey: 'zrH7PQQsmemqWVJT3C1L0I', nodeId: '2603:1671', where: ['description', 'comment 2'] });
  assert.equal(d.figma[1].nodeId, '5704:2776');
  assert.equal(d.figma[2].fileKey, 'BBBBBBBBBBBBBBBBBBBBBB', 'a branch link uses the branch key');
  assert.equal(d.figma[2].nodeId, null);
});

test('links: external documents are classified, and Confluence is marked unreadable', () => {
  assert.deepEqual(linkType('https://docs.google.com/document/d/abc/edit'), { type: 'google-doc', access: 'google-drive' });
  assert.deepEqual(linkType('https://breadfast.atlassian.net/wiki/spaces/X/pages/1'), { type: 'confluence', access: 'unavailable' });
  assert.deepEqual(linkType('https://breadfast.atlassian.net/browse/B10-55163'), { type: 'jira', access: 'history' });
  const d = discoverLinks([['description', 'see https://docs.google.com/spreadsheets/d/x/edit and https://example.com/a']]);
  assert.deepEqual(d.docs.map((x) => x.type), ['google-sheet'], 'unknown hosts are not listed as documents');
  assert.equal(parseFigma('https://figma.com/file/abcdefghijk/X?node-id=1:2').nodeId, '1:2');
});

test('external spec: Confluence is flagged as an inaccessible requirement source; a Google Doc gets the full-read instruction', () => {
  const c = docLinkSource('https://breadfast.atlassian.net/wiki/x/pages/9', null);
  assert.equal(c.access, 'unavailable');
  assert.match(c.note, /INACCESSIBLE REQUIREMENT SOURCE/);
  const g = docLinkSource('https://docs.google.com/document/d/abc/edit', null);
  assert.equal(g.linkType, 'google-doc');
  assert.match(g.note, /download_file_content, exportMimeType text\/markdown/);
});

// ── snapshot ────────────────────────────────────────────────────────────────────────────────────────

test('snapshot: the PRD description is an AC source, PRD files and comments are carried, Figma only in the PRD is found', async () => {
  const item = { id: 5, identifier: 'BS-906', title: 'Perks list', description: 'story text', columnId: 1, typeId: 7, prd: { id: 247 } };
  const prd = { ref: { platform: 'argus', kind: 'prd', id: 247 }, prd: { title: 'Perks', status: 'released', description: `PRD body\n${FIG}` },
    stories: [], comments: [{ id: 1, createdAt: 't', body: 'PRD note' }], attachments: [{ id: 'a1', filename: 'spec.pdf', contentType: 'application/pdf', sizeBytes: 10, createdAt: 't', url: 'https://public/raw/a1' }],
    doc: { kind: 'external', url: 'https://breadfast.atlassian.net/wiki/spaces/P/pages/1' } };
  const s = await createTracker({ argus: fakeArgus({ item, prd }), history: { resolve: async () => null }, team: null }).snapshot('BS-906');
  assert.deepEqual(s.ac.sources.map((x) => x.kind), ['description', 'prdDescription', 'prdDocLink']);
  assert.equal(s.ac.sources[1].prdId, 247);
  assert.equal(s.ac.sources[2].access, 'unavailable');
  assert.deepEqual(s.prd.attachments.map((a) => a.filename), ['spec.pdf']);
  assert.ok(!JSON.stringify(s).includes('https://public'), 'download URLs are public and must not be stored');
  assert.equal(s.prd.comments[0].body, 'PRD note');
  assert.deepEqual(s.discovered.figma.map((f) => [f.nodeId, f.where]), [['2603:1671', ['PRD description']]]);
  assert.deepEqual(s.discovered.docs.map((d) => d.type), ['confluence']);
});

test('snapshot: a story whose PRD has no description keeps its old AC sources (and so its hash)', async () => {
  const item = { id: 6, identifier: 'BS-31', title: 't', description: 'd', columnId: 1, typeId: 7, prd: { id: 210 } };
  const prd = { ref: { kind: 'prd', id: 210 }, prd: { title: 'P', status: 'x', description: '' }, stories: [], comments: [], attachments: [], doc: null };
  const s = await createTracker({ argus: fakeArgus({ item, prd }), history: { resolve: async () => null }, team: null }).snapshot('BS-31');
  assert.deepEqual(s.ac.sources.map((x) => x.kind), ['description']);
});

test('keys: a pasted Argus issue link resolves to its key', () => {
  assert.equal(parseIssueRef('https://argus.breadfast.app/breadfast/issue/BS-31').label, 'BS-31');
  assert.equal(parseIssueRef('https://argus.breadfast.app/breadfast/issue/PS-327?tab=activity').label, 'PS-327');
  assert.equal(parseIssueRef('https://example.com/BS-31'), null);
});

// ── history beyond the sweep, checklists, archive location ──────────────────────────────────────────

function emptyArchive() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jira-archive-'));
  fs.mkdirSync(path.join(dir, 'sweep'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sweep', 'mapping.json'), JSON.stringify({ keys: {}, relatedKeys: {}, unverifiedCandidates: {} }));
  return dir;
}
const blockFor = (key, progress) => ({ key, status: 'Done', type: 'Story', created: 'c', updated: 'u', changelog: [{}], sprints: [], links: [],
  attachments: [{ id: 1, filename: 'a.png' }, { id: 2, filename: 'big.mp4' }], fields: progress == null ? [] : [{ name: 'Checklist Progress %', value: progress }] });

test('history: a key outside the sweep is found through the snapshot hint, never through Jira', async () => {
  const item = { id: 14188, identifier: 'PS-327', title: 'Min payment', description: 'desc' };
  const argus = fakeArgus({ item, block: blockFor('B10-58236', 'Checklist: 10/10'), attachments: [{ id: 'x' }] });
  const h = await createHistory({ archiveDir: emptyArchive(), argus }).resolve('B10-58236', { hint: { item, block: blockFor('B10-58236', 'Checklist: 10/10'), comments: [] } });
  assert.equal(h.status, 'incomplete');
  assert.equal(h.argus.key, 'PS-327');
  assert.deepEqual(h.completeness.missing.sort(), ['attachments', 'checklist/AC']);
  assert.ok(h.notes.some((n) => /10-item checklist/.test(n)));
  assert.ok(h.notes.some((n) => /Jira listed 2 attachment\(s\); Argus holds 1/.test(n)));
});

test('history: the search fallback accepts a hit only when its Jira block names exactly that key', async () => {
  const wrong = { id: 1, identifier: 'BS-1', title: 'mentions B10-5823', description: '' };
  const right = { id: 2, identifier: 'PS-2', title: 't', description: '' };
  const argus = fakeArgus({ item: wrong, items: { right }, blocks: { 1: blockFor('B10-58230', '0'), 2: blockFor('B10-5823', '0') }, searchHits: { 'breadfast.BS': [1], 'breadfast.PS': [2] }, attachments: [{}, {}] });
  const h = await createHistory({ archiveDir: emptyArchive(), argus }).resolve('B10-5823');
  assert.equal(h.status, 'argus-only');
  assert.equal(h.argus.key, 'PS-2');
  assert.deepEqual(h.historical.checklist, [], 'a "0" progress field is a known-empty checklist, not a gap');
  const none = await createHistory({ archiveDir: emptyArchive(), argus: fakeArgus({ item: wrong, blocks: { 1: blockFor('B10-1', '0') }, searchHits: { 'breadfast.BS': [1] } }) }).resolve('B10-777');
  assert.equal(none.status, 'not-in-sweep');
  const offline = await createHistory({ archiveDir: emptyArchive(), argus, offline: true }).resolve('B10-5823');
  assert.equal(offline.status, 'not-in-sweep', 'offline never searches Argus');
});

test('history: the Jira checklist never comes from the Argus block; the archive fills it and says so', async () => {
  const dir = emptyArchive();
  fs.writeFileSync(path.join(dir, 'sweep', 'mapping.json'), JSON.stringify({ keys: { 'B10-1': { result: 'matched-issue', argusKey: 'BS-1', argusId: 1, kind: 'issue' } }, relatedKeys: {}, unverifiedCandidates: {} }));
  fs.writeFileSync(path.join(dir, 'sweep', 'manifest.json'), JSON.stringify({ entries: [{ sourceKey: 'B10-1', completeness: { complete: true, missing: [] } }] }));
  const ck = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: '1- Verify the banner' }] }] };
  fs.writeFileSync(path.join(dir, 'B10-1.json'), JSON.stringify({ key: 'B10-1', issue: { key: 'B10-1', names: { customfield_1: 'Checklist Text' }, fields: { summary: 's', customfield_1: ck, attachment: [], issuelinks: [], subtasks: [] } }, comments: [], changelog: [], properties: {} }));
  const item = { id: 1, identifier: 'BS-1', title: 's', description: 'd' };
  const h = await createHistory({ archiveDir: dir, argus: fakeArgus({ item, block: blockFor('B10-1', 'Checklist: 1/1'), attachments: [{}, {}] }) }).resolve('B10-1');
  assert.equal(h.status, 'complete-from-archive', 'was "complete" with 0 items before the fix');
  assert.deepEqual(h.historical.checklist, ['1- Verify the banner']);
  assert.ok(h.completeness.filledFromArchive.includes('checklist/AC'));
});

test('history: checklist counts are read from the block, and a worktree finds the main checkout', () => {
  assert.equal(checklistTotal({ fields: [{ name: 'Checklist Progress %', value: 'Checklist: 3/17' }] }), 17);
  assert.equal(checklistTotal({ fields: [{ name: 'Checklist Progress %', value: '0' }] }), 0);
  assert.equal(checklistTotal({ fields: [] }), null);
  const main = fs.mkdtempSync(path.join(os.tmpdir(), 'main-'));
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-'));
  fs.mkdirSync(path.join(main, '.git', 'worktrees', 'x'), { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'x')}\n`);
  assert.equal(fs.realpathSync(mainCheckoutOf(wt)), fs.realpathSync(main));
  assert.equal(mainCheckoutOf(main), null, 'a main checkout has a .git folder, not a file');
});

// ── attachments ─────────────────────────────────────────────────────────────────────────────────────

test('attachments: DOCX (with its hyperlinks), XLSX rows and PPTX slides are read without external tools', async () => {
  const docx = zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>AC 1: the fee &amp; the cap</w:t></w:r></w:p><w:p><w:r><w:t>AC 2</w:t></w:r></w:p></w:body></w:document>',
    'word/_rels/document.xml.rels': `<Relationships><Relationship Target="${FIG.replace(/&/g, '&amp;')}" TargetMode="External"/></Relationships>` }, ['word/document.xml']);
  const d = await extract(docx, 'spec.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(d.status, 'extracted');
  assert.match(d.text, /AC 1: the fee & the cap\nAC 2/);
  assert.match(d.text, /node-id=2603-1671/);
  const xlsx = zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="Fields" sheetId="1"/></sheets></workbook>',
    'xl/sharedStrings.xml': '<sst><si><t>Field</t></si><si><t>Required?</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c t="inlineStr"><is><t>card id</t></is></c><c><v>1</v></c></row></sheetData></worksheet>' });
  assert.equal((await extract(xlsx, 'f.xlsx', '')).text, '## Sheet: Fields\nField\tRequired?\ncard id\t1\n');
  const pptx = zip({ 'ppt/slides/slide2.xml': '<p:sld><a:t>Second</a:t></p:sld>', 'ppt/slides/slide1.xml': '<p:sld><a:t>First</a:t></p:sld>' });
  assert.equal((await extract(pptx, 'deck.pptx', '')).text, 'Slide 1: First\nSlide 2: Second\n');
  assert.deepEqual(openZip(zip({ 'a.txt': 'x', 'b/c.md': 'y' })).names, ['a.txt', 'b/c.md']);
});

test('attachments: images and videos are marked for a look, PDFs use pdf-parse, damaged and unknown files are reported', async () => {
  const img = await extract(png(828, 1792), 'shot.png', 'image/png');
  assert.equal(img.status, 'visual'); assert.equal(img.detail, '828x1792 image'); assert.match(img.readWith, /Read tool/);
  assert.equal(imageSize(Buffer.from('nope')), null);
  assert.match((await extract(Buffer.from('x'), 'rec.mp4', 'video/mp4')).readWith, /ffmpeg/);
  const fakePdf = { PDFParse: class { constructor({ data }) { this.d = data; } async getText() { return { total: 2, text: 'Section 1 AC' }; } async destroy() {} } };
  assert.deepEqual(await extract(Buffer.from('%PDF'), 'a.pdf', 'application/pdf', { pdf: fakePdf }), { status: 'extracted', reader: 'pdf-parse', text: 'Section 1 AC', detail: '2 page(s)' });
  const scanned = { PDFParse: class { async getText() { return { total: 1, text: '\n-- 1 of 1 --' }; } } };
  assert.equal((await extract(Buffer.from('%PDF'), 'scan.pdf', '', { pdf: scanned })).status, 'visual');
  assert.equal((await extract(Buffer.from('not a zip'), 'x.docx', '')).status, 'failed');
  assert.equal((await extract(Buffer.from('x'), 'old.doc', '')).status, 'unsupported');
  assert.equal((await extract(Buffer.from('# AC'), 'plan.md', 'text/plain')).text, '# AC');
});

test('attachments: issue and PRD files are downloaded, checked and listed in a manifest that holds no URL', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'att-'));
  const files = { 'https://api/attachments/a/raw': Buffer.from(`see ${FIG}`), 'https://api/attachments/b/raw': png(10, 20), 'https://api/attachments/c/raw': Buffer.from('short') };
  const tracker = {
    getItem: async () => ({ ref: { key: 'PS-327', id: 9 }, item: { prd: { id: 563 } } }),
    listAttachments: async () => [
      { id: 'a', filename: 'notes.md', contentType: 'text/markdown', sizeBytes: files['https://api/attachments/a/raw'].length, url: 'https://api/attachments/a/raw' },
      { id: 'b', filename: 'shot.png', contentType: 'image/png', sizeBytes: 33, url: 'https://api/attachments/b/raw' },
      { id: 'c', filename: 'cut.txt', contentType: 'text/plain', sizeBytes: 999, url: 'https://api/attachments/c/raw' },
      { id: 'd', filename: 'gone.pdf', contentType: 'application/pdf', sizeBytes: 5, url: 'https://api/attachments/d/raw' },
      { id: 'e', filename: 'huge.mov', contentType: 'video/quicktime', sizeBytes: 500 * 1024 * 1024, url: 'https://api/attachments/e/raw' }],
    prdContext: async () => ({ attachments: [{ id: 'p', filename: 'prd.txt', contentType: 'text/plain', sizeBytes: 3, url: 'https://api/attachments/p/raw' }] }),
  };
  files['https://api/attachments/p/raw'] = Buffer.from('PRD');
  const fetch = async (u) => (files[u] ? { ok: true, status: 200, arrayBuffer: async () => files[u] } : { ok: false, status: 404 });
  const m = await fetchAttachments(tracker, 'PS-327', { outDir: out, fetch });
  const by = Object.fromEntries(m.items.map((i) => [i.filename, i]));
  assert.equal(by['notes.md'].status, 'retrieved');
  assert.equal(by['notes.md'].links.figma[0].nodeId, '2603:1671');
  assert.equal(fs.readFileSync(path.join(out, by['notes.md'].content.textPath), 'utf8'), `see ${FIG}`);
  assert.equal(by['shot.png'].content.status, 'visual');
  assert.equal(by['cut.txt'].status, 'size-mismatch');
  assert.equal(by['gone.pdf'].status, 'http-error');
  assert.equal(by['huge.mov'].status, 'too-large');
  assert.equal(by['prd.txt'].owner.key, 'PRD 563');
  assert.deepEqual(m.summary, { total: 6, retrieved: 3, notRetrieved: 3, textExtracted: 3, needsVisualReview: 1, unreadable: 0 });
  const written = fs.readFileSync(path.join(out, 'manifest.json'), 'utf8');
  assert.ok(!/https:\/\/api\//.test(written), 'the manifest must not hold public download URLs');
});
