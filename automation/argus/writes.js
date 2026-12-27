'use strict';
/**
 * Argus write operations (D4 phase 4). Thin: one function per route of the published API reference
 * (argus-api.breadfast.app/docs/json, "Argus API" 1.5.0, read 27 Dec 2026). They return what Argus answered;
 * they do NOT prove anything landed. Callers verify with a fresh read (verify.js) before reporting success,
 * and they check the write allowlist (D11) before calling any of these (automation/tracker/index.js).
 *
 *   POST   /projects/{projectKey}/issues          create an issue (title required; fieldValues, labelIds, parentId, prdId…)
 *   PATCH  /issues/{issueId}                      update an issue (title, description, parentId, prdId, priority, labelIds…)
 *   PUT    /issues/{issueId}/fields/{fieldId}     set one custom field ({ value } or { optionIds })
 *   POST   /issues/{issueId}/comments             add a comment ({ body }, markdown)
 *   POST   /prds/{prdId}/comments                 comment on a PRD ({ body })
 *   POST   /issues/{issueId}/checklists           add a checklist ({ title })
 *   POST   /checklists/{checklistId}/items        add an item ({ content })
 *   PATCH  /checklists/items/{itemId}             edit an item ({ content, done })
 *   DELETE /checklists/items/{itemId}             remove an item
 *   POST   /issues/{issueId}/links                link two issues ({ targetIssueId, kind })
 *   DELETE /attachments/{publicId}               delete an attachment (cannot be undone)
 * Evidence uploads stay in attach_files.js (multipart, POST /issues/{issueId}/attachments).
 */
const { ArgusError } = require('./client');

const LINK_KINDS = ['blocks', 'blocked_by', 'relates', 'duplicates', 'duplicated_by'];
const enc = encodeURIComponent;
const num = (x, what) => {
  const n = Number(x);
  if (!Number.isInteger(n) || n <= 0) throw new ArgusError({ code: 'INVALID', method: 'WRITE', route: '', message: `${what} must be a numeric Argus id, got "${x}"` });
  return n;
};

/** @param {ReturnType<import('./client').createClient>} client */
function createWrites(client) {
  return {
    createIssue: (projectRef, payload) => {
      if (!payload || !payload.title) throw new ArgusError({ code: 'INVALID', method: 'POST', route: '/projects/{projectKey}/issues', message: 'createIssue: title is required' });
      return client.send('POST', `/projects/${enc(projectRef)}/issues`, payload);
    },
    updateIssue: (issueId, patch) => client.send('PATCH', `/issues/${num(issueId, 'issueId')}`, patch),
    setField: (issueId, fieldId, value) => client.send('PUT', `/issues/${num(issueId, 'issueId')}/fields/${num(fieldId, 'fieldId')}`, value),
    addComment: (issueId, body) => {
      if (!String(body || '').trim()) throw new ArgusError({ code: 'INVALID', method: 'POST', route: '/issues/{issueId}/comments', message: 'addComment: empty body' });
      return client.send('POST', `/issues/${num(issueId, 'issueId')}/comments`, { body: String(body) });
    },
    addPrdComment: (prdId, body) => {
      if (!String(body || '').trim()) throw new ArgusError({ code: 'INVALID', method: 'POST', route: '/prds/{prdId}/comments', message: 'addPrdComment: empty body' });
      return client.send('POST', `/prds/${num(prdId, 'prdId')}/comments`, { body: String(body) });
    },
    createChecklist: (issueId, title) => client.send('POST', `/issues/${num(issueId, 'issueId')}/checklists`, { title: String(title) }),
    addChecklistItem: (checklistId, content) => client.send('POST', `/checklists/${num(checklistId, 'checklistId')}/items`, { content: String(content) }),
    updateChecklistItem: (itemId, patch) => client.send('PATCH', `/checklists/items/${num(itemId, 'itemId')}`, patch),
    deleteChecklistItem: (itemId) => client.send('DELETE', `/checklists/items/${num(itemId, 'itemId')}`),
    deleteAttachment: (publicId) => {
      if (!/^[A-Za-z0-9_-]+$/.test(String(publicId || ''))) throw new ArgusError({ code: 'INVALID', method: 'DELETE', route: '/attachments/{publicId}', message: `not an attachment id: "${publicId}"` });
      return client.send('DELETE', `/attachments/${enc(publicId)}`);
    },
    linkIssues: (issueId, targetIssueId, kind) => {
      if (!LINK_KINDS.includes(kind)) throw new ArgusError({ code: 'INVALID', method: 'POST', route: '/issues/{issueId}/links', message: `link kind must be one of ${LINK_KINDS.join(', ')}` });
      return client.send('POST', `/issues/${num(issueId, 'issueId')}/links`, { targetIssueId: num(targetIssueId, 'targetIssueId'), kind });
    },
  };
}

module.exports = { createWrites, LINK_KINDS };
