'use strict';
/**
 * LIVE write contract tests (D4 phase 4). Skipped unless ARGUS_SANDBOX names a sandbox project (access item A7).
 *
 *   ARGUS_SANDBOX=<SANDBOX-KEY> NODE_PATH=… node --test automation/argus/live-write.test.js
 *
 * They create one throwaway item in the sandbox, write to it through the tracker contract (comment, checklist,
 * parent), check each write by a fresh read, and delete everything they created. They refuse to run against any
 * squad project: tests never write to BS, MA or any other real project.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = process.env.ARGUS_SANDBOX || '';
const REAL = new Set(['B10', 'BS', 'CA', 'CMS', 'MA', 'PI', 'PS', 'RMS', 'CBF', 'SB']);
const skip = !SANDBOX ? 'set ARGUS_SANDBOX=<sandbox project key> to run live write tests (A7)'
  : REAL.has(SANDBOX) ? `refusing: ${SANDBOX} is a squad project, not a sandbox` : false;

test('live writes in the sandbox: create, comment, checklist, parent; each read back; then removed', { skip }, async () => {
  const { createArgus } = require('./index');
  const { createTracker } = require('../tracker');
  const argus = createArgus();
  await argus.requireAuth();
  const p = await argus.getProject(SANDBOX);
  const task = (p.issueTypes || []).find((t) => /^(task|story)$/i.test(t.name));
  assert.ok(task, 'the sandbox needs a Task or Story type');
  const profile = { id: 'sandbox', tracker: { platform: 'argus', projects: [SANDBOX] } };
  const tracker = createTracker({ argus, team: profile });
  const created = [];
  try {
    const parent = await argus.writes.createIssue(SANDBOX, { typeId: task.id, title: `[qa-tooling live test] parent ${new Date().toISOString()}` });
    created.push(parent.id);
    const child = await argus.writes.createIssue(SANDBOX, { typeId: task.id, title: '[qa-tooling live test] child' });
    created.push(child.id);
    const { ref } = await argus.getIssue(parent.id);
    const { ref: cref } = await argus.getIssue(child.id);
    const c = await tracker.addComment(ref.key, 'live test comment');
    assert.equal(c.ok, true, JSON.stringify(c.diff));
    const h = await tracker.postChecklist(ref.key, { title: 'HLS || live test', items: ['Verify one', 'Verify two'] });
    assert.equal(h.ok, true, JSON.stringify(h.diff));
    assert.equal((await tracker.postChecklist(ref.key, { title: 'HLS || live test', items: ['Verify one', 'Verify two'] })).unchanged, true);
    const s = await tracker.setParent(cref.key, ref.key);
    assert.equal(s.ok, true, JSON.stringify(s.diff));
  } finally {
    for (const id of created.reverse()) await argus.client.send('DELETE', `/issues/${id}`).catch(() => {});
  }
});
