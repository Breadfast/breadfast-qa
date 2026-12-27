'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateQaState } = require('./validate');

const H = 'a'.repeat(64);
function valid() {
  return {
    schemaVersion: 1, ticket: 'B10-56729', updatedAt: '2026-07-22T00:00:00Z', generatedBy: 'qa-shift-left@1.0',
    sources: {
      jira: { updated: '2026-07-22T00:00:00Z', hash: H, fieldsHashed: ['summary', 'ac', 'comments'] },
      figma: { fileKey: 'k', nodeIds: ['1:211'], lastModified: '2026-07-20T00:00:00Z', version: 'v', framesHash: H },
    },
    domains: { card: { version: '1.0', checksum: H } },
    artifacts: {
      requirements: { path: 'requirements-analysis/requirements.md', status: 'complete', generator: 'story-analysis@1.0', derivedFrom: { jira: H }, checksum: H, domains: ['card'] },
    },
  };
}

test('a well-formed state validates', () => {
  const r = validateQaState(valid());
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

test('modified status is accepted', () => {
  const s = valid(); s.artifacts.requirements.status = 'modified';
  assert.equal(validateQaState(s).valid, true);
});

test('bad ticket rejected', () => {
  const s = valid(); s.ticket = 'not a key';
  const r = validateQaState(s);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.path === 'ticket'));
});

test('bad status rejected', () => {
  const s = valid(); s.artifacts.requirements.status = 'whatever';
  assert.ok(validateQaState(s).errors.some((e) => e.path === 'artifacts.requirements.status'));
});

test('missing artifact path rejected', () => {
  const s = valid(); delete s.artifacts.requirements.path;
  assert.ok(validateQaState(s).errors.some((e) => e.path === 'artifacts.requirements.path'));
});

test('bad generator rejected', () => {
  const s = valid(); s.artifacts.requirements.generator = 'nope';
  assert.ok(validateQaState(s).errors.some((e) => e.path === 'artifacts.requirements.generator'));
});

test('non-sha256 framesHash rejected', () => {
  const s = valid(); s.sources.figma.framesHash = 'short';
  assert.ok(validateQaState(s).errors.some((e) => e.path === 'sources.figma.framesHash'));
});

test('non-sha256 derivedFrom value rejected', () => {
  const s = valid(); s.artifacts.requirements.derivedFrom.jira = 'xyz';
  assert.ok(validateQaState(s).errors.some((e) => e.path === 'artifacts.requirements.derivedFrom.jira'));
});

test('a state with neither story source is rejected (sources.tracker, or the legacy sources.jira)', () => {
  const s = valid(); delete s.sources.jira;
  assert.ok(validateQaState(s).errors.some((e) => e.path === 'sources' && /sources\.tracker/.test(e.message)));
});

test('D4: sources.tracker alone is valid; a tracker block names the Argus key and the Jira key it came from', () => {
  const s = valid();
  s.sources.tracker = { platform: 'argus', key: 'BS-31', updated: '2026-12-27T00:00:00Z', hash: H, fieldsHashed: ['summary', 'description', 'ac', 'comments'] };
  delete s.sources.jira;
  s.tracker = { platform: 'argus', key: 'BS-31', id: 2059, importedFrom: 'B10-63515' };
  assert.deepEqual(validateQaState(s).errors, []);
  s.sources.tracker.platform = 'trello';
  s.tracker.key = 'bs-31';
  const paths = validateQaState(s).errors.map((e) => e.path);
  assert.ok(paths.includes('sources.tracker.platform') && paths.includes('tracker.key'));
});

test('D4: a legacy Jira-era state (sources.jira only) stays valid', () => {
  assert.deepEqual(validateQaState(valid()).errors, []);
});

test('non-object root rejected', () => {
  assert.equal(validateQaState(null).valid, false);
});

test('team scope fields are optional and validated when present (2026-11-24)', () => {
  assert.equal(validateQaState(valid()).valid, true); // legacy: no team
  const s = { ...valid(), team: 'card-core', storySurfaces: ['web', 'mobile'],
    crossDomains: { marketing: { approvedBy: 'Lead', reason: 'perk display', at: '2026-11-24T00:00:00Z' } } };
  assert.equal(validateQaState(s).valid, true);
  const bad = { ...valid(), team: 'Card Core', storySurfaces: ['tv'], crossDomains: { card: { reason: 'x' } } };
  const paths = validateQaState(bad).errors.map((e) => e.path);
  assert.ok(paths.includes('team'));
  assert.ok(paths.includes('storySurfaces'));
  assert.ok(paths.includes('crossDomains.card.approvedBy'));
});
