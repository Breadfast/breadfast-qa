---
name: qa-full
description: >-
  Full QA lifecycle (Workflow 3) — the original end-to-end QA process in one run: Pre-Development
  baseline (requirements, figma-analysis, clarifications, impact, HLS → published to Argus, test cases,
  the test-case review/approval gate, BrowserStack import) followed by Post-Development validation
  (test-case reconciliation, manual execution of the approved suite, automation, execution across the story's platform × locale combos, visual testing, defects, QA summary).
  Use when a delivered story has NO shift-left baseline, or when the user wants the whole process
  start-to-finish in a single pass. If a baseline already exists prefer qa-validate; if implementation has
  not landed yet prefer qa-shift-left. Two planned stops — clarification and test-case approval — then
  auto-run. Takes an Argus story key (e.g. BS-<n>); a Jira-era B10 key is resolved with `npm run tracker -- history`.
---

# qa-full — entrypoint

> **Thin entrypoint** (the only Claude-Code-specific glue; discarded when QA migrates into the
> breadfast-workflow plugin). Workflow + skills live under `qa-workflow/`.

## What to do
0. **Readiness first — before reading the ticket.** If the doctor reports `firstRun: true`, run the one-time
   [`qa-setup`](../qa-setup/SKILL.md) workflow first, then come back here. Run `node scripts/doctor.mjs --json`, check the
   Argus key (`npm run tracker -- whoami`) and the Figma connection, and ask for everything missing (team, credentials, installs — for a mobile
   story also the App Automate keys; for automation the Java framework path) in ONE batch, exactly as in the
   *Readiness* section of [`detect-prerequisites`](../../../qa-workflow/skills/detect-prerequisites/SKILL.md).
   Re-run the doctor only to confirm what was added. **Nothing the tester hasn't done yet stops the run**:
   anything skipped is recorded in `prerequisites.md` with the step that needs it (`fix.when`), the run carries
   on, and it is asked for again right before that step. Only a doctor `blocking` item (old Node, no Git,
   wrong folder) stops it.
   **Team knowledge:** the brief names the selected team. Its product knowledge is ONLY what
   `node qa-workflow/bin/qa-cli.js knowledge` lists. Never read another team's domain (`qa-workflow/domains/<d>/`)
   or `teams/<other>/` folder. A story that needs one gets an operator-approved `qa-cli.js cross-domain` first.
1. Determine the **ticket** — an Argus story key (e.g. `BS-<n>`); a Jira-era key (`B10-<n>`) is resolved to its Argus
   item with `npm run tracker -- history <KEY>` — and optional `figmaUrl` / `appUrl` / `mobileAppIds`.
2. Execute **[`qa-workflow/workflows/qa-full.md`](../../../qa-workflow/workflows/qa-full.md)** exactly:
   - **Phase A** = `qa-shift-left.md` Steps 0–9 (init → story-analysis → figma-analysis → **grill-me
     gate** → impact → *conditional* exploratory analysis → HLS+publish → test cases → **review +
     approval gate** → BrowserStack import). **Two planned STOPs:** clarification (do not generate HLS
     before scope is locked) and test-case approval (do not import before the operator approves).
   - **Step 6 handoff** = run `qa-cli.js reconcile` as a *continuity assertion*; expect all-`reuse`
     across the eight baseline keys. Stale ⇒ mid-run drift, regenerate + re-check. Conflicts ⇒ STOP and ask.
   - **Phase B** = `qa-implementation-validation.md` execution phases 1–10 (skip its Step 0),
     end-to-end without stopping except for a genuine blocker or a re-approval of cases Phase B changed.
     Phases 2–4 (test-case reconciliation → re-review → sync) are **conditional**: in one continuous run
     the suite is usually already correct. Record nothing and say so.
   - **Phase B step 5 = manual execution of the approved suite, BEFORE automation** (CLAUDE.md STEP 7b):
     every approved case by hand, including the ones excluded from automation, with a per-case verdict +
     evidence in `execution-reports/manual-execution.md`, then recorded as its own BrowserStack run
     (`node automation/browserstack/create_manual_run.js --results <story>/execution-reports/manual-run.json`).
     It records no artifact of its own; the results are folded into `execution` after the automated run.
   - Fingerprint + `record` every artifact with its **per-skill** generator; validate `qa-state.json`.
3. Report the baseline summary **and** the QA Summary (functional + visual, coverage, risks,
   Pass / Pass-with-risks / Fail).

## Choosing between the three workflows
- No implementation yet → **`qa-shift-left`**.
- Implementation delivered **and** a baseline exists → **`qa-validate`**.
- Implementation delivered, **no** baseline (or one uninterrupted pass wanted) → **`qa-full`**.
- Interrupted mid-`qa-full` after the baseline landed → resume with **`qa-validate`**.

## Guardrails
- Authoritative methodology: `docs/ai/QA_PROCESS.md` (Phases 1–6, all gates); reuse contract:
  `docs/ai/architecture/qa-artifact-contract.md`. This entrypoint re-inlines neither.
- Artifacts must stay contract-compatible with a `qa-shift-left` + `qa-validate` pair: stamp artifacts
  with the **producing skill's** generator (`story-analysis@1.0`, `test-design@2.0`, …), never
  `qa-full@2.0` — only the state-level `generatedBy` names the workflow.
- **Invoking `qa-full` authorizes the run, not the coverage it designs.** Never run `qa-cli.js approve`
  yourself; the approval gate is an operator decision even inside a one-pass run.
- Outward actions (publishing the HLS checklist to Argus with `npm run post-hls` — a **separate** checklist, never
  editing the original AC; BrowserStack uploads; filing Argus bugs with `npm run file-bug`, `--dry` first) are done
  per the workflow (Argus since 27 Dec 2026).
- **The HLS post to Argus is HLS-ONLY** — no questions, no clarification list, no analysis commentary.
  Questions reach Argus **only** when the operator says an item needs the Product Owner, and then as a
  separate comment (`npm run tracker -- comment`). Gate questions the operator answered are internal and never published.
