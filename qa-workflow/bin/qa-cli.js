#!/usr/bin/env node
'use strict';

/**
 * qa-cli — the concrete qa-state operations the workflows invoke.
 * Thin wrapper over lib/ so agent-followed workflow steps are deterministic & testable.
 *
 * Usage:
 *   node qa-workflow/bin/qa-cli.js init <storyDir> <TICKET> [--team <id>] [--surfaces web,mobile,backend]
 *          # Records the story's TEAM (default: the selected team) and, once Phase 0 settles it, its surfaces.
 *   node qa-workflow/bin/qa-cli.js knowledge [<storyDir>] [--team <id>] [--surfaces a,b] [--json]
 *          # The knowledge plan: which files this session may read — core + surface packs + the team's
 *          #   domains (+ approved cross-domains) + the team context. Skills read THIS, never a hardcoded list.
 *   node qa-workflow/bin/qa-cli.js team-init <id> [--name ..] [--surfaces ..] [--tracker-projects BS] [--web-squad ..] [--bs-project ..] …
 *          # ANY squad: writes teams/<id>.json with the org-wide values (B10, bug type 10084) filled in and the
 *          #   Argus tracker block (tracker.projects etc., TODO unless given).
 *   node qa-workflow/bin/qa-cli.js domain-init <id> --owner <team> [--description ..] [--markers ..] [--terms ..]
 *          # A new product domain: folder + SKILL.md + rules file + knowledge.json entry + the owner's `domains`.
 *   node qa-workflow/bin/qa-cli.js knowledge-lint [teams/<id> | qa-workflow/domains/<id>] [--team <id>] [--json]
 *          # Team context: confidence tags + sources on every fact, required sections, no secrets, no other
 *          #   team's domain. Domain folder: provenance header, no secrets. EXITS 1 on any error.
 *   node qa-workflow/bin/qa-cli.js knowledge-status [--team <id>] [--max-age-days 90] [--json]
 *          # Is the team context still true? Age + confirmed facts whose cited code changed. Read-only.
 *   node qa-workflow/bin/qa-cli.js repos [--team <id>] [--json]
 *          # The team's repos.json joined with THIS tester's grants (credentials.local.js → repos).
 *   node qa-workflow/bin/qa-cli.js cross-domain <storyDir> <domain> --by "<operator>" --reason "<why>"
 *          # Operator-approved read of ANOTHER team's domain for this story. Without it, `record` refuses
 *          #   that domain and `complete-check` reports domain-out-of-team.
 *   node qa-workflow/bin/qa-cli.js fingerprint <storyDir> [--snapshot <file>]   # D4: story snapshot from
 *          #   `npm run tracker -- snapshot <KEY> --out <file>` (or on stdin) → sources.tracker + the tracker block
 *   node qa-workflow/bin/qa-cli.js tracker-link <storyDir> (--argus <KEY> | --prd <n>) [--id n] [--imported-from <JIRA-KEY>]
 *          # D4: point a story (a Jira-era B10 folder keeps its name) at its Argus item.
 *   node qa-workflow/bin/qa-cli.js rebaseline <storyDir> --by "<operator>" --reason "<why>"
 *          # D4: move a Jira-era story's provenance to the tracker ONCE, after checking Argus against the archive.
 *          #   Only artifacts current against the last Jira fingerprint move; stale ones stay stale. Recorded with a name.
 *   node qa-workflow/bin/qa-cli.js fingerprint-jira <storyDir>            # LEGACY: an archived Jira issue JSON on stdin
 *   node qa-workflow/bin/qa-cli.js fingerprint-figma <storyDir> --file <key> --nodes 1:1,1:2 [--version v] [--frames <sha256>] [--last <iso>]
 *   node qa-workflow/bin/qa-cli.js checksum <file>
 *   node qa-workflow/bin/qa-cli.js branch-check <storyDir> [TICKET] [--repos a,b] [--year 2026]
 *          # STEP 0 gate: assert BOTH repos are on <year>/sprintQ<n>.<n>/<ticket>-<slug>. Exit 1 otherwise.
 *          #   The git hooks validate the branch NAME on push only, so they cannot catch "no branch was
 *          #   ever created" — the B10-56717 failure, where both repos stayed on the PREVIOUS story.
 *   node qa-workflow/bin/qa-cli.js complete-check <storyDir> [--profile shift-left|validate|full] [--expect a,b,...]
 *          # COMPLETION gate: exit 1 while any required artifact is missing or not "complete" and has no
 *          #   recorded operator deferral. `show` always exits 0, so it can never fail a run.
 *          #   --profile shift-left = the pre-development set (…hls, testcases, testcase-review,
 *          #   browserstack-import); validate/full = that set + automation…qa-summary. Default: full.
 *          #   Also fails when an APPROVED artifact drifted with no recorded testcase-reconciliation.
 *   node qa-workflow/bin/qa-cli.js approve <storyDir> <key> --by "<operator>" [--note "<note>"]
 *          # Records an operator approval and snapshots the artifact (<name>.approved<ext>). Required
 *          #   before `browserstack-import` can be recorded: only approved test cases are imported.
 *   node qa-workflow/bin/qa-cli.js defer <storyDir> <key> --by "<operator>" --reason "<why>"
 *          # The ONLY way past the phase dependency, the approval gate and complete-check.
 *          #   A deferral must have a name on it.
 *   node qa-workflow/bin/qa-cli.js skip <storyDir> <key> --by "<operator>" --reason "<why>"
 *          # Records that a CONDITIONAL phase (exploratory-notes, testcase-reconciliation) was
 *          #   deliberately not needed — so "decided against" never looks like "never considered".
 *   node qa-workflow/bin/qa-cli.js coverage-change add <storyDir> <id> --source <s> --affects AC-5[,AC-5.2]
 *          --kind <k>[,<k>] --reason "<why>" [--was ..] [--now ..] [--evidence ..] [--scope-checked ..] [--source-ref ..]
 *   node qa-workflow/bin/qa-cli.js coverage-change approve|reject <storyDir> <id> --by "<operator>" [--reason "<why>"]
 *   node qa-workflow/bin/qa-cli.js coverage-change list <storyDir> [--json]
 *          # A decision that REDUCES or CHANGES planned validation (removes/narrows an AC, drops a state
 *          #   or a route, visual→behavioural, automated→manual, merges clauses, declares untestable).
 *          #   It is NOT authoritative until an operator ratifies it: `approve <dir> testcases` exits
 *          #   non-zero and `complete-check` fails while any is `proposed`. `reject` means the coverage
 *          #   STAYS and test design re-opens. Rule: docs/ai/QA_PROCESS.md "Coverage-changing decisions".
 *          #   (B10-57764: clarification A-3 removed AC5's visual assertion, every gate passed, and two
 *          #   defects — B10-59276/B10-59278 — lived in the half nobody asserted.)
 *   node qa-workflow/bin/qa-cli.js status <storyDir> [--profile shift-left|validate|full] [--json]
 *          # Where is this story? Per-artifact state, approvals, conditional phases, the NEXT phase and
 *          #   what blocks it, and any artifact whose generator predates the current methodology.
 *          #   Always exits 0 — it reports, it does not gate.
 *   node qa-workflow/bin/qa-cli.js testcase-lint <storyDir|csv> [--acs AC-1,AC-2] [--acs-from <file>]
 *          [--require-screens] [--new] [--json]
 *          # The mechanical half of the review gate: canonical 24-column format, one row per step,
 *          #   every step has an Expected Result, no duplicate titles/step-sequences, valid
 *          #   Priority/Type/Automation-Status vocabulary, `ac:` traceability tags and AC coverage.
 *          #   EXITS 1 on any error — so those checks are a gate, not a self-assessment.
 *   node qa-workflow/bin/qa-cli.js record <storyDir> <key> --path <rel> --generator <name@x.y>
 *          [--derive-sources jira,figma] [--derive-artifacts requirements,...] [--domains card,...] [--status complete]
 *   node qa-workflow/bin/qa-cli.js reconcile <storyDir> [--figma-file K --figma-nodes 1:1 --figma-version v]
 *          [--immaterial] [--apply-modified] [--expected requirements,figma-analysis,...]   # live jira issue JSON on stdin (optional)
 *          # Default set = the 8-key shift-left baseline (requirements → browserstack-import) plus any
 *          #   conditional artifact this story produced (exploratory-notes, testcase-reconciliation).
 *   node qa-workflow/bin/qa-cli.js show <storyDir>
 *   node qa-workflow/bin/qa-cli.js visual-compare [--in <file>]
 *          # input JSON on stdin/--in: { expected:Screen[], actual:Screen[], ctx? }
 *          #   OR { figmaFrames:[], dumps:[] (parsed) | rawDumps:[{screenId,raw}] (a11y/Appium-XML), ctx? }
 *          # runs the DETERMINISTIC Conformance pipeline (L1 pair → L2/L5 …) and prints findings+health.
 *          # This is the operator-skill bridge (ADR-003 §3.4): deterministic-first; the caller runs the LLM only on the residual/gaps.
 *   node qa-workflow/bin/qa-cli.js visual-evaluate [--in <file>] [--judge claude] [--figma-url <url>] [--model <m>]
 *          # FULL flow → evaluateStory: (optional `useRegistry` → figma-resolve(--figma-url) → build expected) + actual, then
 *          #   deterministic L1–L7, then the L8 residual runner. `--judge claude` runs ClaudeJudge on the residual ONLY
 *          #   (default: deterministic-only, no AI). Input adds `useRegistry`, `figmaUrl`, `nodeIdByFrameName`, `figmaByNode`,
 *          #   `platforms`, `locales` to the visual-compare shapes.
 *   node qa-workflow/bin/qa-cli.js figma-export --url <figmaUrl> (--story <dir> | --out <dir>) [--scale 2] [--page <name>] [--nodes a:b,c:d] [--name <base>]
 *          # STEP 2 one-liner: REST export (scale=2) of the story's Figma frames → PNGs. --url derives fileKey+node
 *          #   (a FRAME exports as-is; a SECTION explodes into child frames). Prints a manifest + framesHash; with
 *          #   --story it also writes sources.figma (fileKey/nodeIds/framesHash) into qa-state.json. Token: FIGMA_API_TOKEN or automation/config/figma.js.
 *
 * reconcile stdin: a story snapshot (story-snapshot/1, D4) or a legacy archived Jira issue JSON:
 *   { "updated": "<iso>", "summary": "...", "description": "...", "ac": "...", "comments": [ {"id":1,"body":"..."} ] }
 */

const fs = require('fs');
const path = require('path');
const qs = require('../lib/qa-state');
const { fingerprintJira, fingerprintTracker, fingerprintFigma, fileChecksum } = require('../lib/freshness/fingerprint');
const { reconcile } = require('../lib/freshness/reconcile');
const { loadGenerators, loadDomains, pickDomains } = require('../lib/freshness/generators');

const team = require('../../automation/config/team');
const { knowledgePlan, formatPlan } = require('../lib/knowledge/plan');

const QA_ROOT = path.join(__dirname, '..');            // qa-workflow/
const REPO_ROOT = path.join(QA_ROOT, '..');            // the companion repo
const currentGenerators = () => loadGenerators(path.join(QA_ROOT, 'skills'));
const currentDomains = () => loadDomains(path.join(QA_ROOT, 'domains'), REPO_ROOT);

// --- Team-scoped knowledge (added 2026-11-24, P0 generalization) -------------------------------
// The artifacts that consume business-domain knowledge. With a team recorded in qa-state.json,
// `record` defaults their --domains to the team's domains and refuses any other domain unless an
// operator approved a cross-domain read for this story. Before this, every team's story-analysis
// recorded `card,payment` because the skill text said so.
const DOMAIN_CONSUMERS = ['requirements', 'clarifications', 'impact', 'hls', 'testcases', 'testcase-review', 'testcase-reconciliation'];

/** The domains this story may consume: its team's + approved cross-domains. null for a legacy state (no team). */
function allowedDomainsFor(state) {
  if (!state || !state.team) return null;
  const profile = team.loadTeam({ id: state.team });
  return [...new Set([...team.teamDomains(profile), ...Object.keys(state.crossDomains || {})])];
}

function parseFlags(argv) {
  const flags = {}; const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = (argv[i + 1] && !argv[i + 1].startsWith('--')) ? argv[++i] : true; flags[k] = v; }
    else positional.push(a);
  }
  return { flags, positional };
}
const csv = (v) => (typeof v === 'string' && v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
function die(msg) { process.stderr.write('qa-cli: ' + msg + '\n'); process.exit(2); }
/** The story source a state is fingerprinted against: the tracker (Argus, D4) or the legacy Jira one. */
const storySource = (state) => (state && state.sources && (state.sources.tracker || state.sources.jira)) || null;
const ARGUS_KEY_RE = /^[A-Z][A-Z0-9]{0,9}-[0-9]+$/;
const JIRA_KEY_RE = /^[A-Z][A-Z0-9]+-[0-9]+$/;

// --- Run-integrity constants (added 2026-07-29, root cause analysis of B10-56717) --------------
/**
 * A phase that may not be recorded until its upstream phase is genuinely finished.
 *   execution ← automation            (2026-07-29) — automation is phase 4, execution phase 5.
 *   browserstack-import ← testcase-review (2026-08-09) — the mandatory test-case review gate:
 *     un-reviewed cases must not reach the test-management system.
 */
const PHASE_DEPS = { execution: 'automation', 'browserstack-import': 'testcase-review' };
/**
 * A phase that additionally requires a RECORDED OPERATOR APPROVAL of another artifact.
 * Reviewing is something this agent can do; approving is not — that is the whole point of the gate.
 * Satisfied by `approve`, or by a recorded `defer` of the reviewing artifact (same escape hatch,
 * same requirement that a name is attached).
 */
const APPROVAL_DEPS = { 'browserstack-import': { artifact: 'testcases', viaDeferralOf: 'testcase-review' } };
/** Completion profiles — the artifact set a finished run of each workflow must contain. */
const PROFILES = {
  // Workflow 1 now owns coverage definition end-to-end: cases, their review gate, and the import.
  'shift-left': [
    'requirements', 'figma-analysis', 'clarifications', 'impact', 'hls',
    'testcases', 'testcase-review', 'browserstack-import',
  ],
  validate: [
    'requirements', 'figma-analysis', 'clarifications', 'impact', 'hls',
    'testcases', 'testcase-review', 'browserstack-import',
    'automation', 'execution', 'visual-findings', 'defects', 'qa-summary',
  ],
};
PROFILES.full = PROFILES.validate;
/** The artifact set a finished post-development run must contain (default profile). */
const REQUIRED_ARTIFACTS = PROFILES.full;

/** Current git branch of a repo, or null. Kept dependency-free — no git library, no shell string building. */
function gitBranch(repo) {
  try {
    const out = require('child_process').execFileSync('git', ['-C', repo, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const b = out.trim();
    return b && b !== 'HEAD' ? b : null;
  } catch { return null; }
}

/** The Java framework path, via the same loader the rest of the companion uses. */
function frameworkPath() {
  try { return require('../../automation/config/framework.js').resolve(); } catch { return null; }
}
function readStdin() { try { return fs.readFileSync(0, 'utf8'); } catch { return ''; } }
/** A story folder is named after its Jira key (any team's project), e.g. B10-57764/ or PAY-123/. */
function ticketFromDir(dir) {
  const base = path.basename(path.resolve(String(dir || '')));
  return /^[A-Z][A-Z0-9]+-\d+$/.test(base) ? base : 'STORY-0';
}
function loadOrInit(dir, ticket) { return qs.load(dir) || qs.newState(ticket || ticketFromDir(dir)); }

/**
 * VISUAL COVERAGE — the counterpart of `uncovered-ac`, added 2026-09-07.
 *
 * AC coverage is computed and enforced: every case carries `ac:AC-n.m`, testcase-lint derives the
 * uncovered set and exits 1. Visual coverage had no equivalent, so a Phase 5 pass could export twelve
 * design frames, compare six, report "all match" and satisfy every gate. On **B10-58669** it did
 * exactly that, and three real deviations (B10-59822/59823/59826) lived in the frames and states that
 * were never compared. Nothing counted them, so nothing could object.
 *
 * Frames come from the story's own capture spec (what Phase 2 exported). Coverage is declared in
 * `figma-analysis/frame-coverage.json`:
 *
 *   { "frames": [
 *       { "frame": "f04_onetime_added_b", "compared": true,
 *         "comparedVia": "engine:location-edit.onetime-picker-open" },
 *       { "frame": "v01_alt_recurring_default", "compared": false,
 *         "reason": "alternate cluster, not adopted by the ACs (clarification Q-5)" } ] }
 *
 * `comparedVia: "engine:<screenId>"` is VERIFIED against the deterministic engine's own output, so a
 * frame cannot be declared compared by assertion alone — which is the whole failure being fixed. Any
 * other `comparedVia` value is a manual claim and is reported as such.
 */
/**
 * Where the exported frame list comes from, in order. The gate used to read ONLY
 * `figma-analysis/capture-spec.json`, but the figma-analysis skill and testing-process.md tell the
 * operator to write the spec at `figma-analysis/frames/spec.json` (capture_frames.js reads it from
 * there). A story that followed the documented path therefore had no capture-spec.json, and the gate
 * reported "skipped — no design frames were exported" while the frames sat on disk. Operators worked
 * around it by hand-copying the spec (B10-59507's copy says so in its `_source` note). Now:
 *   1. figma-analysis/capture-spec.json   (kept first: every story that ran Phase 5 has one)
 *   2. figma-analysis/frames/spec.json    (where the documented capture step writes it)
 *   3. the PNGs in figma-analysis/frames/export/ (`<frame>_2x.png`), when no spec lists any frame
 * The gate is skipped only when none of the three yields a frame: then nothing was exported.
 */
const FRAME_SPEC_PATHS = [['figma-analysis', 'capture-spec.json'], ['figma-analysis', 'frames', 'spec.json']];
function exportedFrames(dir, readJson) {
  for (const parts of FRAME_SPEC_PATHS) {
    const spec = readJson(path.join(dir, ...parts));
    const names = spec ? (spec.frames || []).map((f) => f && f.name).filter(Boolean) : [];
    if (names.length) return { names, source: parts.join('/') };
  }
  const exportDir = path.join(dir, 'figma-analysis', 'frames', 'export');
  let files = [];
  try { files = fs.readdirSync(exportDir); } catch { /* no export folder */ }
  const names = [...new Set(files.filter((f) => /\.png$/i.test(f)).map((f) => f.replace(/(_2x)?\.png$/i, '')))].sort();
  if (names.length) return { names, source: 'figma-analysis/frames/export/*.png (no capture spec lists them)' };
  return null;
}

function visualCoverage(dir, opts = {}) {
  const errors = [];
  const warn = [];
  const covPath = path.join(dir, 'figma-analysis', 'frame-coverage.json');
  const resultPath = opts.result || path.join(dir, 'visual', 'result.json');

  const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

  const exported = exportedFrames(dir, readJson);
  if (!exported) {
    return { skipped: true, reason: 'no design frames were exported for this story (no capture spec in figma-analysis/ or figma-analysis/frames/, and no PNG in figma-analysis/frames/export/)', errors, warn };
  }
  const specFrames = exported.names;
  const frameSource = exported.source;

  const cov = readJson(covPath);
  if (!cov) {
    errors.push({ code: 'no-frame-coverage', message:
      `${specFrames.length} design frames were exported (${frameSource}) but figma-analysis/frame-coverage.json does not exist. `
      + 'Declare, per frame, whether it was compared (and how) or excluded (and why).' });
    return { frames: specFrames.length, frameSource, errors, warn };
  }

  const declared = new Map();
  for (const row of cov.frames || []) if (row && row.frame) declared.set(row.frame, row);

  // engine screenIds actually present in the deterministic result
  const result = readJson(resultPath);
  const engineScreens = new Set((result && result.screens ? result.screens : []).map((s) => s.screen));

  for (const name of specFrames) {
    const row = declared.get(name);
    if (!row) {
      errors.push({ code: 'uncovered-frame', frame: name, message:
        `design frame "${name}" is neither compared nor excluded — a frame the design owns must be one or the other` });
      continue;
    }
    if (row.compared) {
      const via = String(row.comparedVia || '');
      if (!via) {
        errors.push({ code: 'compared-without-evidence', frame: name, message:
          `"${name}" is declared compared with no comparedVia — name the engine screen or the evidence` });
      } else if (via.startsWith('engine:')) {
        const screenId = via.slice('engine:'.length);
        if (!engineScreens.size) {
          errors.push({ code: 'engine-result-missing', frame: name, message:
            `"${name}" claims comparedVia "${via}" but ${path.relative(dir, resultPath)} has no screens — run qa-cli visual-evaluate` });
        } else if (!engineScreens.has(screenId)) {
          errors.push({ code: 'engine-screen-not-found', frame: name, message:
            `"${name}" claims comparedVia "${via}" but the engine result contains no screen "${screenId}" (has: ${[...engineScreens].join(', ')})` });
        }
      } else {
        warn.push({ code: 'manual-comparison', frame: name, message:
          `"${name}" was compared manually (comparedVia "${via}") — not verified by the deterministic engine` });
      }
    } else if (!String(row.reason || '').trim()) {
      errors.push({ code: 'unjustified-exclusion', frame: name, message:
        `"${name}" is excluded with no reason — an exclusion is a decision and must say why` });
    }
  }

  for (const name of declared.keys()) {
    if (!specFrames.includes(name)) {
      errors.push({ code: 'unknown-frame', frame: name, message:
        `frame-coverage.json names "${name}", which the capture spec never exported (typo, or a stale entry)` });
    }
  }

  const compared = specFrames.filter((n) => declared.get(n) && declared.get(n).compared);
  const excluded = specFrames.filter((n) => declared.get(n) && !declared.get(n).compared);
  return {
    frames: specFrames.length,
    frameSource,
    compared: compared.length,
    excluded: excluded.length,
    engineVerified: compared.filter((n) => String(declared.get(n).comparedVia || '').startsWith('engine:')).length,
    errors,
    warn,
  };
}

/** Inspect a Figma node (name/type/direct frame-children) so export scopes correctly (FRAME vs SECTION). */
async function figmaInspectNode(token, fileKey, id) {
  const url = `https://api.figma.com/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(id)}&depth=1`;
  const res = await fetch(url, { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(25000) });
  if (res.status !== 200) throw new Error(`Figma node inspect HTTP ${res.status}`);
  const data = await res.json();
  const doc = data.nodes && data.nodes[id] && data.nodes[id].document;
  if (!doc) throw new Error(`Figma node not found: ${id}`);
  const children = (doc.children || [])
    .filter((n) => ['FRAME', 'SECTION', 'COMPONENT', 'INSTANCE', 'GROUP'].includes(n.type))
    .map((n) => ({ id: n.id, name: n.name, type: n.type }));
  return { name: doc.name, type: doc.type, children };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { flags, positional } = parseFlags(rest);

  switch (cmd) {
    case 'init': {
      const [dir, ticket] = positional;
      if (!dir || !ticket) die('init <storyDir> <TICKET>');
      fs.mkdirSync(dir, { recursive: true });
      const state = qs.load(dir) || qs.newState(ticket);
      state.ticket = ticket;
      // Record the team (scopes the knowledge plan and the domain guard in `record`/`complete-check`).
      const teamId = flags.team ? String(flags.team) : (state.team || team.selectedTeamId());
      if (teamId) {
        try {
          const profile = team.loadTeam({ id: teamId });
          team.teamDomains(profile);
          team.teamSurfaces(profile);
          state.team = profile.id;
        } catch (e) { die(e.message); }
      } else {
        process.stderr.write('qa-cli: no QA team selected — this story is not team-scoped (set QA_TEAM or `team` in '
          + 'credentials.local.js, or pass --team). `npm run doctor` explains.\n');
      }
      if (flags.surfaces) {
        const s = csv(flags.surfaces);
        const bad = s.filter((x) => !team.SURFACES.includes(x));
        if (!s.length || bad.length) die(`--surfaces takes any of ${team.SURFACES.join(', ')} (got: ${flags.surfaces})`);
        state.storySurfaces = s;
      }
      // Skeleton is intentionally incomplete (no jira fingerprint yet) — becomes valid after fingerprint-jira.
      const file = qs.save(dir, state, { validate: false });
      process.stdout.write(file + '\n');
      break;
    }
    case 'fingerprint': {
      // D4: fingerprint the story from its tracker snapshot (npm run tracker -- snapshot <KEY> --out <file>).
      const [dir] = positional;
      if (!dir) die('fingerprint <storyDir> [--snapshot <story-snapshot.json>]  (or the snapshot JSON on stdin)');
      const raw = flags.snapshot ? fs.readFileSync(String(flags.snapshot), 'utf8') : readStdin();
      const snap = JSON.parse(raw || '{}');
      if (snap.schema !== 'story-snapshot/1' || !snap.ref || !snap.ref.key) die('not a story snapshot (expected schema story-snapshot/1 with ref.key)');
      const state = loadOrInit(dir, snap.ref.key);
      if (state.tracker && state.tracker.key !== snap.ref.key) die(`this story is linked to ${state.tracker.key}, not ${snap.ref.key} (tracker-link changes it)`);
      const fp = fingerprintTracker(snap);
      state.sources = state.sources || {};
      state.sources.tracker = fp;
      state.tracker = { platform: 'argus', kind: snap.ref.kind === 'prd' ? 'prd' : 'issue', key: snap.ref.key, id: Number.isInteger(snap.ref.id) ? snap.ref.id : null,
        project: snap.ref.project || null, url: snap.ref.url || null,
        importedFrom: (state.tracker && state.tracker.importedFrom) || (snap.jira && snap.jira.key) || null };
      qs.save(dir, state);
      process.stdout.write(JSON.stringify(fp) + '\n');
      break;
    }
    case 'tracker-link': {
      // D4: point a story (e.g. a Jira-era B10 folder) at its Argus item. The folder keeps its name.
      const [dir] = positional;
      if (!dir || (!flags.argus === !flags.prd)) die('tracker-link <storyDir> (--argus <KEY> | --prd <n>) [--id <n>] [--imported-from <JIRA-KEY>]');
      // A Jira-era story may have been imported as a PRD (B10-57635 → PRD 233): --prd links it to that.
      const isPrd = !!flags.prd;
      if (isPrd && !/^[0-9]+$/.test(String(flags.prd))) die(`not a PRD id: ${flags.prd}`);
      const key = isPrd ? `PRD ${Number(flags.prd)}` : String(flags.argus);
      if (!isPrd && !ARGUS_KEY_RE.test(key)) die(`not an Argus key: ${key}`);
      if (flags['imported-from'] && !JIRA_KEY_RE.test(String(flags['imported-from']))) die(`not a Jira key: ${flags['imported-from']}`);
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir + ' (run init first)');
      state.tracker = { platform: 'argus', kind: isPrd ? 'prd' : 'issue', key,
        id: isPrd ? Number(flags.prd) : flags.id ? Number(flags.id) : (state.tracker && state.tracker.key === key ? state.tracker.id : null),
        project: isPrd ? null : key.split('-')[0], url: (state.tracker && state.tracker.key === key && state.tracker.url) || null,
        importedFrom: flags['imported-from'] ? String(flags['imported-from']) : (state.tracker && state.tracker.importedFrom) || null };
      qs.save(dir, state, { validate: !!storySource(state) });
      process.stdout.write(JSON.stringify(state.tracker, null, 2) + '\n');
      break;
    }
    case 'rebaseline': {
      // D4: a Jira-era story moves its provenance to the tracker ONCE, by an operator, after checking that the
      // Argus content matches the archived Jira content. Artifacts that were current against the last Jira
      // fingerprint get derivedFrom.tracker = the tracker hash; anything already stale stays stale.
      const [dir] = positional;
      if (!dir || !flags.by || !flags.reason) die('rebaseline <storyDir> --by "<operator>" --reason "<why>"');
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir);
      const tr = state.sources && state.sources.tracker, jr = state.sources && state.sources.jira;
      if (!tr || !jr) die('rebaseline needs both a legacy sources.jira and a sources.tracker fingerprint (run `fingerprint` with the story snapshot first)');
      const moved = [], skipped = [];
      for (const [key, rec] of Object.entries(state.artifacts || {})) {
        const df = rec.derivedFrom || {};
        if (df.jira == null) continue;
        if (df.jira === jr.hash) { rec.derivedFrom = { ...df, tracker: tr.hash }; moved.push(key); }
        else skipped.push({ key, why: 'already stale against the last Jira fingerprint' });
      }
      state.rebaselines = state.rebaselines || [];
      const entry = { at: new Date().toISOString(), by: String(flags.by), reason: String(flags.reason),
        from: { platform: 'jira', hash: jr.hash }, to: { platform: tr.platform, key: tr.key, hash: tr.hash }, artifacts: moved, skipped };
      state.rebaselines.push(entry);
      qs.save(dir, state);
      process.stdout.write(JSON.stringify(entry, null, 2) + '\n');
      break;
    }
    case 'fingerprint-jira': {
      const [dir] = positional;
      if (!dir) die('fingerprint-jira <storyDir>  (issue JSON on stdin)');
      process.stderr.write('qa-cli: Jira is retired (D4). fingerprint-jira only records a legacy fingerprint from an ARCHIVED '
        + 'issue JSON; for a live story use: npm run tracker -- snapshot <KEY> --out <file> && qa-cli fingerprint <storyDir> --snapshot <file>\n');
      const issue = JSON.parse(readStdin() || '{}');
      const fp = fingerprintJira(issue);
      const state = loadOrInit(dir);
      state.sources = state.sources || {};
      state.sources.jira = fp;
      qs.save(dir, state);
      process.stdout.write(JSON.stringify(fp) + '\n');
      break;
    }
    case 'fingerprint-figma': {
      const [dir] = positional;
      if (!dir || !flags.file) die('fingerprint-figma <storyDir> --file <key> [--nodes ..] [--version ..] [--frames ..] [--last ..]');
      const figma = {
        fileKey: flags.file,
        nodeIds: csv(flags.nodes),
        version: flags.version || undefined,
        lastModified: flags.last || undefined,
        framesHash: flags.frames || undefined,
      };
      const state = loadOrInit(dir);
      state.sources = state.sources || {};
      state.sources.figma = figma;
      qs.save(dir, state, { validate: false }); // the story source may not be set yet during authoring
      process.stdout.write(fingerprintFigma(figma) + '\n');
      break;
    }
    case 'checksum': {
      const [file] = positional;
      if (!file) die('checksum <file>');
      const c = fileChecksum(file);
      if (!c) die('cannot read ' + file);
      process.stdout.write(c + '\n');
      break;
    }
    case 'record': {
      const [dir, key] = positional;
      if (!dir || !key || !flags.path || !flags.generator) die('record <storyDir> <key> --path <rel> --generator <name@x.y> [..]');
      const state = loadOrInit(dir);
      const derivedFrom = {};
      for (const s of csv(flags['derive-sources'])) {
        if (s === 'tracker' && state.sources && state.sources.tracker) derivedFrom.tracker = state.sources.tracker.hash;
        else if (s === 'jira' && state.sources && state.sources.jira && !state.sources.tracker) derivedFrom.jira = state.sources.jira.hash;
        else if (s === 'jira' && state.sources && state.sources.tracker) {
          process.stderr.write('qa-cli: --derive-sources jira → tracker (this story is fingerprinted from Argus; Jira is retired)\n');
          derivedFrom.tracker = state.sources.tracker.hash;
        }
        else if (s === 'figma' && state.sources && state.sources.figma) derivedFrom.figma = fingerprintFigma(state.sources.figma);
        else die('cannot derive from source "' + s + '" (fingerprint it first)');
      }
      for (const a of csv(flags['derive-artifacts'])) {
        const up = state.artifacts && state.artifacts[a];
        if (!up || !up.checksum) die('cannot derive from artifact "' + a + '" (record it first)');
        derivedFrom[a] = up.checksum;
      }
      const checksum = fileChecksum(path.join(dir, flags.path));
      if (!checksum) die('artifact file not found: ' + flags.path);
      const record = {
        path: flags.path,
        status: flags.status || 'complete',
        generatedAt: new Date().toISOString(),
        generator: flags.generator,
        derivedFrom,
        checksum,
      };
      let domains = csv(flags.domains);
      // Team scoping: default to the team's domains; refuse another team's domain without an approval.
      let allowed = null;
      try { allowed = allowedDomainsFor(state); } catch (e) { die(e.message); }
      if (allowed) {
        if (!domains.length && DOMAIN_CONSUMERS.includes(key)) domains = allowed;
        // Only judge KNOWN domains here; a typo falls through to the clearer "unknown domain" error below.
        const knownNow = currentDomains();
        const outside = domains.filter((d) => knownNow[d] && !allowed.includes(d));
        if (outside.length) {
          die(`cannot record "${key}" with domain(s) ${outside.join(', ')}: not in team ${state.team}'s domains `
            + `(${allowed.join(', ') || 'none'}) and no operator-approved cross-domain read for this story.\n`
            + `     -> if the story genuinely needs it: qa-cli.js cross-domain <storyDir> ${outside[0]} --by "<operator>" --reason "<why>"`);
        }
      }
      if (domains.length) {
        record.domains = domains;
        // Rule (e) compares the artifact's declared domains against the TOP-LEVEL fingerprint map, so
        // the map has to be written here — without it `domainChanged` sees no stored side and always
        // returns false, which is how a business-rule change quietly invalidated nothing.
        const known = currentDomains();
        const unknown = domains.filter((d) => !known[d]);
        if (unknown.length) die(`unknown domain(s): ${unknown.join(', ')} (expected one of: ${Object.keys(known).join(', ') || 'none found'})`);
        state.domains = { ...(state.domains || {}), ...pickDomains(known, domains) };
      }

      // ---- HARD PHASE DEPENDENCY (added 2026-07-29 after B10-56717) --------------------------
      // `automation-gen` is phase 4 and `execution` is phase 5, but nothing stopped execution from
      // being recorded while automation was still missing or `partial`. On B10-56717 the phases were
      // run out of order and automation ended up never generated at all — no test class, no page
      // objects, and not even a story branch — while every other artifact reported `complete`.
      // Recording `execution` now requires automation to be `complete`, or an explicit, recorded
      // operator deferral (`--automation-deferred-by "<who>: <reason>"`).
      for (const [k, dep] of Object.entries(PHASE_DEPS)) {
        if (key !== k) continue;
        const upstream = state.artifacts && state.artifacts[dep];
        const deferral = state.deferrals && state.deferrals[dep];
        if (deferral) continue;
        if (!upstream) die(`cannot record "${k}": "${dep}" has not been recorded yet (phase order), and no operator deferral exists.\n     -> generate it, or record the deferral: qa-cli.js defer <storyDir> ${dep} --by "<operator>" --reason "<reason>"`);
        if (upstream.status !== 'complete') die(`cannot record "${k}": "${dep}" is "${upstream.status}", not "complete", and no operator deferral exists.\n     -> finish it, or record the deferral: qa-cli.js defer <storyDir> ${dep} --by "<operator>" --reason "<reason>"`);
      }

      // ---- APPROVAL GATE (added 2026-08-09 with the shift-left test-case move) -----------------
      // Test cases are generated pre-development and reviewed against a checklist — but only an
      // OPERATOR approves them, and only approved cases are imported. Reviewing and approving cannot
      // be the same act by the same actor, or the gate is decorative (cf. B10-56717's self-granted
      // "or deferred with reason").
      const approvalDep = APPROVAL_DEPS[key];
      if (approvalDep) {
        const approved = state.approvals && state.approvals[approvalDep.artifact];
        const deferred = state.deferrals && state.deferrals[approvalDep.viaDeferralOf];
        if (!approved && !deferred) {
          die(`cannot record "${key}": "${approvalDep.artifact}" have not been approved by an operator.\n` +
              `     -> approve them:  qa-cli.js approve <storyDir> ${approvalDep.artifact} --by "<operator>"\n` +
              `     -> or record a deferral of the gate:  qa-cli.js defer <storyDir> ${approvalDep.viaDeferralOf} --by "<operator>" --reason "<why>"`);
        }
      }

      qs.setArtifact(state, key, record);
      qs.save(dir, state);
      process.stdout.write(JSON.stringify({ key, ...record }, null, 2) + '\n');
      break;
    }
    case 'defer': {
      // Record an OPERATOR-APPROVED deferral of a phase. This is the only way past PHASE_DEPS and the
      // only thing `complete-check` accepts in place of a `complete` artifact. It exists so a deferral
      // is a decision with a name attached, not a silent self-exemption — the failure on B10-56717,
      // where CLAUDE.md §5's "(or deferred with reason)" was invoked without ever asking the operator.
      const [dir, key] = positional;
      if (!dir || !key || !flags.by || !flags.reason) die('defer <storyDir> <key> --by "<operator>" --reason "<why>"');
      const state = loadOrInit(dir);
      state.deferrals = state.deferrals || {};
      state.deferrals[key] = { approvedBy: String(flags.by), reason: String(flags.reason), at: new Date().toISOString() };
      qs.save(dir, state);
      process.stdout.write(JSON.stringify({ deferred: key, ...state.deferrals[key] }, null, 2) + '\n');
      break;
    }
    case 'approve': {
      // Record an OPERATOR APPROVAL of an artifact and SNAPSHOT it, so the approved version survives
      // whatever validation does to the living file. Added 2026-08-09 with the shift-left test-case
      // move: Workflow 2 may add/update/remove cases, and "should not silently overwrite the original
      // baseline" needs a mechanism, not a promise. The snapshot + checksum is that mechanism —
      // `complete-check` fails a run whose approved artifact drifted with no reconciliation log.
      const [dir, key] = positional;
      if (!dir || !key || !flags.by) die('approve <storyDir> <key> --by "<operator>" [--note "<note>"]');
      const state = loadOrInit(dir);
      const rec = state.artifacts && state.artifacts[key];
      if (!rec) die(`cannot approve "${key}": it has not been recorded yet.`);
      if (rec.status !== 'complete' && rec.status !== 'modified') die(`cannot approve "${key}": status is "${rec.status}".`);

      // A coverage-changing decision is authoritative only once the operator ratifies it. Approving the
      // suite while one is still `proposed` is exactly how reduced coverage becomes the baseline without
      // anyone deciding to reduce it — on B10-57764 clarification A-3 removed AC5's visual assertion and
      // no later phase re-opened it, so two defects lived in the unasserted half (B10-59276/B10-59278).
      if (key === 'testcases') {
        const open = Object.entries(state.coverageChanges || {}).filter(([, c]) => c.status === 'proposed');
        if (open.length) {
          die(`cannot approve "testcases": ${open.length} coverage-changing decision(s) still proposed —\n`
            + open.map(([id, c]) => `       ${id}  [${c.source}] ${(c.affects || []).join(',')}  ${(c.kind || []).join(',')}`).join('\n')
            + `\n     These reduce or change planned validation and must be ratified or rejected FIRST:\n`
            + `       node qa-workflow/bin/qa-cli.js coverage-change approve <storyDir> <id> --by "<operator>"\n`
            + `       node qa-workflow/bin/qa-cli.js coverage-change reject  <storyDir> <id> --by "<operator>" --reason "<why>"`);
        }
      }

      const src = path.join(dir, rec.path);
      const ext = path.extname(rec.path);
      const snapshotRel = rec.path.slice(0, rec.path.length - ext.length) + '.approved' + ext;
      fs.copyFileSync(src, path.join(dir, snapshotRel));
      const checksum = fileChecksum(src);

      state.approvals = state.approvals || {};
      // Re-approval after a Phase-C reconciliation must not erase who approved the ORIGINAL suite —
      // the audit question is "what did each approver sign off, and when", not just the latest.
      const prior = state.approvals[key];
      const history = prior ? [...(prior.history || []), (({ history, ...rest }) => rest)(prior)] : [];
      state.approvals[key] = {
        approvedBy: String(flags.by),
        at: new Date().toISOString(),
        artifact: rec.path,
        snapshot: snapshotRel,
        checksum,
        ...(flags.note ? { note: String(flags.note) } : {}),
        ...(history.length ? { history } : {}),
      };
      qs.save(dir, state);
      process.stdout.write(JSON.stringify({ approved: key, ...state.approvals[key] }, null, 2) + '\n');
      break;
    }
    case 'coverage-change': {
      // A decision that REDUCES or CHANGES planned validation. It does not become authoritative just
      // because downstream phases implemented it faithfully — a suite can be perfectly conformant to a
      // wrong premise. Spec: docs/ai/QA_PROCESS.md Principles ("Coverage-changing decisions").
      //
      //   coverage-change add     <storyDir> <id> --source <s> --affects AC-5[,AC-5.2] --kind <k>[,<k>]
      //                                           --reason "<why>" [--was ..] [--now ..] [--evidence ..]
      //                                           [--scope-checked ..] [--source-ref ..]
      //   coverage-change approve <storyDir> <id> --by "<operator>" [--note ..]
      //   coverage-change reject  <storyDir> <id> --by "<operator>" --reason "<why>"
      //   coverage-change list    <storyDir> [--json]        (always exits 0)
      const { CC_KINDS, CC_SOURCES } = require('../lib/schema/validate');
      const [sub, dir, id] = positional;
      if (!sub || !dir) die('coverage-change <add|approve|reject|list> <storyDir> [<id>] ...');

      if (sub === 'list') {
        const state = loadOrInit(dir);
        const all = Object.entries(state.coverageChanges || {});
        if (flags.json) { process.stdout.write(JSON.stringify(state.coverageChanges || {}, null, 2) + '\n'); break; }
        if (!all.length) { process.stdout.write('coverage-change: none recorded\n'); break; }
        for (const [k, c] of all) {
          const mark = c.status === 'approved' ? 'OK  ' : c.status === 'rejected' ? 'REJ ' : 'OPEN';
          process.stdout.write(`  ${mark} ${k.padEnd(18)} [${c.source}] affects ${(c.affects || []).join(',')} · ${(c.kind || []).join(',')}\n`);
          process.stdout.write(`       was:  ${c.was || '—'}\n       now:  ${c.now || '—'}\n       why:  ${c.reason}\n`);
          if (c.scopeChecked) process.stdout.write(`       scope checked: ${c.scopeChecked}\n`);
          if (c.approvedBy) process.stdout.write(`       ${c.status} by ${c.approvedBy} at ${c.at}${c.note ? ' — ' + c.note : ''}\n`);
        }
        const open = all.filter(([, c]) => c.status === 'proposed').length;
        process.stdout.write(`  => ${all.length} decision(s), ${open} awaiting review\n`);
        break;
      }

      if (!id) die(`coverage-change ${sub} <storyDir> <id> ...`);
      const state = loadOrInit(dir);
      state.coverageChanges = state.coverageChanges || {};

      if (sub === 'add') {
        if (!flags.source || !flags.affects || !flags.kind || !flags.reason) {
          die('coverage-change add <storyDir> <id> --source <' + CC_SOURCES.join('|') + '>\n'
            + '       --affects AC-5[,AC-5.2] --kind <' + CC_KINDS.join('|') + '>[,...] --reason "<why>"\n'
            + '       [--was "<planned validation>"] [--now "<what remains>"] [--evidence "<what the reason rests on>"]\n'
            + '       [--scope-checked "<which states/routes the evidence covers>"] [--source-ref "<file#anchor>"]');
        }
        state.coverageChanges[id] = {
          source: String(flags.source),
          ...(flags['source-ref'] ? { sourceRef: String(flags['source-ref']) } : {}),
          affects: csv(flags.affects),
          kind: csv(flags.kind),
          ...(flags.was ? { was: String(flags.was) } : {}),
          ...(flags.now ? { now: String(flags.now) } : {}),
          reason: String(flags.reason),
          ...(flags.evidence ? { evidence: String(flags.evidence) } : {}),
          ...(flags['scope-checked'] ? { scopeChecked: String(flags['scope-checked']) } : {}),
          status: 'proposed',
        };
      } else if (sub === 'approve' || sub === 'reject') {
        const cur = state.coverageChanges[id];
        if (!cur) die(`coverage-change ${sub}: "${id}" has not been recorded.`);
        if (!flags.by) die(`coverage-change ${sub} <storyDir> ${id} --by "<operator>"` + (sub === 'reject' ? ' --reason "<why>"' : ''));
        if (sub === 'reject' && !flags.reason) die(`coverage-change reject <storyDir> ${id} --by "<operator>" --reason "<why>"`);
        // Ratifying is the operator's act, exactly like `approve` and `defer`. Never self-granted.
        state.coverageChanges[id] = {
          ...cur,
          status: sub === 'approve' ? 'approved' : 'rejected',
          approvedBy: String(flags.by),
          at: new Date().toISOString(),
          ...(flags.note ? { note: String(flags.note) } : {}),
          ...(sub === 'reject' ? { note: String(flags.reason) } : {}),
        };
      } else {
        die('coverage-change <add|approve|reject|list> ...');
      }

      qs.save(dir, state);
      process.stdout.write(JSON.stringify({ id, ...state.coverageChanges[id] }, null, 2) + '\n');
      if (state.coverageChanges[id].status === 'rejected') {
        process.stdout.write('\n  Rejected: the coverage STAYS. The suite must cover ' + (state.coverageChanges[id].affects || []).join(', ')
          + ' — re-open test-design and re-run the review gate.\n');
      }
      break;
    }
    case 'knowledge': {
      // Which product knowledge may this session read? Team profile (domains + surfaces) → file list.
      // With a story dir it uses the story's team, surfaces and approved cross-domain reads.
      const [dir] = positional;
      const state = dir ? qs.load(dir) : null;
      if (dir && !state) die('no qa-state.json in ' + dir + ' (run init first, or omit the dir and pass --team)');
      const teamId = flags.team ? String(flags.team) : ((state && state.team) || team.selectedTeamId());
      if (!teamId) die('no QA team selected — set QA_TEAM or `team` in automation/config/credentials.local.js, or pass --team <id>');
      const storySurfaces = csv(flags.surfaces).length ? csv(flags.surfaces) : (state && state.storySurfaces) || undefined;
      let plan;
      try { plan = knowledgePlan({ teamId, storySurfaces, crossDomains: state && state.crossDomains }); } catch (e) { die(e.message); }
      process.stdout.write(flags.json ? JSON.stringify(plan, null, 2) + '\n' : formatPlan(plan));
      break;
    }
    case 'team-init': {
      // Any squad bootstraps the same way: a profile with the org-wide values filled in (B10, bug type
      // 10084), the Argus tracker block, and the squad's own values from flags or TODO (the doctor then asks for each TODO).
      const [id] = positional;
      if (!id) die('team-init <id> [--name "<Squad>"] [--surfaces web,mobile,backend] [--domains a,b] [--tracker-projects BS] [--story-projects MA,CA] [--web-tracker-components ..] [--mobile-tracker-components ..] [--live-prd n] [--web-squad ..] [--web-components ..] [--mobile-squad ..] [--mobile-components ..] [--bs-project PR-n] [--bs-numeric-project n] [--bs-folder n]');
      const { initTeam } = require('../lib/knowledge/scaffold');
      let r;
      try {
        r = initTeam(id, { name: flags.name, surfaces: flags.surfaces, domains: flags.domains, webSquad: flags['web-squad'], webComponents: flags['web-components'],
          mobileSquad: flags['mobile-squad'], mobileComponents: flags['mobile-components'], bsProject: flags['bs-project'],
          bsNumericProject: flags['bs-numeric-project'], bsFolder: flags['bs-folder'],
          trackerProjects: flags['tracker-projects'], storyProjects: flags['story-projects'], webTrackerComponents: flags['web-tracker-components'],
          mobileTrackerComponents: flags['mobile-tracker-components'], livePrdId: flags['live-prd'] });
      } catch (e) { die(e.message); }
      process.stdout.write(JSON.stringify({ created: path.relative(REPO_ROOT, r.file), todo: r.todo }, null, 2) + '\n');
      process.stderr.write(`next: set  team: '${id}'  in credentials.local.js (or QA_TEAM=${id}), fill any TODO, then run team onboarding\n`
        + `      (qa-workflow/skills/team-onboarding) — it creates your domain with \`qa-cli.js domain-init <id> --owner ${id}\`.\n`);
      break;
    }
    case 'domain-init': {
      // A new product domain: folder + SKILL.md (version, so `record` accepts it) + provenance-headed rules
      // file + registry entry (owner, markers, terms) + the owner team's `domains`. Refuses to overwrite.
      const [id] = positional;
      if (!id || !flags.owner) die('domain-init <id> --owner <team> [--description "..."] [--markers "re1,re2"] [--terms "re1,re2"] [--no-team]');
      const { initDomain } = require('../lib/knowledge/scaffold');
      let r;
      try {
        r = initDomain(id, { owner: String(flags.owner), description: flags.description, markers: flags.markers, terms: flags.terms, addToTeam: !flags['no-team'] });
      } catch (e) { die(e.message); }
      process.stdout.write(JSON.stringify({ created: path.relative(REPO_ROOT, r.dir), registered: r.entry, addedToTeam: r.addedToTeam }, null, 2) + '\n');
      if (!r.entry.markers.length) process.stderr.write('note: no --markers given — core files are not yet protected from this domain\'s knowledge. Add identifiers ONLY this domain uses (internal names, codes, tables) to knowledge.json.\n');
      break;
    }
    case 'knowledge-lint': {
      // Exit 1 on an untagged/unsourced fact, a missing section, a secret, or another team's domain in a
      // team context; on a missing provenance header or a secret in a domain folder.
      const target = positional[0];
      const { lintTeamContext, lintDomain } = require('../lib/knowledge/lint');
      let res; let what;
      if (target && /qa-workflow[\\/]domains[\\/]/.test(path.resolve(target))) {
        what = path.relative(REPO_ROOT, path.resolve(target));
        res = lintDomain(path.resolve(target));
      } else {
        const teamId = flags.team ? String(flags.team) : (target ? path.basename(path.resolve(target)) : team.selectedTeamId());
        if (!teamId) die('knowledge-lint [teams/<id> | qa-workflow/domains/<id>] [--team <id>] — no team selected');
        let profile;
        try { profile = team.loadTeam({ id: teamId }); } catch (e) { die(e.message); }
        const dir = target ? path.resolve(target) : team.teamContextDir(profile);
        what = path.relative(REPO_ROOT, dir);
        res = lintTeamContext(dir, { ownDomains: team.teamDomains(profile), registry: require('../registry/knowledge.json') });
      }
      if (flags.json) process.stdout.write(JSON.stringify({ target: what, ok: !res.errors.length, ...res }, null, 2) + '\n');
      else {
        for (const e of res.errors) process.stderr.write(`   ✗ ${e.at}  ${e.code}: ${e.message}\n`);
        for (const w of res.warnings) process.stderr.write(`   ! ${w.at}  ${w.code}: ${w.message}\n`);
        const s = res.stats;
        process.stdout.write(`knowledge-lint ${what}: ${res.errors.length ? 'FAILED' : 'OK'}`
          + (s ? ` — ${s.confirmed} confirmed · ${s.tester} tester-provided · ${s.inferred} inferred · ${s.unknown} unknown · ${s.outdated} outdated` : '') + '\n');
      }
      if (res.errors.length) process.exit(1);
      break;
    }
    case 'knowledge-status': {
      // Is the team context still true? Age + whether confirmed facts cite code that has since changed.
      // Read-only; always exits 0 (it reports, the doctor decides).
      const teamId = flags.team ? String(flags.team) : team.selectedTeamId();
      if (!teamId) die('knowledge-status [--team <id>] [--max-age-days 90] [--json] — no team selected');
      let profile;
      try { profile = team.loadTeam({ id: teamId }); } catch (e) { die(e.message); }
      const { knowledgeStatus } = require('../lib/knowledge/status');
      const creds = require('../../automation/config/credentials');
      const st = knowledgeStatus(team.teamContextDir(profile), { repos: creds.repos(), maxAgeDays: flags['max-age-days'] != null ? Number(flags['max-age-days']) : undefined });
      if (flags.json) { process.stdout.write(JSON.stringify({ team: profile.id, ...st }, null, 2) + '\n'); break; }
      if (!st.exists) { process.stdout.write(`${profile.id}: no team context — run team onboarding\n`); break; }
      process.stdout.write(`${profile.id}: verified ${st.verifiedAt} (${st.ageDays} days ago, threshold ${st.maxAgeDays}) · ${st.unknown} unknown · ${st.outdated} outdated\n`);
      for (const c of st.citations) process.stdout.write(`   ${c.state.padEnd(12)} repo:${c.repo}@${c.sha.slice(0, 10)}:${c.path}\n`);
      process.stdout.write(st.stale ? `   → STALE: ${st.reasons.join('; ')}\n` : '   → fresh\n');
      break;
    }
    case 'repos': {
      // The team's repositories (teams/<team>/repos.json) joined with THIS tester's grants
      // (credentials.local.js → repos). Only `git rev-parse HEAD` runs, and only on granted clones.
      const teamId = flags.team ? String(flags.team) : team.selectedTeamId();
      if (!teamId) die('repos [--team <id>] [--json] — no team selected');
      let profile;
      try { profile = team.loadTeam({ id: teamId }); } catch (e) { die(e.message); }
      const file = path.join(team.teamContextDir(profile), 'repos.json');
      let listed = [];
      try { listed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { listed = []; }
      const grants = require('../../automation/config/credentials').repos();
      const rows = listed.map((r) => {
        const g = grants[r.id] || {};
        const located = !!(g.path && fs.existsSync(g.path));
        let headSha = null;
        if (g.granted === true && located) {
          try { headSha = require('child_process').execFileSync('git', ['-C', g.path, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { headSha = null; }
        }
        return { id: r.id, role: r.role, url: r.url, components: r.components || [], granted: g.granted === true, located, path: located ? g.path : null, headSha };
      });
      if (flags.json) { process.stdout.write(JSON.stringify({ team: profile.id, repos: rows }, null, 2) + '\n'); break; }
      if (!rows.length) process.stdout.write(`${profile.id}: no repositories listed (${path.relative(REPO_ROOT, file)})\n`);
      for (const r of rows) {
        const state = r.granted ? (r.located ? `granted · HEAD ${r.headSha ? r.headSha.slice(0, 10) : '?'}` : 'granted · path NOT FOUND') : 'NOT granted — never read';
        process.stdout.write(`  ${r.id.padEnd(24)} ${String(r.role).padEnd(9)} ${state}\n`);
      }
      break;
    }
    case 'cross-domain': {
      // Record an OPERATOR-APPROVED read of another team's domain for THIS story (e.g. a payment story
      // that touches the card panel). Without it, `record` refuses that domain. A name is attached so
      // "someone decided" and "it leaked" never look alike.
      const [dir, domain] = positional;
      if (!dir || !domain || !flags.by || !flags.reason) die('cross-domain <storyDir> <domain> --by "<operator>" --reason "<why>"');
      const known = team.knownDomains();
      if (!known.includes(domain)) die(`unknown domain "${domain}" (known: ${known.join(', ')})`);
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir + ' (run init first)');
      if (!state.team) die('this story has no team recorded (a legacy qa-state.json) — run: qa-cli.js init <storyDir> <TICKET> --team <id>');
      state.crossDomains = state.crossDomains || {};
      state.crossDomains[domain] = { approvedBy: String(flags.by), reason: String(flags.reason), at: new Date().toISOString() };
      qs.save(dir, state, { validate: !!storySource(state) });
      process.stdout.write(JSON.stringify({ team: state.team, crossDomain: domain, ...state.crossDomains[domain] }, null, 2) + '\n');
      break;
    }
    case 'skip': {
      // Record that a CONDITIONAL phase was deliberately not run. Distinct from `defer`: a deferral
      // postpones something the run owed you; a skip states that a conditional artifact was not needed.
      // Both carry a name, because "we decided not to" and "nobody thought about it" must not look alike.
      const [dir, key] = positional;
      if (!dir || !key || !flags.by || !flags.reason) die('skip <storyDir> <key> --by "<operator>" --reason "<why>"');
      const { DAG } = require('../lib/freshness/dag');
      if (!DAG[key] || !DAG[key].optional) {
        die(`"${key}" is not a conditional artifact — it cannot be skipped, only deferred.\n     -> qa-cli.js defer <storyDir> ${key} --by "<operator>" --reason "<why>"`);
      }
      const state = loadOrInit(dir);
      state.skips = state.skips || {};
      state.skips[key] = { decidedBy: String(flags.by), reason: String(flags.reason), at: new Date().toISOString() };
      qs.save(dir, state);
      process.stdout.write(JSON.stringify({ skipped: key, ...state.skips[key] }, null, 2) + '\n');
      break;
    }
    case 'testcase-lint': {
      // The mechanical half of the test-case review gate (skills/testcase-review/SKILL.md checks
      // 1, 3, 5-partial, 6 and 9). Exits 1 on any error, so the gate is an exit code rather than a
      // self-assessment. The judgement checks stay with the reviewer.
      const [dirOrFile] = positional;
      if (!dirOrFile) die('testcase-lint <storyDir|csvFile> [--acs AC-1,AC-2] [--acs-from <file>] [--require-screens] [--new] [--json]');
      const { parseTestCases, extractAcs, extractAcTexts } = require('../lib/testcases/parse');
      const { lintTestCases } = require('../lib/testcases/lint');

      let file = dirOrFile;
      let ccExcluded = {};
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
        const state = qs.load(file);
        // A clause removed by an operator-RATIFIED coverage change is excluded, not uncovered.
        // A `proposed` one stays an error: ratification, not the proposal, is what releases the clause.
        for (const [id, c] of Object.entries((state && state.coverageChanges) || {})) {
          if (c.status !== 'approved') continue;
          if (!(c.kind || []).some((k) => k === 'removes-ac-coverage' || k === 'declared-not-testable')) continue;
          for (const ac of c.affects || []) ccExcluded[ac] = id;
        }
        const rel = (state && state.artifacts && state.artifacts.testcases && state.artifacts.testcases.path) || 'testcases/testcases.csv';
        file = path.join(dirOrFile, rel);
      }
      if (!fs.existsSync(file)) die('testcase-lint: cannot find the test-case CSV: ' + file);

      let acs = csv(flags.acs);
      let acTexts = [];
      if (flags['acs-from']) {
        if (!fs.existsSync(String(flags['acs-from']))) die('testcase-lint: --acs-from file not found: ' + flags['acs-from']);
        const acDoc = fs.readFileSync(String(flags['acs-from']), 'utf8');
        if (!acs.length) acs = extractAcs(acDoc);
        // The AC's own WORDING is what the clause signal reads — an AC is not one assertion just
        // because it has one id (QA_PROCESS Phase 3).
        acTexts = extractAcTexts(acDoc);
      }
      const excludedAcs = acs.filter((a) => ccExcluded[a]);
      acs = acs.filter((a) => !ccExcluded[a]);
      for (const a of excludedAcs) process.stderr.write(`  excluded  ${a} — ratified coverage change ${ccExcluded[a]}\n`);
      const parsed = parseTestCases(fs.readFileSync(file, 'utf8'));
      const result = lintTestCases(parsed, { acs, acTexts, requireScreens: !!flags['require-screens'], newImport: !!flags.new });

      if (flags.json) process.stdout.write(JSON.stringify({ file, ...result }, null, 2) + '\n');
      else {
        const s = result.summary;
        process.stdout.write(`testcase-lint  ${file}\n`);
        process.stdout.write(`  ${s.cases} cases · ${s.steps} steps · AC declared ${s.acs.declared}, covered ${s.acs.covered.length}${s.acs.uncovered.length ? ', UNCOVERED ' + s.acs.uncovered.join(',') : ''}${s.acs.clauses && s.acs.clauses.length ? ' · clauses ' + s.acs.clauses.join(',') : ''}\n`);
        process.stdout.write(`  types: ${Object.entries(s.byType).filter(([, n]) => n).map(([t, n]) => `${t}=${n}`).join(' ') || '—'}\n`);
        for (const f of result.findings) {
          process.stdout.write(`  ${f.severity === 'error' ? 'ERROR' : 'warn '}  ${f.code.padEnd(24)} ${f.line ? 'line ' + String(f.line).padEnd(5) : '           '} ${f.message}\n`);
        }
        process.stdout.write(`  => ${result.errors} error(s), ${result.warnings} warning(s)\n`);
      }
      if (result.errors) process.exit(1);
      break;
    }
    case 'status': {
      // "Where is this story?" — the question `show` (a JSON dump) and `complete-check` (a gate)
      // both answer badly. Planned in ADR-001 §3.3 and never built. Always exits 0.
      const [dir] = positional;
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir);
      const { DAG } = require('../lib/freshness/dag');
      const profile = flags.profile ? String(flags.profile) : 'full';
      if (!PROFILES[profile]) die(`unknown --profile "${profile}" (one of: ${Object.keys(PROFILES).join(', ')})`);

      const generators = currentGenerators();
      const rows = PROFILES[profile].map((key) => {
        const a = (state.artifacts || {})[key];
        const deferral = (state.deferrals || {})[key];
        const approval = (state.approvals || {})[key];
        const want = generators[key];
        const outdated = !!(a && want && a.generator && a.generator !== want && a.generator.split('@')[0] === want.split('@')[0]);
        return {
          key,
          status: deferral ? 'deferred' : (a ? a.status : 'missing'),
          generator: a ? a.generator : null,
          currentGenerator: want || null,
          methodologyOutdated: outdated,
          approvedBy: approval ? approval.approvedBy : null,
          note: deferral ? `deferred by ${deferral.approvedBy}: ${deferral.reason}` : null,
        };
      });
      const conditional = Object.keys(DAG).filter((k) => DAG[k].optional).map((key) => ({
        key,
        status: (state.skips || {})[key] ? 'skipped' : ((state.artifacts || {})[key] ? state.artifacts[key].status : 'not run'),
        note: (state.skips || {})[key] ? `skipped by ${state.skips[key].decidedBy}: ${state.skips[key].reason}` : null,
      }));

      // What to do next, and what is standing in the way.
      const pending = rows.find((r) => r.status !== 'complete' && r.status !== 'modified' && r.status !== 'deferred');
      let next = pending ? pending.key : null;
      const blockers = [];
      if (next) {
        const dep = PHASE_DEPS[next];
        if (dep) {
          const up = (state.artifacts || {})[dep];
          if (!(state.deferrals || {})[dep] && (!up || up.status !== 'complete')) blockers.push(`${dep} is ${up ? up.status : 'missing'}`);
        }
        const ap = APPROVAL_DEPS[next];
        if (ap && !(state.approvals || {})[ap.artifact] && !(state.deferrals || {})[ap.viaDeferralOf]) {
          blockers.push(`${ap.artifact} awaiting operator approval (qa-cli.js approve "${dir}" ${ap.artifact} --by "<operator>")`);
        }
      }
      const outdatedKeys = rows.filter((r) => r.methodologyOutdated);
      const out = { ticket: state.ticket, profile, updatedAt: state.updatedAt, rows, conditional, next, blockers,
        methodologyOutdated: outdatedKeys.map((r) => `${r.key}: ${r.generator} → ${r.currentGenerator}`) };
      // Team scope — only for team-scoped states, so a legacy state's output is unchanged.
      let scope = null;
      if (state.team) {
        let domains = null;
        try { domains = team.teamDomains(team.loadTeam({ id: state.team })); } catch (e) { domains = `error: ${e.message.split('\n')[0]}`; }
        scope = { team: state.team, domains, crossDomains: Object.keys(state.crossDomains || {}), storySurfaces: state.storySurfaces || null };
        out.scope = scope;
      }

      if (flags.json) { process.stdout.write(JSON.stringify(out, null, 2) + '\n'); break; }
      const done = rows.filter((r) => r.status === 'complete' || r.status === 'modified' || r.status === 'deferred').length;
      process.stdout.write(`${state.ticket}  ·  profile ${profile}  ·  ${done}/${rows.length} complete  ·  updated ${state.updatedAt || '—'}\n`);
      if (scope) {
        process.stdout.write(`  team ${scope.team}  ·  domains ${Array.isArray(scope.domains) ? scope.domains.join(',') || '—' : scope.domains}`
          + `  ·  cross-domain ${scope.crossDomains.join(',') || '—'}  ·  surfaces ${scope.storySurfaces ? scope.storySurfaces.join(',') : 'team default'}\n`);
      }
      process.stdout.write('\n');
      for (const r of rows) {
        const mark = r.status === 'complete' ? '✓' : r.status === 'modified' ? '±' : r.status === 'deferred' ? '–' : r.status === 'missing' ? ' ' : '!';
        const extra = [r.approvedBy ? `approved by ${r.approvedBy}` : null, r.note,
          r.methodologyOutdated ? `methodology moved on: ${r.generator} → ${r.currentGenerator}` : null].filter(Boolean).join('  ·  ');
        process.stdout.write(`  ${mark} ${r.key.padEnd(24)} ${String(r.status).padEnd(9)} ${(r.generator || '').padEnd(22)} ${extra}\n`);
      }
      process.stdout.write('\n  conditional:\n');
      for (const c of conditional) process.stdout.write(`    · ${c.key.padEnd(24)} ${String(c.status).padEnd(9)} ${c.note || ''}\n`);
      if (next) {
        process.stdout.write(`\n  → next: ${next}\n`);
        for (const b of blockers) process.stdout.write(`      blocked: ${b}\n`);
      } else process.stdout.write(`\n  → all ${profile} artifacts recorded. Run: qa-cli.js complete-check "${dir}" --profile ${profile}\n`);
      const ccAll = Object.entries(state.coverageChanges || {});
      if (ccAll.length) {
        const ccOpen = ccAll.filter(([, c]) => c.status === 'proposed');
        process.stdout.write(`\n  coverage changes: ${ccAll.length} recorded, ${ccOpen.length} awaiting review\n`);
        for (const [ccId, c] of ccAll) {
          const mark = c.status === 'approved' ? 'OK  ' : c.status === 'rejected' ? 'REJ ' : 'OPEN';
          process.stdout.write(`    ${mark} ${ccId} - ${(c.kind || []).join(',')} on ${(c.affects || []).join(',')}\n`);
        }
        if (ccOpen.length) process.stdout.write('    -> blocks: approve <storyDir> testcases. Ratify: coverage-change approve <storyDir> <id> --by "<operator>"\n');
      }
      if (outdatedKeys.length) process.stdout.write(`\n  ! ${outdatedKeys.length} artifact(s) predate the current methodology — reconcile will mark them stale (rule d).\n`);
      break;
    }
    case 'branch-check': {
      // Assert BOTH repos are on this story's branch. The git hooks in D:\projects validate the branch
      // NAME on push only, so they can never catch the actual B10-56717 failure: no branch was created
      // at all and nothing was pushed, leaving both repos on the PREVIOUS story's branch while a full
      // QA run reported success. Call this at Step 0, where it costs one second.
      const [dir, ticketArg] = positional;
      const state = qs.load(dir);
      const ticket = ticketArg || (state && state.ticket);
      if (!ticket) die('branch-check <storyDir> [TICKET] — ticket not given and not in qa-state.json');
      const repos = csv(flags.repos).length ? csv(flags.repos) : [process.cwd(), frameworkPath()];
      const year = flags.year || String(new Date().getFullYear());
      const pattern = new RegExp(`^${year}/sprintQ\\d+\\.\\d+/${ticket.toLowerCase()}-[a-z0-9-]+$`, 'i');
      const rows = repos.filter(Boolean).map((repo) => {
        const branch = gitBranch(repo);
        return { repo, branch, ok: !!branch && pattern.test(branch) };
      });
      const bad = rows.filter((r) => !r.ok);
      process.stdout.write(JSON.stringify({ ticket, expected: `${year}/sprintQ<n>.<n>/${ticket.toLowerCase()}-<slug>`, repos: rows, ok: bad.length === 0 }, null, 2) + '\n');
      if (bad.length) {
        process.stderr.write('qa-cli: branch-check FAILED — these repos are not on this story\'s branch:\n');
        bad.forEach((r) => process.stderr.write(`     ${r.repo}  ->  ${r.branch || '(no branch)'}\n`));
        process.stderr.write(`     create it in EACH repo:  git checkout -b ${year}/sprintQ<n>.<n>/${ticket.toLowerCase()}-<slug>\n`);
        process.exit(1);
      }
      break;
    }
    case 'visual-coverage': {
      // The visual counterpart of testcase-lint's `uncovered-ac`. Exits 1 on a design frame that was
      // neither compared nor excluded-with-a-reason.
      const [dir] = positional;
      if (!dir) die('usage: visual-coverage <storyDir> [--result <path>]');
      const r = visualCoverage(dir, { result: flags.result });
      process.stdout.write(JSON.stringify(r, null, 2) + '\n');
      if (r.skipped) { process.stdout.write('visual-coverage: skipped — ' + r.reason + '\n'); break; }
      r.warn.forEach((w) => process.stderr.write('   ! ' + w.code + ': ' + w.message + '\n'));
      if (r.errors.length) {
        process.stderr.write('qa-cli: visual-coverage FAILED\n');
        r.errors.forEach((e) => process.stderr.write(`     ${e.code}: ${e.message}\n`));
        process.exit(1);
      }
      process.stdout.write(`visual-coverage OK — ${r.compared}/${r.frames} frames compared `
        + `(${r.engineVerified} engine-verified), ${r.excluded} excluded with a reason\n`);
      break;
    }
    case 'complete-check': {
      // Completion assertion for qa-full / W2. `show` prints state and always exits 0, so a `partial`
      // artifact could sit alongside eleven `complete` ones and never contradict the QA summary.
      // This exits non-zero on anything not `complete` without a recorded operator deferral.
      const [dir] = positional;
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir);
      const profile = flags.profile ? String(flags.profile) : 'full';
      if (!flags.expect && !PROFILES[profile]) die(`unknown --profile "${profile}" (one of: ${Object.keys(PROFILES).join(', ')})`);
      const required = csv(flags.expect).length ? csv(flags.expect) : PROFILES[profile];
      const problems = [];
      for (const key of required) {
        const a = state.artifacts && state.artifacts[key];
        const deferral = state.deferrals && state.deferrals[key];
        if (deferral) continue;
        if (!a) problems.push({ key, issue: 'missing' });
        else if (a.status !== 'complete') problems.push({ key, issue: a.status });
      }

      // Post-approval drift: an approved artifact that changed must carry a recorded reconciliation,
      // so validation can freely add/update/remove cases but can never do it silently.
      for (const [key, ap] of Object.entries(state.approvals || {})) {
        if (!required.includes(key)) continue;
        const a = state.artifacts && state.artifacts[key];
        if (!a || !ap.checksum) continue;
        const now = qs.checksumArtifact(dir, a.path);
        if (now && now !== ap.checksum && !(state.artifacts['testcase-reconciliation'])) {
          problems.push({ key, issue: `changed after approval by ${ap.approvedBy} with no recorded testcase-reconciliation` });
        }
      }

      // An unratified coverage-changing decision means the run's coverage was reduced by a decision
      // nobody signed off. That is not "complete" — it is the B10-57764 failure mode with a paper trail.
      for (const [id, c] of Object.entries(state.coverageChanges || {})) {
        if (c.status === 'proposed') {
          problems.push({ key: `coverage-change:${id}`, issue: `still proposed - affects ${(c.affects || []).join(',')} (${(c.kind || []).join(',')})` });
        }
      }

      // Visual coverage, enforced the same way AC coverage is. A run that exported design frames and
      // silently compared a subset of them is not complete — that is the B10-58669 failure, where six
      // of twelve frames were compared, the pass reported "all match", and every gate stayed green.
      // A deferral on `visual-findings` waives this too, so the operator can still choose to skip it.
      if (required.includes('visual-findings') && !(state.deferrals && state.deferrals['visual-findings'])) {
        const vc = visualCoverage(dir);
        if (!vc.skipped) {
          for (const e of vc.errors) problems.push({ key: 'visual-coverage', issue: `${e.code}: ${e.message}` });
        }
      }

      // Knowledge isolation: every artifact's consumed domains must be the team's, or an approved
      // cross-domain read. Legacy states (no team) are exempt, so their result is unchanged.
      if (state.team) {
        let allowed = null;
        try { allowed = allowedDomainsFor(state); } catch (e) { problems.push({ key: 'team', issue: e.message.split('\n')[0] }); }
        if (allowed) {
          for (const [key, a] of Object.entries(state.artifacts || {})) {
            const outside = (a.domains || []).filter((d) => !allowed.includes(d));
            if (outside.length) {
              problems.push({ key, issue: `domain-out-of-team: consumed ${outside.join(',')}, which is not team ${state.team}'s and has no approved cross-domain read` });
            }
          }
        }
      }

      const deferred = Object.entries(state.deferrals || {}).map(([k, v]) => ({ key: k, ...v }));
      const approved = Object.entries(state.approvals || {}).map(([k, v]) => ({ key: k, approvedBy: v.approvedBy, at: v.at }));
      const result = { ticket: state.ticket, profile: flags.expect ? 'custom' : profile, required: required.length, problems, deferred, approved, ok: problems.length === 0 };
      if (state.team) result.team = state.team;
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      if (problems.length) {
        process.stderr.write('qa-cli: complete-check FAILED — the run is not complete:\n');
        problems.forEach((p) => process.stderr.write(`     ${p.key}: ${p.issue}\n`));
        process.stderr.write('     finish each, or record an operator-approved deferral:\n');
        process.stderr.write('     qa-cli.js defer <storyDir> <key> --by "<operator>" --reason "<why>"\n');
        process.exit(1);
      }
      break;
    }
    case 'reconcile': {
      // Compute the reuse/regenerate plan for Workflow 2. Live fingerprints come from the caller:
      //   - live Jira issue JSON on stdin (optional; else the stored hash = no jira change)
      //   - --figma-file/--figma-nodes/--figma-version[/--figma-frames] (optional; else stored = no change)
      //   - --immaterial  → treat a jira-only change to clarifications as immaterial (carry forward)
      //   - --apply-modified → re-baseline hand-edited artifacts (status "modified") and save
      //   - --expected a,b  → override the reconciled key set (default: baseline)
      const [dir] = positional;
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir);

      const stdin = readStdin().trim();
      const input = stdin ? JSON.parse(stdin) : null;
      // stdin: a story snapshot (D4, the tracker) or a legacy archived Jira issue JSON; none = the stored hash.
      const liveSource = input && input.schema === 'story-snapshot/1' ? { tracker: { hash: fingerprintTracker(input).hash } }
        : input ? { jira: { hash: fingerprintJira(input).hash } }
          : { tracker: { hash: (storySource(state) || {}).hash || null } };
      const liveFigma = flags['figma-file']
        ? fingerprintFigma({ fileKey: flags['figma-file'], nodeIds: csv(flags['figma-nodes']), version: flags['figma-version'], framesHash: flags['figma-frames'] })
        : (state.sources && state.sources.figma ? fingerprintFigma(state.sources.figma) : null);

      const opts = {};
      if (flags.expected) opts.expected = csv(flags.expected);
      if (flags.immaterial) opts.materiality = () => false;
      // Rules (d) and (e), live. `--ignore-lock` suppresses both for a deliberate carry-forward
      // (e.g. a story mid-flight when a skill version bumps) — an explicit choice, printed in the plan.
      const lock = !flags['ignore-lock'];
      if (lock) opts.generators = currentGenerators();
      const liveDomains = lock ? currentDomains() : {};

      const plan = reconcile(state, { ...liveSource, figma: liveFigma, domains: liveDomains }, qs.makeIo(dir), opts);
      plan.lock = lock ? { generators: opts.generators, domains: Object.fromEntries(Object.entries(liveDomains).map(([k, v]) => [k, v.version])) } : 'ignored';

      if (flags['apply-modified'] && plan.modified.length) {
        qs.applyModified(state, plan.modified);
        qs.save(dir, state);
      }
      process.stdout.write(JSON.stringify(plan, null, 2) + '\n');
      break;
    }
    case 'show': {
      const [dir] = positional;
      const state = qs.load(dir);
      if (!state) die('no qa-state.json in ' + dir);
      process.stdout.write(JSON.stringify(state, null, 2) + '\n');
      break;
    }
    case 'visual-compare': {
      // Operator-skill bridge (ADR-003 §3.4): run the deterministic Conformance
      // pipeline for the visual capability. No LLM here — the caller invokes the
      // residual on coverage-gaps / unresolved screens after reading this output.
      const { runScreens } = require('../lib/conformance');
      const visual = require('../capabilities/visual/capability');
      const { figmaExpectedProvider } = require('../capabilities/visual/expected/figma');
      const { dumpActualProvider } = require('../capabilities/visual/actual/dump');

      const raw = flags.in ? fs.readFileSync(flags.in, 'utf8') : readStdin();
      if (!raw || !raw.trim()) die('visual-compare: provide input JSON via --in <file> or stdin');
      let input;
      try { input = JSON.parse(raw); } catch (e) { die('visual-compare: invalid JSON (' + e.message + ')'); }

      let expected = Array.isArray(input.expected) ? input.expected : null;
      let actual = Array.isArray(input.actual) ? input.actual : null;
      if (!expected && Array.isArray(input.figmaFrames)) expected = figmaExpectedProvider.load(input.figmaFrames);
      if (!actual && Array.isArray(input.dumps)) actual = dumpActualProvider.capture(input.dumps);
      if (!actual && Array.isArray(input.rawDumps)) actual = dumpActualProvider.captureRaw(input.rawDumps);
      if (!Array.isArray(expected) || !Array.isArray(actual)) {
        die('visual-compare: need {expected:[],actual:[]} or {figmaFrames:[],dumps:[]|rawDumps:[]}');
      }

      const result = runScreens(visual, { expected, actual, ctx: input.ctx || {} });
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      break;
    }
    case 'visual-evaluate': {
      // FULL story evaluation (ADR-003 Phase 3): deterministic-first, then the L8
      // residual runner. AI is opt-in via --judge claude (ClaudeJudge on the residual
      // only); the deterministic engine stays transport-agnostic either way.
      const { evaluateStory } = require('../lib/conformance');
      const visual = require('../capabilities/visual/capability');
      const { makeClaudeJudge } = require('../capabilities/visual/claude-judge');
      const { figmaExpectedProvider } = require('../capabilities/visual/expected/figma');
      const { dumpActualProvider } = require('../capabilities/visual/actual/dump');
      const { loadScreenRegistry } = require('../capabilities/visual/registry');
      const { expectedScreensFromRegistry } = require('../capabilities/visual/expected/build');
      const { enrichRegistryWithFigma } = require('../capabilities/visual/expected/figma-resolve');

      const raw = flags.in ? fs.readFileSync(flags.in, 'utf8') : readStdin();
      if (!raw || !raw.trim()) die('visual-evaluate: provide input JSON via --in <file> or stdin');
      let input;
      try { input = JSON.parse(raw); } catch (e) { die('visual-evaluate: invalid JSON (' + e.message + ')'); }

      let expected = Array.isArray(input.expected) ? input.expected : null;
      let actual = Array.isArray(input.actual) ? input.actual : null;

      if (!expected && input.useRegistry) {
        // Decision 2: registry stays stable; enrich live figma ids from the story URL.
        let reg = loadScreenRegistry();
        const figmaUrl = flags['figma-url'] || input.figmaUrl;
        if (figmaUrl || input.figmaFileKey || input.nodeIdByFrameName) {
          reg = enrichRegistryWithFigma(reg, { figmaUrl, fileKey: input.figmaFileKey, nodeIdByFrameName: input.nodeIdByFrameName });
        }
        expected = expectedScreensFromRegistry(reg, { figmaByNode: input.figmaByNode || {}, platforms: input.platforms, locales: input.locales });
      }
      if (!expected && Array.isArray(input.figmaFrames)) expected = figmaExpectedProvider.load(input.figmaFrames);
      if (!actual && Array.isArray(input.dumps)) actual = dumpActualProvider.capture(input.dumps);
      if (!actual && Array.isArray(input.rawDumps)) actual = dumpActualProvider.captureRaw(input.rawDumps);
      if (!Array.isArray(expected) || !Array.isArray(actual)) {
        die('visual-evaluate: need {expected,actual} or ({useRegistry}|{figmaFrames}) + {dumps|rawDumps}');
      }

      // Decision 1: AI transport is INJECTED. Default = no judge (deterministic-only).
      const judge = flags.judge === 'claude' ? makeClaudeJudge({ model: flags.model }) : undefined;
      const result = await evaluateStory(visual, { expected, actual }, { judge });
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      break;
    }
    case 'figma-export': {
      // STEP 2 one-liner: REST export (scale=2) of a story's Figma frames → PNGs.
      // --url derives fileKey+node; a FRAME exports as-is, a SECTION explodes into
      // its child frames. Prints a manifest + framesHash; with --story it also writes
      // sources.figma (fileKey/nodeIds/framesHash) into qa-state.json.
      let FigmaExporter;
      try { FigmaExporter = require('../../automation/helpers/FigmaExporter'); }
      catch (e) { die('figma-export: cannot load FigmaExporter (' + e.message + ')'); }
      const { sha256, fileChecksum } = require('../lib/freshness/fingerprint');

      let fileKey = flags.file;
      let urlNode = null;
      if (flags.url) {
        try { fileKey = FigmaExporter.fileKeyFromUrl(flags.url); } catch (e) { die(e.message); }
        urlNode = FigmaExporter.nodeIdFromUrl(flags.url);
      }
      if (!fileKey) die('figma-export: need --url <figmaUrl> or --file <key>');
      const outDir = flags.out || (flags.story ? path.join(String(flags.story), 'figma-analysis', 'frames') : null);
      if (!outDir) die('figma-export: need --out <dir> or --story <storyDir>');
      const scale = Number(flags.scale) || 2;

      const fx = new FigmaExporter();
      let manifest;
      try {
        if (flags.page) {
          manifest = await fx.exportPage({ fileKey, pageName: String(flags.page), outDir, scale });
        } else {
          const explicit = csv(flags.nodes).map((s) => s.replace('-', ':'));
          let nodes;
          if (explicit.length) {
            nodes = explicit.map((id) => ({ id, name: flags.name ? `${flags.name}_${id.replace(':', '_')}` : id.replace(':', '_') }));
          } else if (urlNode) {
            // Inspect is an OPTIONAL optimization on the heavily rate-limited /v1/files
            // endpoint. If it 429s/fails, fall back to exporting the node directly via
            // /v1/images (far less limited) — never fatal.
            let info = null;
            try { info = await figmaInspectNode(fx.token, fileKey, urlNode); }
            catch (e) { process.stderr.write(`figma-export: node inspect skipped (${e.message}) — exporting the node directly via /images.\n`); }
            nodes = info && info.type === 'SECTION' && info.children.length
              ? info.children.map((k) => ({ id: k.id, name: k.name }))
              : [{ id: urlNode, name: flags.name || (info && info.name) || `frame_${urlNode.replace(':', '_')}` }];
          } else {
            die('figma-export: need a node — --url with node-id, --nodes a:b,c:d, or --page <name>');
          }
          manifest = await fx.exportNodes({ fileKey, outDir, scale, nodes });
        }
      } catch (e) {
        if (/HTTP 429/.test(e.message)) {
          die('figma-export: Figma REST rate-limited (' + e.message + ').\n' +
              '  REST quota likely exhausted (Starter-plan PAT monthly content limit). This is the FALLBACK path —\n' +
              '  use the PRIMARY browser-session Copy-as-PNG capture instead: check `node qa-workflow/bin/figma-connect.js --status`,\n' +
              '  reconnect via `node qa-workflow/bin/figma-connect.js` if that exits 3 (session at auth/figma-auth.json), or retry after the reset.');
        }
        throw e;
      }

      const checks = manifest.filter((m) => m.file).map((m) => fileChecksum(m.file)).filter(Boolean).sort();
      const framesHash = checks.length === 0 ? null : checks.length === 1 ? checks[0] : sha256(checks.join(''));

      if (flags.story && framesHash) {
        const state = loadOrInit(String(flags.story), flags.ticket);
        state.sources = state.sources || {};
        state.sources.figma = { fileKey, nodeIds: manifest.map((m) => m.id), framesHash };
        qs.save(String(flags.story), state, { validate: false });
      }

      process.stdout.write(JSON.stringify({
        fileKey, outDir, scale, framesHash,
        frames: manifest.map((m) => ({ id: m.id, name: m.name, file: m.file, bytes: m.bytes, rendered: !!m.bytes })),
      }, null, 2) + '\n');
      break;
    }
    default:
      die('unknown command "' + (cmd || '') + '". See header for usage.');
  }
}

main().catch((e) => { process.stderr.write('qa-cli: ' + (e && e.message ? e.message : e) + '\n'); process.exit(1); });
