#!/usr/bin/env node
/**
 * Breadfast QA — environment doctor.
 *
 *   npm run doctor
 *
 * Checks every prerequisite a QA engineer needs, on Windows AND macOS/Linux, and
 * prints a fix-it hint for each gap instead of failing silently. Read-only: it
 * never writes files, never calls a Breadfast backend, and never needs secrets.
 *
 * NOTHING THE TESTER CAN ADD LATER BLOCKS (operator rule 2026-11-24: "if the tester did not add any step the
 * process should ask for it, and not block the setup or the execution"). Four levels:
 *   ok     · fine
 *   ask    · missing, and Claude asks for it — in one batch at the start of a run, and again right before the
 *            step that needs it (`fix.when`). The tester may skip it; the run goes on and only that step waits.
 *   warn   · informational (line endings, a folder that will be created)
 *   fail   · the scripts cannot run at all: Node too old, no Git, an incomplete clone, the wrong folder open.
 * Exit code 1 only on `fail`.
 *
 * Modes:
 *   npm run doctor                      human report (default)
 *   node scripts/doctor.mjs --json      machine report for Claude: { ready, blocking[], ask[], warnings[], ok[] },
 *                                       each problem carrying a `fix` (the key/env to set or command to run,
 *                                       and `when` — the step that first needs it)
 *   node scripts/doctor.mjs --session-start
 *                                       the SessionStart hook (.claude/settings.json): skips the slow
 *                                       tool probes, prints a short brief into Claude's context telling it
 *                                       what to ask the user for before any workflow, and ALWAYS exits 0
 *                                       so a missing credential never stops Claude Code from opening.
 *
 * Credential values are never printed, in any mode — only whether each one is set.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const requireCjs = createRequire(import.meta.url);

const MODE_JSON = process.argv.includes('--json');
const MODE_SESSION = process.argv.includes('--session-start');

const results = [];
/** `fix` is machine-readable: what Claude should ask for / set / run to clear this result. */
const add = (level, name, detail, hint, fix) => results.push({ level, name, detail, hint, fix });
const ok = (name, detail) => add('ok', name, detail);
const warn = (name, detail, hint, fix) => add('warn', name, detail, hint, fix);
const fail = (name, detail, hint, fix) => add('fail', name, detail, hint, fix);
/** Missing, but never a blocker: Claude asks for it before `when` (a key of WHEN). */
const need = (when, name, detail, hint, fix) => add('ask', name, detail, hint, { ...(fix || {}), when });
/** The step that first needs an item — asked for again right before it if the tester skipped it at the start. */
const WHEN = {
  start: 'at the start of a run',
  import: 'before test cases are imported to BrowserStack',
  'bug-filing': 'before a bug is filed (or anything else is written) in Argus',
  mobile: 'before a mobile session or mobile run',
  automation: 'before automation is generated or run',
};

/** Run a command and return trimmed stdout, or null if it isn't on PATH / fails. */
function run(cmd, args) {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20000,
      // Needed on Windows so PATH-resolved shims (.cmd/.bat like npm, mvn) are found.
      shell: isWindows,
    }).trim();
  } catch {
    return null;
  }
}

const firstLine = (s) => (s ? s.split(/\r?\n/)[0].trim() : s);

// ── 1. Runtimes ──────────────────────────────────────────────────────────────
{
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 20) ok('Node.js', `v${process.versions.node}`);
  else fail('Node.js', `v${process.versions.node} — too old`,
    'Install Node 20+ (22 LTS recommended): https://nodejs.org — or `nvm install 22`');
}

{
  const v = firstLine(run('git', ['--version']));
  if (v) ok('Git', v);
  else fail('Git', 'not found on PATH', isWindows
    ? 'Install Git for Windows (includes Git Bash): https://git-scm.com/download/win'
    : 'macOS: `xcode-select --install` or `brew install git`');
}

// At session start Claude Code is obviously running, and the JDK/Maven probes cost seconds on every
// launch — so the session-start brief skips these three tool probes. `npm run doctor` still runs them.
if (!MODE_SESSION) {
  // The engine shells out to the Claude CLI; without it the workflows cannot run.
  const v = firstLine(run('claude', ['--version']));
  // Inside the VS Code / desktop extension the `claude` command is often not on PATH, and the workflows
  // run fine there — so this is informational, never a blocker.
  if (v) ok('Claude CLI', v);
  else warn('Claude CLI', 'not found on PATH (fine if you use Claude Code in VS Code or the desktop app)',
    'For the terminal: install Claude Code and sign in — https://claude.com/claude-code');
}

// ── 2. Optional runtimes (needed only for the mobile/Java automation path) ────
if (!MODE_SESSION) {
  // `java -version` writes to stderr on older JDKs; -version + --version both tried.
  const v = firstLine(run('java', ['--version'])) || firstLine(run('java', ['-version']));
  if (v) ok('Java JDK (mobile automation)', v);
  else need('automation', 'Java JDK (mobile automation)', 'not found on PATH',
    'Only needed to RUN the Java framework. Install JDK 17+ (`brew install --cask temurin` / adoptium.net)',
    { type: 'install', tool: 'JDK 17+', run: isWindows ? 'winget install EclipseAdoptium.Temurin.17.JDK' : 'brew install --cask temurin' });
}

if (!MODE_SESSION) {
  const v = firstLine(run('mvn', ['-v']));
  if (v) ok('Maven (mobile automation)', v);
  else need('automation', 'Maven (mobile automation)', 'not found on PATH',
    'Only needed to RUN the Java framework. `brew install maven`, or use IntelliJ\'s bundled Maven',
    { type: 'install', tool: 'Maven 3.9+', run: isWindows ? 'winget install Apache.Maven' : 'brew install maven' });
}

// ── 3. Repo integrity ────────────────────────────────────────────────────────
{
  const required = ['CLAUDE.md', path.join('docs', 'ai'), 'qa-workflow', 'automation'];
  const missing = required.filter((r) => !existsSync(path.join(repoRoot, r)));
  if (!missing.length) ok('Repo layout', `companion root detected at ${repoRoot}`);
  else fail('Repo layout', `missing: ${missing.join(', ')}`,
    'Run this from the repo root of a full clone (a partial/zip download will not work)');
}

{
  const skills = path.join(repoRoot, '.claude', 'skills');
  const expected = ['qa-setup', 'qa-shift-left', 'qa-validate', 'qa-full', 'grill-me'];
  const missing = expected.filter((s) => !existsSync(path.join(skills, s, 'SKILL.md')));
  if (!missing.length) ok('Workflow skills', `${expected.length} discovered in .claude/skills/`);
  else fail('Workflow skills', `missing: ${missing.join(', ')}`,
    'The /qa-* entrypoints are only discovered when the REPO ROOT is the folder open in Claude Code');
}

{
  const nm = path.join(repoRoot, 'node_modules');
  if (existsSync(nm)) ok('Root node modules', 'installed');
  else need('start', 'Root node modules', 'not installed',
    'Run `npm run setup` (or `npm install`) in the repo root',
    { type: 'command', run: 'npm install' });
}

// ── 4. Java framework registration (cross-platform resolution) ───────────────
{
  const mod = path.join(repoRoot, 'automation', 'config', 'framework.js');
  try {
    const { createRequire } = await import('node:module');
    const framework = createRequire(import.meta.url)(mod);
    const found = framework.resolve();
    if (found) {
      ok('Java QA framework', found);
      // The framework's environment files are gitignored there too: a fresh clone has none, and
      // OTP lookup, card-service config and BrowserStack runs all read them.
      // cardServiceConfigs_testing.properties is the Card squad's file: only teams that load the `card`
      // domain need it. With no team selected (yet) every file is checked, as before.
      let needsCard = true;
      try {
        const teamMod = requireCjs(path.join(repoRoot, 'automation', 'config', 'team.js'));
        const prof = teamMod.tryLoadTeam();
        if (prof && Array.isArray(prof.domains) && !prof.domains.includes('TODO')) needsCard = prof.domains.includes('card');
      } catch { /* the QA team section below reports profile problems */ }
      const needed = ['config_testing.properties', ...(needsCard ? ['cardServiceConfigs_testing.properties'] : []), 'browserStackConfigs.properties'];
      const missing = needed.filter((f) => !framework.environmentsFile(f));
      if (!missing.length) ok('Framework config files', `${needed.length} found in resources/environments`);
      else need('automation', 'Framework config files', `missing: ${missing.join(', ')}`,
        `These are gitignored in the framework repo. Get them from the QA team and copy them into ${framework.environmentsDir()}`,
        { type: 'framework-files', files: missing, dir: framework.environmentsDir() });
    } else need('automation', 'Java QA framework', 'not located on this machine',
      'Only needed to GENERATE/RUN automation. Clone it, then set QA_FRAMEWORK_PATH to the folder ' +
      'containing pom.xml. Tried:\n      ' + framework.candidates().join('\n      '),
      { type: 'path', env: 'QA_FRAMEWORK_PATH', what: 'the folder containing the Java framework pom.xml',
        clone: 'https://github.com/Breadfast/QA_Automation_Framework' });
  } catch (e) {
    fail('Java QA framework', `could not load framework.js (${e.message})`,
      'Ensure automation/config/framework.js exists and the clone is complete');
  }
}

// ── 5. Credentials (presence only — never printed, never validated remotely) ──
// Each value is resolved exactly like automation/config/credentials.js does it — env var first, then
// credentials.local.js — so "set" here means "the scripts will find it". A value still holding the
// template's placeholder text counts as NOT set: a copied-but-unfilled template is the most common
// first-run state, and it used to pass this check because only the file's existence was tested.
const CREDENTIALS_REL = 'automation/config/credentials.local.js';
const CREDENTIALS = [
  // Jira is retired (27 Dec 2026, D4): no Jira credential is asked for. Argus is the tracker.
  { name: 'Argus API key', env: 'ARGUS_API_KEY', key: 'argusApiKey', when: 'bug-filing', secret: true,
    needFor: 'reading stories and filing bugs with evidence in Argus (REST)',
    where: 'argus.breadfast.app → Account settings → API keys (/account/api-keys); shown once' },
  { name: 'BrowserStack Test Management username', env: 'BS_TM_USERNAME', key: 'bsTmUsername', when: 'import', secret: false,
    alt: { env: 'BROWSERSTACK_USERNAME', key: 'browserstackUsername' },
    needFor: 'importing/syncing test cases and runs (STEP 7, every story)', where: 'your BrowserStack login email' },
  { name: 'BrowserStack Test Management API token', env: 'BS_TM_API_TOKEN', key: 'bsTmApiToken', when: 'import', secret: true,
    needFor: 'importing/syncing test cases and runs (STEP 7, every story)',
    where: 'BrowserStack → Profile → API tokens → the Test Management token (NOT the App Automate key)' },
  // App Automate also counts when it is in the Java framework's browserStackConfigs.properties — that is
  // where automation/mobile/session.js and the framework itself read it (env first, then that file).
  { name: 'BrowserStack App Automate username', env: 'BROWSERSTACK_USERNAME', key: 'browserstackUsername', when: 'mobile', secret: false,
    framework: 'userName',
    needFor: 'mobile sessions and automated runs', where: 'BrowserStack → Account → Settings → Authentication & Security' },
  { name: 'BrowserStack App Automate access key', env: 'BROWSERSTACK_ACCESS_KEY', key: 'browserstackAccessKey', when: 'mobile', secret: true,
    framework: 'accessKey',
    needFor: 'mobile sessions and automated runs', where: 'BrowserStack → Account → Settings → Authentication & Security' },
];
const FRAMEWORK_BS_FILE = 'browserStackConfigs.properties';
/** A key from the framework's browserStackConfigs.properties, read the way automation/mobile/session.js reads it. */
function frameworkBrowserStackValue(key) {
  try {
    const file = requireCjs(path.join(repoRoot, 'automation', 'config', 'framework.js')).environmentsFile(FRAMEWORK_BS_FILE);
    if (!file) return undefined;
    const m = readFileSync(file, 'utf8').match(new RegExp(`^${key}=(.*)$`, 'm'));
    return m ? m[1].trim() : undefined;
  } catch {
    return undefined;
  }
}
const PLACEHOLDER = /your-|\.\.\.|^you@|^todo$|^<.*>$/i;
{
  const localFile = path.join(repoRoot, 'automation', 'config', 'credentials.local.js');
  let local = {};
  let localBroken = null;
  if (existsSync(localFile)) {
    try { local = requireCjs(localFile); } catch (e) { localBroken = e.message.split('\n')[0]; }
  }
  const resolve = (env, key) => {
    const fromEnv = process.env[env] && process.env[env].trim();
    return fromEnv || local[key];
  };
  const isSet = (v) => v != null && String(v).trim() !== '' && !PLACEHOLDER.test(String(v).trim());
  const copyCmd = isWindows
    ? 'copy automation\\config\\credentials.local.example.js automation\\config\\credentials.local.js'
    : 'cp automation/config/credentials.local.example.js automation/config/credentials.local.js';

  if (localBroken) {
    need('start', 'Credentials file', `${CREDENTIALS_REL} does not load: ${localBroken}`,
      'Fix the syntax error in the file (it is plain JavaScript: module.exports = { … })',
      { type: 'file', path: CREDENTIALS_REL });
  } else if (existsSync(localFile)) {
    ok('Credentials file', `${CREDENTIALS_REL} present (gitignored)`);
  } else {
    need('start', 'Credentials file', `no ${CREDENTIALS_REL} — values can still come from env vars`,
      `Create it from the template:  ${copyCmd}`, { type: 'command', run: copyCmd });
  }

  for (const c of CREDENTIALS) {
    const v = resolve(c.env, c.key) || (c.alt && resolve(c.alt.env, c.alt.key));
    if (isSet(v)) { ok(c.name, 'set'); continue; }
    if (c.framework && isSet(frameworkBrowserStackValue(c.framework))) {
      ok(c.name, `set (Java framework ${FRAMEWORK_BS_FILE})`);
      continue;
    }
    const placeholder = v != null && String(v).trim() !== '';
    const detail = `${placeholder ? 'still the template placeholder' : 'not set'} — needed for ${c.needFor}`;
    const elsewhere = c.framework ? `, or ${c.framework} in the Java framework's resources/environments/${FRAMEWORK_BS_FILE}` : '';
    const hint = `Set ${c.key} in ${CREDENTIALS_REL} (or env ${c.env}${elsewhere}). Get it from: ${c.where}`;
    need(c.when, c.name, detail, hint, { type: 'credential', key: c.key, env: c.env, file: CREDENTIALS_REL, secret: c.secret, where: c.where });
  }

  if (existsSync(localFile)) {
    // Guard against the exact mistake this repo shipped once: a real token committed.
    const tracked = run('git', ['ls-files', '--error-unmatch', 'automation/config/credentials.local.js']);
    if (tracked) {
      need('start', 'Credentials safety', 'credentials.local.js is TRACKED BY GIT',
        'Untrack it now: `git rm --cached automation/config/credentials.local.js`, and rotate any token that was pushed',
        { type: 'command', run: 'git rm --cached automation/config/credentials.local.js', urgent: true });
    } else {
      ok('Credentials safety', 'credentials.local.js is untracked, as it must be');
    }
  }
}

// ── 5b. QA team profile (teams/<team>.json — no team's values are ever a default) ─
/** Set when the selected team's profile is complete and valid: { id, domains, surfaces }. */
let teamScope = null;
{
  const require = createRequire(import.meta.url);
  try {
    const team = require(path.join(repoRoot, 'automation', 'config', 'team.js'));
    const id = team.selectedTeamId();
    const known = team.availableTeams();
    if (!id) {
      need('start', 'QA team', 'no team selected',
        `Pick yours: add  team: '<id>'  to automation/config/credentials.local.js (or set QA_TEAM).\n` +
        `      Teams with a profile: ${known.join(', ') || '(none)'} — new team: see teams/README.md`,
        { type: 'team', key: 'team', env: 'QA_TEAM', file: CREDENTIALS_REL, available: known,
          newTeam: 'node qa-workflow/bin/qa-cli.js team-init <id> --name "<Squad>" --surfaces <web,mobile,backend> (org values pre-filled; then fill any TODO)' });
    } else {
      const profile = team.loadTeam({ id });
      // The tracker block (Argus, D4) is needed only when something is written to Argus: a bug, a comment,
      // an HLS checklist. Its gaps are asked for then, never before the import, and never block.
      const isTracker = (p) => p === 'tracker' || p.startsWith('tracker.');
      const todo = team.unfilledPaths(profile).filter((p) => !isTracker(p));
      const trackerTodo = team.unfilledPaths(profile).filter(isTracker);
      let trackerProblem = null;
      try { team.trackerProfile(profile); } catch (e) { trackerProblem = e; }
      if (trackerProblem || trackerTodo.length) {
        const fields = [...new Set([...(trackerProblem ? ['tracker.projects'] : []), ...trackerTodo])];
        const missing = !profile.tracker || profile.tracker.projects == null;
        const what = missing ? 'tracker.projects is missing' : `${fields.length} tracker value(s) still TODO or invalid: ${fields.join(', ')}`;
        need('bug-filing', 'Argus tracker values', `${id} — ${what}`,
          `Fill the tracker block in teams/${id}.json (your squad's Argus project key(s), e.g. BS; copy the block from teams/_template.json`
          + ' if it has none) and commit the file. Bug filing and other Argus writes stop and name the field until then.',
          { type: 'team-values', team: id, file: `teams/${id}.json`, fields, explained: 'teams/_template.json' });
      }
      if (todo.length) {
        need('import', 'QA team', `${id} — ${todo.length} value(s) still TODO: ${todo.join(', ')}`,
          `Fill them in teams/${id}.json (ask your squad lead) and commit the file. Scripts that need a TODO value stop and name it.`,
          { type: 'team-values', team: id, file: `teams/${id}.json`, fields: todo, explained: 'teams/_template.json' });
      } else {
        // domains + surfaces decide which product knowledge the team's sessions load — an invalid
        // value would silently load the wrong knowledge, so it blocks.
        let scopeError = null;
        try { teamScope = { id, domains: team.teamDomains(profile), surfaces: team.teamSurfaces(profile), contextDir: team.teamContextDir(profile) }; } catch (e) { scopeError = e.message; }
        if (scopeError) {
          need('start', 'QA team', scopeError.split('\n')[0],
            `Fix teams/${id}.json (domains: ids from qa-workflow/registry/knowledge.json, or []; surfaces: web, mobile, backend) and commit it.`,
            { type: 'team-values', team: id, file: `teams/${id}.json`, fields: ['domains', 'surfaces'], explained: 'teams/_template.json' });
        } else {
          const argus = trackerProblem ? 'Argus projects not set' : `Argus ${team.trackerProfile(profile).projects.join(', ')}`;
          ok('QA team', `${id} (${profile.name}) — tracker ${argus} (legacy Jira prefix ${profile.jira?.projectKey}), BrowserStack ${profile.browserstack?.project}`
            + ` · domains ${teamScope.domains.join(', ') || '(none)'} · surfaces ${teamScope.surfaces.join(', ')}`);
        }
      }
    }
  } catch (e) {
    need('start', 'QA team', e.message.split('\n')[0], 'See teams/README.md',
      { type: 'team', key: 'team', env: 'QA_TEAM', file: CREDENTIALS_REL });
  }
}

// ── 5c. Team context (teams/<team>/context.md — what onboarding learned about the team's product) ─
// Without it a session analyses the team's first story with no product context at all, so it blocks:
// the fix is to run team onboarding (qa-workflow/skills/team-onboarding), once per team.
if (teamScope) {
  const abs = path.join(teamScope.contextDir, 'context.md'); // honours QA_TEAMS_DIR, like the loader
  const rel = path.relative(repoRoot, abs);
  const onboarding = 'qa-workflow/skills/team-onboarding/SKILL.md';
  if (!existsSync(abs)) {
    need('start', 'Team context', `${rel} missing — this team has not been onboarded`,
      `Run team onboarding (${onboarding}): it asks about the product, repos, stack and docs, and writes ${rel}. Commit it for your teammates.`,
      { type: 'team-context', team: teamScope.id, file: rel, run: onboarding });
  } else {
    let lint = null; let status = null;
    try {
      lint = requireCjs(path.join(repoRoot, 'qa-workflow', 'lib', 'knowledge', 'lint.js'));
      status = requireCjs(path.join(repoRoot, 'qa-workflow', 'lib', 'knowledge', 'status.js'));
    } catch { /* partial checkout: presence is all we can check */ }
    if (!lint) ok('Team context', `${rel} present`);
    else {
      let registry = { domains: {} };
      try { registry = JSON.parse(readFileSync(path.join(repoRoot, 'qa-workflow', 'registry', 'knowledge.json'), 'utf8')); } catch { /* reported elsewhere */ }
      const res = lint.lintTeamContext(path.dirname(abs), { ownDomains: teamScope.domains, registry });
      if (res.errors.length) {
        need('start', 'Team context', `${rel} fails knowledge-lint (${res.errors.length} error(s), first: ${res.errors[0].code})`,
          `Run: node qa-workflow/bin/qa-cli.js knowledge-lint teams/${teamScope.id} — fix each fact's tag/source, then commit.`,
          { type: 'team-context-invalid', team: teamScope.id, file: rel });
      } else {
        const st = status.knowledgeStatus(path.dirname(abs), {});
        const s = res.stats;
        const detail = `${rel} — verified ${s.verifiedAt} · ${s.confirmed} confirmed · ${s.unknown} unknown`;
        if (st.stale) {
          need('start', 'Team context', `${detail} — STALE: ${st.reasons.join('; ')}`,
            `Refresh it with team onboarding (${onboarding}); \`qa-cli.js knowledge-status\` shows what changed.`,
            { type: 'team-context-stale', team: teamScope.id, file: rel, run: onboarding });
        } else ok('Team context', detail);
      }
    }
  }
}

// ── 6. Runtime workspace (must live OUTSIDE the repo) ────────────────────────
{
  const ws = process.env.QA_WORKSPACE_DIR?.trim() || path.join(os.homedir(), 'BreadfastQA', 'Workspace');
  const inside = path.resolve(ws).toLowerCase().startsWith(path.resolve(repoRoot).toLowerCase() + path.sep);
  if (inside) {
    need('start', 'Runtime workspace', `${ws} is INSIDE the repo`,
      'Point QA_WORKSPACE_DIR outside the clone so runtime data is never committed',
      { type: 'path', env: 'QA_WORKSPACE_DIR', what: 'a folder outside the repo for runtime data' });
  } else if (existsSync(ws)) {
    ok('Runtime workspace', ws);
  } else {
    warn('Runtime workspace', `${ws} (will be created on first run)`,
      'Override with QA_WORKSPACE_DIR if you want it elsewhere');
  }
}

// ── 6b. First-run setup (the /qa-setup workflow runs once per machine) ───────
// Operator idea 2026-11-24: setup is a workflow that runs ONCE, at the first install. Until its marker
// exists, the session brief tells Claude to run /qa-setup before anything else.
let firstRun = false;
{
  const ws = process.env.QA_WORKSPACE_DIR?.trim() || path.join(os.homedir(), 'BreadfastQA', 'Workspace');
  const marker = path.join(ws, 'qa-setup.json');
  let rec = null;
  try { rec = JSON.parse(readFileSync(marker, 'utf8')); } catch { /* not run yet, or unreadable */ }
  if (rec) ok('First-run setup', `done ${String(rec.completedAt || '').slice(0, 10)}`
    + (Array.isArray(rec.deferred) && rec.deferred.length ? ` · skipped then: ${rec.deferred.join(', ')}` : ''));
  else {
    firstRun = true;
    need('start', 'First-run setup', 'not run on this machine yet',
      'Open this folder in Claude Code and type /qa-setup (it runs once, asks for everything, and you can skip any of it)',
      { type: 'setup', run: '/qa-setup', marker });
  }
}

// ── 7. Playwright browsers (needed for web execution + Figma browser export) ─
{
  const pw = path.join(repoRoot, 'node_modules', '@playwright', 'test');
  if (!existsSync(pw)) {
    need('start', 'Playwright', 'package not installed', 'Run `npm run setup` (or `npm install`)', { type: 'command', run: 'npm install' });
  } else {
    const cacheDir = process.env.PLAYWRIGHT_BROWSERS_PATH || (
      isWindows ? path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
        : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
          : path.join(os.homedir(), '.cache', 'ms-playwright'));
    if (existsSync(cacheDir)) ok('Playwright browsers', cacheDir);
    else need('start', 'Playwright browsers', 'no browser cache found',
      'Run `npm run playwright:install` (downloads Chromium)', { type: 'command', run: 'npm run playwright:install' });
  }
}

// ── 8. Line-ending hygiene (the classic mixed-OS repo trap) ──────────────────
{
  const attrs = path.join(repoRoot, '.gitattributes');
  if (existsSync(attrs) && /text=auto/.test(readFileSync(attrs, 'utf8'))) {
    ok('Line endings', '.gitattributes normalizes to LF (CRLF forced for .cmd/.bat)');
  } else {
    warn('Line endings', '.gitattributes missing or not normalizing',
      'Without it, Windows checkouts commit CRLF and break shell scripts on macOS');
  }
  const autocrlf = run('git', ['config', '--get', 'core.autocrlf']);
  if (isWindows && autocrlf === 'input') {
    warn('git core.autocrlf', 'set to "input" on Windows',
      'Prefer `git config --global core.autocrlf true` on Windows, or leave it unset and let .gitattributes decide');
  }
}

// ── Report ───────────────────────────────────────────────────────────────────
const problems = (level) => results.filter((r) => r.level === level)
  .map(({ name, detail, hint, fix }) => ({ name, detail, hint, fix }));
const ORDER = Object.keys(WHEN);
const byWhen = (list) => [...list].sort((a, b) => ORDER.indexOf(a.fix.when) - ORDER.indexOf(b.fix.when));

if (MODE_JSON) {
  const blocking = problems('fail');
  const ask = byWhen(problems('ask'));
  process.stdout.write(JSON.stringify({
    // `ready` = a run can START. Items in `ask` never stop one: each is asked for up front and again
    // right before the step named by its fix.when.
    ready: blocking.length === 0,
    complete: blocking.length === 0 && ask.length === 0,
    firstRun,
    blocking,
    ask,
    warnings: problems('warn'),
    ok: results.filter((r) => r.level === 'ok').map((r) => r.name),
  }, null, 2) + '\n');
  process.exit(blocking.length ? 1 : 0);
}

if (MODE_SESSION) {
  // Printed into Claude's context by the SessionStart hook. Written as an instruction to Claude, kept
  // short, and it never prints a credential value. Exit 0 always: the session must open regardless.
  const blocking = problems('fail');
  const ask = byWhen(problems('ask'));
  const line = (r) => `- ${r.name}: ${r.detail}${r.fix && r.fix.key ? ` → \`${r.fix.key}\` in ${r.fix.file || CREDENTIALS_REL}` : ''}`
    + (r.fix && r.fix.when ? ` (needed ${WHEN[r.fix.when]})` : '');
  // Which team this session serves, and where its product knowledge comes from — said up front so no
  // session starts by reading another team's domain.
  const scopeLine = teamScope
    ? `QA team: ${teamScope.id} — product knowledge for this session = \`node qa-workflow/bin/qa-cli.js knowledge --team ${teamScope.id}\``
      + ` (domains: ${teamScope.domains.join(', ') || 'none'}; surfaces: ${teamScope.surfaces.join(', ')}). `
      + 'Read product rules only from that plan; never from another team\'s domain or teams/<other>/ folder.'
    : null;
  if (scopeLine) console.log(scopeLine);
  if (firstRun && !blocking.length) {
    console.log('FIRST RUN on this machine: before anything else — even if the user asks for a story — run the one-time '
      + 'setup workflow (.claude/skills/qa-setup/SKILL.md, i.e. /qa-setup). Say so in one line, then start it.');
  }
  if (!blocking.length && !ask.length) {
    console.log('QA environment check (scripts/doctor.mjs): ready — nothing missing.');
  } else {
    console.log(`QA environment check (scripts/doctor.mjs): ${ask.length} item(s) to add, ${blocking.length} that stop scripts from running.`);
    if (blocking.length) console.log('Cannot run until fixed (tell the user how):\n' + blocking.map(line).join('\n'));
    if (ask.length) console.log('To add — NEVER a reason to stop a run:\n' + ask.map(line).join('\n'));
    console.log('At the start of the next /qa-* run (or now, if the user asks to set up), follow the Readiness step in '
      + 'qa-workflow/skills/detect-prerequisites/SKILL.md: ask for these in ONE batch, accept "skip", record what was '
      + 'skipped, carry on, and ask again right before the step that needs a skipped item.');
  }
  process.exit(0);
}

const ICON = { ok: '  OK  ', ask: ' ADD  ', warn: ' NOTE ', fail: ' FAIL ' };
const width = results.reduce((m, r) => Math.max(m, r.name.length), 0);

console.log('\nBreadfast QA — environment doctor');
console.log(`${process.platform} ${os.release()} · ${os.arch()} · repo ${repoRoot}\n`);

for (const r of results) {
  console.log(`[${ICON[r.level]}] ${r.name.padEnd(width)}  ${r.detail}`);
  if (r.level === 'ask') console.log(`${' '.repeat(width + 11)}→ needed ${WHEN[r.fix.when]}. Claude asks for it then; to add it now: ${r.hint}`);
  else if (r.hint) console.log(`${' '.repeat(width + 11)}→ ${r.hint}`);
}

const fails = results.filter((r) => r.level === 'fail');
const asks = results.filter((r) => r.level === 'ask');
const notes = results.filter((r) => r.level === 'warn');
console.log(`\n${results.length - fails.length - asks.length - notes.length} ok · ${asks.length} to add · ${notes.length} note(s) · ${fails.length} must fix\n`);

if (fails.length) {
  console.log('The items marked FAIL stop the scripts from running at all. Fix them, then run `npm run doctor` again.');
  console.log('Setup guide: SETUP.md · Troubleshooting: SETUP.md#troubleshooting\n');
  process.exit(1);
}
console.log(asks.length
  ? 'Ready to start. Open this folder in Claude Code and type /qa-setup, or start a story: Claude asks for each\n'
    + 'item marked ADD (you can skip any of them; only the step that needs it waits).\n'
  : 'Environment is fully ready.\n');
