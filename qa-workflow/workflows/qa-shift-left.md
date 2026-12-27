---
name: qa-shift-left
type: workflow
version: 2.0
description: Pre-Development QA (shift-left) — validate the story before implementation and establish the complete QA coverage baseline.
purpose: Produce the reusable baseline (requirements, figma-analysis, clarifications, impact, optional exploratory analysis, hls, testcases, testcase-review, browserstack-import) and publish the HLS checklist to Argus.
inputs: { ticket: required, figmaUrl: optional-override, appUrl: optional }
---

# Workflow 1 — Pre-Development (Shift-Left)

**Executor:** Claude Code (agent-followed). **Methodology (source of truth):**
[`../../docs/ai/QA_PROCESS.md`](../../docs/ai/QA_PROCESS.md) Phases 0–3 · `CLAUDE.md` §2 STEP 1–7.
**Reuse contract:** [`../../docs/ai/architecture/qa-artifact-contract.md`](../../docs/ai/architecture/qa-artifact-contract.md).
**Discipline:** **clarify-first** — this workflow has **two planned stops**: the Clarification gate
(Step 3) and the Test-Case Approval gate (Step 8). Neither may be self-granted.

> **Scope change 2026-08-09 — coverage is defined here, not after development.** Test-case generation,
> its review gate and the BrowserStack import moved from Workflow 2 into this workflow. Everything a
> complete suite needs — the AC map, the design, the impact analysis, the clarifications, and the
> optional exploratory analysis — exists **before** implementation; deferring case design until after
> it only means the cases are written under delivery pressure, against the build rather than the
> requirement. Workflow 2 now **reconciles and maintains** this baseline instead of regenerating it.
> ADR-001 §3.1 amendment · contract §1–2.

> **Execution model:** run each read-heavy phase skill as a **subagent** that writes its artifact file
> and returns a **compact summary** (artifact path + key facts), NOT the full content. The orchestrator
> shuttles paths + summaries + `qa-state.json`, keeping its own context lean. Skill bodies (the *how*)
> live in `../skills/<name>/SKILL.md`; each references `docs/ai/**`.

## Inputs
- `ticket` (required) — Argus story key (e.g. `BS-<n>`). A Jira-era key (`B10-<n>`) is resolved with
  `npm run tracker -- history <KEY>` (local-first, never contacts Jira) to its Argus item; work on that item.
- `figmaUrl` (optional) — override; otherwise take **this story's** Figma link from the story (its Argus
  description/attachments/comments, as captured in the story snapshot).
- Story folder: `D:\breadfast-qa\<ticket>\` (create if missing) — `BS-<n>\` for a new story (D1). A Jira-era
  story keeps its `B10-<n>\` folder; point it at its Argus item with
  `node qa-workflow/bin/qa-cli.js tracker-link "<storyDir>" --argus <KEY> --imported-from <B10-KEY>`.

## Steps

### −1 · Prerequisite Gate (`detect-prerequisites`) ⟵ **runs FIRST**
Run [`../skills/detect-prerequisites/SKILL.md`](../skills/detect-prerequisites/SKILL.md) inline before
anything else. Enumerate every input the run needs (access, destinations, targets, test data, backend
state, design links, locale scope), verify each access item with **one real authenticated call**, and
**ask the operator in a single batch** for whatever is missing. Write `prerequisites.md` into the story
folder.

**Never report a step as blocked without asking first.** A `401`/`404` from a destination is as likely
to be our own wrong URL/API-version/path as a permissions problem — diagnose before escalating.
*(Added 2026-07-26; see the skill and lesson `card/L-01` for the failures that motivated it.)*

### 0 · Initialize
```
node qa-workflow/bin/qa-cli.js init "<storyDir>" <ticket> [--surfaces web,mobile,backend]
node qa-workflow/bin/qa-cli.js knowledge "<storyDir>"
```
Creates the story folder (with standard subfolders per `CLAUDE.md` STEP 0) + a `qa-state.json` skeleton that
records the **team**. Pass `--surfaces` once Phase 0 has settled the story's surfaces (re-running `init` keeps
everything else). `knowledge` prints the **knowledge plan**: the only product knowledge this story may read.
Every subagent brief carries that file list. Another team's domain is never read without a recorded
`qa-cli.js cross-domain` approval.

### 1 · Story Analysis  → `requirements`
- Run the **`story-analysis`** skill (subagent). It reads the story through the tracker snapshot (Argus since
  27 Dec 2026: description, **AC sources, comments**, PRD spec — a Google Doc spec read with the Google Drive
  connector), writes `requirements-analysis/requirements.md`.
- Fingerprint + record (`fingerprint-jira` is LEGACY — archived Jira JSON only):
  ```
  npm run tracker -- snapshot <KEY> --out "<storyDir>/requirements-analysis/story-snapshot.json"
  node qa-workflow/bin/qa-cli.js fingerprint "<storyDir>" --snapshot "<storyDir>/requirements-analysis/story-snapshot.json"
  node qa-workflow/bin/qa-cli.js record "<storyDir>" requirements \
       --path requirements-analysis/requirements.md --generator story-analysis@1.0 \
       --derive-sources tracker    # --domains defaults to the story team's
  ```

### 2 · Figma Analysis  → `figma-analysis`
- Run the **`figma-analysis`** skill (subagent). It takes the per-story Figma file key from the story's Figma link (story snapshot), captures frames at **2×** (EN **and** AR), writes `figma-analysis/analysis.md` (+ `frames/`, `extract/`).
- **Capture channel (updated 2026-07-26):** the **authenticated Playwright browser session** (`Ctrl+Shift+C` Copy-as-PNG) is **PRIMARY**; **REST** (`qa-cli.js figma-export`) is a **fallback** used only when the Starter-plan quota is available; the **Figma MCP** is last resort. The skill runs the **session gate first** (`figma-connect.js --status`) and, if the session is stale, **opens the reconnect browser and asks the user to sign in** — capture is never reported as "blocked". Channel order + the frame-set **completeness** rules (enumerate the whole sibling cluster; capture the **outer** frame) are in the skill; do not restate them here.
- Fingerprint + record:
  ```
  node qa-workflow/bin/qa-cli.js fingerprint-figma "<storyDir>" --file <fileKey> --nodes <ids> --version <v> [--frames <sha256>]
  node qa-workflow/bin/qa-cli.js record "<storyDir>" figma-analysis \
       --path figma-analysis/analysis.md --generator figma-analysis@1.0 --derive-sources figma
  ```

### 3 · Clarification  ⟵ **gate (may STOP)**  → `clarifications`
- Run the existing **`grill-me`** skill (inline, interactive). Resolve every ambiguity; **do not proceed until scope is locked.**
- **Any answer that REDUCES planned validation is a coverage-changing decision** — removes/narrows an AC,
  drops a state or a route, turns visual into behavioural, automated into manual, merges clauses, or
  declares something untestable. Record each one so it is reviewable rather than inherited; it stays
  `proposed` and **blocks test-case approval at Step 8** until the operator ratifies it. Rule:
  [`QA_PROCESS.md`](../../docs/ai/QA_PROCESS.md) *Coverage-changing decisions*.
  ```
  node qa-workflow/bin/qa-cli.js coverage-change add "<storyDir>" <id> --source clarification        --source-ref "clarification/clarifications.md#<anchor>" --affects AC-<n> --kind <kind>[,<kind>]        --reason "<why>" --evidence "<what it rests on>" --scope-checked "<states/routes covered>"
  ```
- Write `clarification/clarifications.md`, then record:
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" clarifications \
       --path clarification/clarifications.md --generator clarification@1.0 --derive-sources tracker
  ```

### 4 · Impact Analysis  → `impact`
- Run the **`impact-analysis`** skill (subagent). Produces Impacted / Regression / Smoke / Automation areas → `impact-analysis/impact.md`.
- Record (derives from upstream artifacts):
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" impact \
       --path impact-analysis/impact.md --generator impact-analysis@1.0 \
       --derive-artifacts requirements,figma-analysis
  ```

### 5 · Exploratory Analysis  ⟵ **conditional**  → `exploratory-notes`
- Run the **`exploratory-testing`** skill (inline, **Mode A**) **when it will change the test cases** —
  ambiguous requirements or Figma states, undocumented existing flows, dependency/reachability questions,
  suspected edge cases, colliding upcoming scope, or an impacted area nobody has looked at. Full trigger
  list + skip rule: [`../skills/exploratory-testing/SKILL.md`](../skills/exploratory-testing/SKILL.md).
- It explores the **current** build for observability, produces no verdicts, and files no defects.
- **If skipped, record the decision** — a machine-readable one, so "decided against" never looks like
  "never considered":
  ```
  node qa-workflow/bin/qa-cli.js skip "<storyDir>" exploratory-notes --by "<operator>" --reason "<why>"
  ```
  `exploratory-notes` is a *conditional* artifact: reconcile includes it only once a record exists, so
  skipping never leaves a permanently-stale key.
- Record (only if it ran):
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" exploratory-notes \
       --path evidence/exploratory-notes.md --generator exploratory-testing@2.1 \
       --derive-artifacts requirements,figma-analysis,impact
  ```

### 6 · HLS  → `hls`  (+ publish to Argus)
- Run the **`test-design`** skill (subagent, **Phase A**). Generate ≤ 20 HLS, write `hls/hls.md`, and **publish them to Argus as a separate checklist** on the story (Argus since 27 Dec 2026; never modify the original AC):
  ```
  npm run post-hls -- --story <KEY> --file "<storyDir>/hls/hls.md" --dry
  npm run post-hls -- --story <KEY> --file "<storyDir>/hls/hls.md"          # --replace to replace an existing HLS checklist
  ```
  It posts a native checklist titled `HLS || <Story Name>`, one item per scenario, and reads it back.
- **The HLS post is HLS-ONLY** (operator instruction 2026-08-10): no open questions, no clarification
  list, no analysis or risk commentary, no planning asides. Questions belong in
  `clarification/clarifications.md` and gaps in `testcases/coverage-notes.md`. **Only when the operator
  says an item needs the Product Owner** does it go to Argus, as a **separate** comment holding just those
  questions (`npm run tracker -- comment <KEY> --file <body.md> --dry`, then live). Anything the operator answered at the clarification gate stays internal.
- Record:
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" hls \
       --path hls/hls.md --generator test-design@2.1 \
       --derive-artifacts requirements,figma-analysis,impact    # --domains defaults to the story team's
  ```

### 7 · Test Case Generation  → `testcases`
- Run the **`test-design`** skill (subagent, **Phase B**). Expand every HLS into granular cases in the
  canonical standard (every step its own Expected Result), covering **ACs · functional requirements ·
  edge cases · validation rules · error states · empty states · in-scope localization · permissions and
  state transitions · the regression coverage from `impact` · the exploratory findings**.
- **Tag every case** `ac:AC-<n>` (≥ 1, mandatory) + `screen:<screenId>` in the Tags column
  ([browserstack-process](../../docs/ai/browserstack-process.md) §10.2a), and set its
  **automatable / not-automatable** Automation Status.
- Write `testcases/testcases.csv` + `testcases/coverage-notes.md` (AC → case map).
- Record:
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" testcases \
       --path testcases/testcases.csv --generator test-design@2.1 \
       --derive-artifacts hls,requirements,impact    # --domains defaults to the story team's
  ```
- **Do not import yet.** Go to Step 8.

### 8 · Test Case Review + Approval  ⟵ **gate (WILL STOP)**  → `testcase-review`
- Run the **`testcase-review`** skill (subagent). It first runs the **mechanical** checks —
  ```
  node qa-workflow/bin/qa-cli.js testcase-lint "<storyDir>" \
       --acs-from "<storyDir>/requirements-analysis/requirements.md" --require-screens
  ```
  which **exits 1** on duplicate titles/step-sequences, a step with no Expected Result, a format or
  vocabulary violation, a case citing no AC, or **an AC (or clause id) with no case**, and **warns**
  `ac-possible-multi-clause` on an AC whose wording carries a second requirement — then the **ten**-check
  review (unrelated cases · clause-level AC coverage · correct expected results · granularity ·
  categorization · automatable classification · justified regression coverage · **upstream coverage
  changes challenged**). It **revises and re-runs until all ten pass**, and writes `testcases/review.md`.
- **Coverage changes are ratified at this same stop.** `approve … testcases` **exits non-zero** while any
  is `proposed`, so present them with the counts and the AC table:
  ```
  node qa-workflow/bin/qa-cli.js coverage-change list "<storyDir>"
  node qa-workflow/bin/qa-cli.js coverage-change approve "<storyDir>" <id> --by "<operator>"
  #   ...or, if the operator wants the coverage back:
  node qa-workflow/bin/qa-cli.js coverage-change reject  "<storyDir>" <id> --by "<operator>" --reason "<why>"
  ```
  A **reject** means the coverage stays: re-open `test-design`, add the cases, re-run the gate.
- **Build the operator's review page** — standard for every story since 2026-08-10:
  ```
  node automation/gen_testcase_review_page.js --story "<storyDir>"
  ```
  One case at a time, with a per-case **Accept / Needs update / Invalid-delete** verdict **and a comment**.
  Its "Copy review" block is the revision list: apply it to `testcases.csv`, re-run lint + the ten checks
  from the top, record the changes in `review.md`, and present again. (Skill §*Operator review page*.)
- Record the review, then **present the counts, the AC-coverage table and every revision to the operator
  and STOP.** Approval is theirs:
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" testcase-review \
       --path testcases/review.md --generator testcase-review@1.1 --derive-artifacts testcases
  node qa-workflow/bin/qa-cli.js approve "<storyDir>" testcases --by "<operator>" [--note "<note>"]
  ```
- `approve` snapshots the approved CSV (`testcases/testcases.approved.csv`) + its checksum, so nothing
  downstream can overwrite the approved baseline unnoticed.
- **Reviewing is yours; approving is not.** Recording the review does not open the gate — Step 9 dies
  without `approvals.testcases`. The only alternative is a recorded deferral with the operator's name:
  `qa-cli.js defer "<storyDir>" testcase-review --by "<operator>" --reason "<why>"`.

### 9 · BrowserStack Import  → `browserstack-import`
- Run the **`browserstack-mgmt`** skill (inline, **Mode A**) — approved cases only. Upload, **verify the
  import** (folder count, no nested folder, granular steps render), and write the `TC-xxxx` map back into
  `testcases/testcases.csv` so `@TmsLink` binding exists before automation.
- Record:
  ```
  node qa-workflow/bin/qa-cli.js record "<storyDir>" browserstack-import \
       --path browserstack/import-report.md --generator browserstack-mgmt@2.0 \
       --derive-artifacts testcase-review
  ```

## Completion
```
node qa-workflow/bin/qa-cli.js status         "<storyDir>" --profile shift-left   # where things stand
node qa-workflow/bin/qa-cli.js complete-check "<storyDir>" --profile shift-left   # the gate
```
**Exits 1** while any of the eight baseline artifacts is missing or not `complete` without a recorded
operator deferral. `show` is **not** a gate — it always exits 0. Report the baseline summary; these
artifacts are the **reusable input** to Workflow 2, which reconciles rather than regenerates them.

## Outputs (the reusable baseline)
`requirements` · `figma-analysis` · `clarifications` · `impact` · *(`exploratory-notes`)* · `hls` ·
`testcases` · `testcase-review` · `browserstack-import` — under `<storyDir>/`, each recorded in `qa-state.json`.
