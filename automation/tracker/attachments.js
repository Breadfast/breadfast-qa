'use strict';
/**
 * Attachment retrieval and text extraction for requirements analysis (readiness fix H2, 27 Dec 2026).
 *
 * The story snapshot lists attachments by name only, on purpose (Argus serves the files publicly, so their URLs
 * are never stored). A file name is not an understood attachment. This downloads every attachment of an issue and of
 * its PRD into the story folder, checks the bytes, extracts the text where that needs no external tool, and writes
 * a manifest that says, file by file, what was retrieved, what was read, and what still needs a human or visual look.
 *
 *   npm run tracker -- attachments BS-31 --out <storyDir>/requirements-analysis/attachments [--no-prd] [--max-mb 100]
 *   npm run tracker -- attachments "PRD 233" --out <dir>
 *
 * Readers: text formats as UTF-8; PDF with pdf-parse (a declared dependency); DOCX, XLSX and PPTX through a small
 * built-in ZIP reader (no unzip, textutil or Python needed, so it works on Windows and macOS alike). Images and
 * videos are marked for visual review: the agent opens images with its Read tool and turns videos into frames
 * (ffmpeg) first. Anything else is reported as unsupported, never silently skipped.
 *
 * The manifest holds no download URL and no person: owner, attachment id, file name, type, sizes, sha256, status,
 * local paths, the reader used, and the Figma / document links found in the extracted text.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { discoverLinks } = require('./links');

const SCHEMA = 'attachments-manifest/1';
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.xml', '.html', '.htm', '.yaml', '.yml', '.log', '.sql', '.feature']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.bmp']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v']);

const safeName = (s) => String(s || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180);
const decodeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');

/** A minimal ZIP reader (stored + deflate entries; no ZIP64, no encryption). */
function openZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a ZIP container');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('damaged ZIP central directory');
    const nlen = buf.readUInt16LE(off + 28);
    entries.push({ name: buf.toString('utf8', off + 46, off + 46 + nlen), method: buf.readUInt16LE(off + 10), csize: buf.readUInt32LE(off + 20), lho: buf.readUInt32LE(off + 42) });
    off += 46 + nlen + buf.readUInt16LE(off + 30) + buf.readUInt16LE(off + 32);
  }
  const read = (name) => {
    const e = entries.find((x) => x.name === name);
    if (!e) return null;
    if (buf.readUInt32LE(e.lho) !== 0x04034b50) throw new Error(`damaged ZIP entry ${name}`);
    const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28);
    const data = buf.subarray(start, start + e.csize);
    if (e.method === 0) return data.toString('utf8');
    if (e.method === 8) return zlib.inflateRawSync(data).toString('utf8');
    throw new Error(`ZIP compression method ${e.method} is not supported`);
  };
  return { names: entries.map((e) => e.name), read };
}

/** External hyperlinks an Office part declares in its .rels file (where Figma and Doc links live in DOCX/PPTX). */
const relLinks = (zip, relsName) => {
  const x = zip.read(relsName);
  return x ? [...x.matchAll(/Target="(https?:[^"]+)"/g)].map((m) => decodeXml(m[1])) : [];
};

function officeText(buf, ext) {
  const zip = openZip(buf);
  if (ext === '.docx') {
    const xml = zip.read('word/document.xml');
    if (xml == null) throw new Error('word/document.xml is missing');
    const text = decodeXml(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, ''));
    const links = relLinks(zip, 'word/_rels/document.xml.rels');
    return text.trim() + (links.length ? `\n\nLinks:\n${links.join('\n')}\n` : '\n');
  }
  if (ext === '.xlsx') {
    // Rows as tab-separated cells, per sheet, so a table of field definitions keeps its columns.
    const wb = zip.read('xl/workbook.xml') || '';
    const names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decodeXml(m[1]));
    const ss = zip.read('xl/sharedStrings.xml') || '';
    const shared = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decodeXml(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').replace(/<[^>]+>/g, '')));
    const sheetFiles = zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const out = sheetFiles.map((n, i) => {
      const rows = [...zip.read(n).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
        const attrs = c[1] || ''; const body = c[2] || '';
        if (/t="s"/.test(attrs)) { const v = /<v>([^<]*)<\/v>/.exec(body); return v ? (shared[Number(v[1])] || '') : ''; }
        if (/t="inlineStr"/.test(attrs)) return decodeXml(body.replace(/<[^>]+>/g, ''));
        const v = /<v>([^<]*)<\/v>/.exec(body); return v ? decodeXml(v[1]) : '';
      }).join('\t').replace(/\t+$/, '')).filter((r) => r.trim());
      return `## Sheet: ${names[i] || n}\n${rows.join('\n')}`;
    });
    return out.join('\n\n') + '\n';
  }
  if (ext === '.pptx') {
    const slides = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    return slides.map((n, i) => {
      const xml = zip.read(n);
      const t = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeXml(m[1])).join(' ');
      const links = relLinks(zip, n.replace('slides/', 'slides/_rels/') + '.rels');
      return `Slide ${i + 1}: ${t}${links.length ? `\n  Links: ${links.join(' ')}` : ''}`;
    }).join('\n') + '\n';
  }
  throw new Error(`no reader for ${ext}`);
}

/** Pixel size from a PNG, GIF or JPEG header; null when unknown. */
function imageSize(buf) {
  try {
    if (buf.readUInt32BE(0) === 0x89504e47) return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
    if (buf.toString('ascii', 0, 3) === 'GIF') return `${buf.readUInt16LE(6)}x${buf.readUInt16LE(8)}`;
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      for (let i = 2; i < buf.length - 9;) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1]; const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return `${buf.readUInt16BE(i + 7)}x${buf.readUInt16BE(i + 5)}`;
        i += 2 + len;
      }
    }
  } catch { /* unknown */ }
  return null;
}

/**
 * Classify and read one file. → { status, reader, text?, detail, readWith? }
 * status: extracted · visual (needs a look) · listed (archive contents) · unsupported · failed
 */
async function extract(buf, filename, contentType, { pdf = null } = {}) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  const ct = String(contentType || '').toLowerCase();
  try {
    if (TEXT_EXT.has(ext) || /^text\//.test(ct) || ct === 'application/json') {
      return { status: 'extracted', reader: 'utf8', text: buf.toString('utf8') };
    }
    if (ext === '.pdf' || ct === 'application/pdf') {
      const mod = pdf || (() => { try { return require('pdf-parse'); } catch { return null; } })();
      if (!mod || !mod.PDFParse) return { status: 'visual', reader: null, detail: 'pdf-parse is not installed (npm install)', readWith: 'Read tool (PDF pages)' };
      const parser = new mod.PDFParse({ data: buf });
      try {
        const r = await parser.getText();
        const text = String(r.text || '');
        if (!text.replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').trim()) return { status: 'visual', reader: 'pdf-parse', detail: `${r.total} page(s), no text layer (scanned?)`, readWith: 'Read tool (PDF pages)' };
        return { status: 'extracted', reader: 'pdf-parse', text, detail: `${r.total} page(s)` };
      } finally { if (parser.destroy) await parser.destroy(); }
    }
    if (['.docx', '.xlsx', '.pptx'].includes(ext)) return { status: 'extracted', reader: `zip:${ext.slice(1)}`, text: officeText(buf, ext) };
    if (IMAGE_EXT.has(ext) || /^image\//.test(ct)) {
      const size = imageSize(buf);
      return { status: 'visual', reader: null, detail: size ? `${size} image` : 'image', readWith: 'Read tool (open the image and describe what it shows)' };
    }
    if (VIDEO_EXT.has(ext) || /^video\//.test(ct)) {
      return { status: 'visual', reader: null, detail: 'video', readWith: 'ffmpeg -i <file> -vf fps=1 <dir>/f-%03d.png, then the Read tool on the frames' };
    }
    if (ext === '.zip') return { status: 'listed', reader: 'zip', text: openZip(buf).names.join('\n') + '\n', detail: 'archive: entries listed, not unpacked' };
    if (['.doc', '.xls', '.ppt', '.rtf', '.pages', '.numbers', '.key'].includes(ext)) {
      return { status: 'unsupported', reader: null, detail: `legacy/binary format ${ext}: ask for a PDF or a Google Doc copy` };
    }
    return { status: 'unsupported', reader: null, detail: `no reader for ${ext || ct || 'this type'}` };
  } catch (e) {
    return { status: 'failed', reader: null, detail: `could not be read: ${String(e.message || e).slice(0, 200)}` };
  }
}

/**
 * @param {object} tracker   createTracker() (uses getItem, listAttachments, prdContext)
 * @param {string} key       an Argus key, a pasted Argus link, or "PRD <n>"
 * @param {{ outDir: string, includePrd?: boolean, maxBytes?: number, fetch?: Function, pdf?: object }} opts
 */
async function fetchAttachments(tracker, key, { outDir, includePrd = true, maxBytes = 100 * 1024 * 1024, fetch: fetchImpl = globalThis.fetch, pdf = null } = {}) {
  if (!outDir) throw Object.assign(new Error('attachments needs --out <dir>'), { code: 'INVALID' });
  const prdId = (() => { const m = /^(?:PRD[\s-]?|prd:)(\d+)$/i.exec(String(key || '').trim()); return m ? Number(m[1]) : null; })();
  const owners = [];
  if (prdId != null) {
    const p = await tracker.prdContext(prdId);
    owners.push({ kind: 'prd', key: `PRD ${prdId}`, id: prdId, list: p.attachments || [] });
  } else {
    const { ref, item } = await tracker.getItem(key);
    owners.push({ kind: 'issue', key: ref.key, id: ref.id, list: await tracker.listAttachments(ref.id) });
    if (includePrd && item.prd && item.prd.id) {
      const p = await tracker.prdContext(item.prd.id);
      owners.push({ kind: 'prd', key: `PRD ${item.prd.id}`, id: item.prd.id, list: p.attachments || [] });
    }
  }
  fs.mkdirSync(outDir, { recursive: true });
  const items = [];
  for (const owner of owners) {
    const dir = path.join(outDir, safeName(owner.key.replace(' ', '-')));
    for (const a of owner.list) {
      const rec = { owner: { kind: owner.kind, key: owner.key }, attachmentId: a.id, filename: a.filename, contentType: a.contentType || null, sizeBytes: a.sizeBytes ?? null };
      items.push(rec);
      if (a.sizeBytes != null && a.sizeBytes > maxBytes) { Object.assign(rec, { status: 'too-large', detail: `${a.sizeBytes} bytes is over the ${maxBytes}-byte limit (--max-mb)` }); continue; }
      if (!a.url) { Object.assign(rec, { status: 'failed', detail: 'Argus gave no download path for this attachment' }); continue; }
      let buf;
      try {
        const res = await fetchImpl(a.url);
        if (!res.ok) { Object.assign(rec, { status: 'http-error', http: res.status, detail: `download answered ${res.status}` }); continue; }
        buf = Buffer.from(await res.arrayBuffer());
      } catch (e) { Object.assign(rec, { status: 'failed', detail: `download failed: ${String(e.message || e).slice(0, 160)}` }); continue; }
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${safeName(a.id)}-${safeName(a.filename)}`);
      fs.writeFileSync(file, buf);
      Object.assign(rec, { bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), localPath: path.relative(outDir, file) });
      rec.status = a.sizeBytes != null && buf.length !== a.sizeBytes ? 'size-mismatch' : 'retrieved';
      if (rec.status === 'size-mismatch') rec.detail = `Argus lists ${a.sizeBytes} bytes, ${buf.length} arrived`;
      const x = await extract(buf, a.filename, a.contentType, { pdf });
      rec.content = { status: x.status, reader: x.reader, detail: x.detail || null, readWith: x.readWith || null };
      if (x.text != null) {
        const tf = `${file}.txt`;
        fs.writeFileSync(tf, x.text);
        rec.content.textPath = path.relative(outDir, tf);
        rec.content.chars = x.text.length;
        const found = discoverLinks([[`attachment ${a.filename}`, x.text]]);
        if (found.figma.length || found.docs.length) rec.links = { figma: found.figma.map(({ where, ...f }) => f), docs: found.docs.map(({ where, ...d }) => d) };
      }
    }
  }
  const count = (f) => items.filter(f).length;
  const manifest = {
    schema: SCHEMA, key: owners[0].key, fetchedAt: new Date().toISOString(), owners: owners.map((o) => ({ kind: o.kind, key: o.key, attachments: o.list.length })),
    summary: {
      total: items.length,
      retrieved: count((i) => i.status === 'retrieved'),
      notRetrieved: count((i) => i.status !== 'retrieved'),
      textExtracted: count((i) => i.content && (i.content.status === 'extracted' || i.content.status === 'listed')),
      needsVisualReview: count((i) => i.content && i.content.status === 'visual'),
      unreadable: count((i) => i.content && (i.content.status === 'unsupported' || i.content.status === 'failed')),
    },
    items,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

module.exports = { fetchAttachments, extract, openZip, imageSize, SCHEMA };
