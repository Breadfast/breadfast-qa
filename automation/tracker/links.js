'use strict';
/**
 * Link discovery for the story snapshot: Figma designs and external documents found in any text the workflow reads
 * (story description, comments, PRD description, the PRD's recorded spec text, Jira history, attachment text).
 *
 * Figma links are where design analysis starts, and they turn up in different places per story: the description,
 * a comment (often a newer node than the description's), only the PRD, or only inside the PRD's Google Doc. Listing
 * every link with every place it appears lets figma-analysis pick the right one and report a story link that
 * disagrees with its PRD's (readiness check 27 Dec 2026: PS-327 links an invalid node 2603-167, its PRD 2603-1671).
 *
 * Nothing here fetches anything. A found link is not a read design or a read document.
 */

const FIGMA = /https?:\/\/(?:www\.)?figma\.com\/(design|file|proto|board|make|slides)\/([A-Za-z0-9]{10,128})(\/[^\s)\]>"'`|]*)?/g;
const URL_RE = /https?:\/\/[^\s)\]>"'`|<]+/g;
const trimTail = (u) => u.replace(/[.,;:!?*_]+$/, '');

/** What an external link is, and whether this workflow can read it. */
function linkType(url) {
  const u = String(url || '');
  if (/docs\.google\.com\/document\//.test(u)) return { type: 'google-doc', access: 'google-drive' };
  if (/docs\.google\.com\/spreadsheets\//.test(u)) return { type: 'google-sheet', access: 'google-drive' };
  if (/docs\.google\.com\/presentation\//.test(u)) return { type: 'google-slides', access: 'google-drive' };
  if (/drive\.google\.com\/(?:file|open|drive)/.test(u)) return { type: 'google-drive-file', access: 'google-drive' };
  if (/atlassian\.net\/(?:wiki|l\/cp)\b|\/confluence\//.test(u)) return { type: 'confluence', access: 'unavailable' };
  if (/atlassian\.net\/browse\/[A-Z][A-Z0-9]+-\d+/.test(u)) return { type: 'jira', access: 'history' };
  if (/figma\.com\//.test(u)) return { type: 'figma', access: 'figma' };
  return { type: 'other', access: 'unknown' };
}

/** A Figma URL → { url, kind, fileKey, nodeId } (nodeId "2603:1671", or null when the link names no node). */
function parseFigma(url) {
  FIGMA.lastIndex = 0;
  const m = FIGMA.exec(String(url || ''));
  if (!m) return null;
  const rest = m[3] || '';
  const branch = /^\/branch\/([A-Za-z0-9]{10,128})/.exec(rest);
  const node = /[?&]node-id=([0-9]+)[-:]([0-9]+)/.exec(rest);
  return { url: trimTail(m[0]), kind: m[1], fileKey: branch ? branch[1] : m[2], nodeId: node ? `${node[1]}:${node[2]}` : null };
}

/**
 * @param {Array<[string, string]>} texts  [where, text] pairs, e.g. ["description", "..."], ["comment 3", "..."]
 * @returns {{ figma: Array<{url,kind,fileKey,nodeId,where:string[]}>, docs: Array<{url,type,access,where:string[]}> }}
 */
function discoverLinks(texts) {
  const figma = new Map();
  const docs = new Map();
  for (const [where, text] of texts || []) {
    const t = String(text || '');
    for (const raw of t.match(URL_RE) || []) {
      const url = trimTail(raw);
      const f = parseFigma(url);
      if (f) {
        const k = `${f.fileKey}#${f.nodeId || ''}`;
        if (!figma.has(k)) figma.set(k, { ...f, where: [] });
        if (!figma.get(k).where.includes(where)) figma.get(k).where.push(where);
        continue;
      }
      const lt = linkType(url);
      if (lt.type === 'other') continue;
      if (!docs.has(url)) docs.set(url, { url, ...lt, where: [] });
      if (!docs.get(url).where.includes(where)) docs.get(url).where.push(where);
    }
  }
  return { figma: [...figma.values()], docs: [...docs.values()] };
}

module.exports = { discoverLinks, linkType, parseFigma };
