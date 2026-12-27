---
name: story-analysis
description: Requirements Analysis (QA_PROCESS Phase 1). Read the Argus story through the tracker snapshot (description, AC sources, comments, PRD spec) and produce a structured requirements artifact. Runs as a subagent in qa-shift-left.
metadata:
  type: task
  version: 1.0
  phase: Phase 1 — Requirements Analysis
  workflow: [qa-shift-left]
  runsAs: subagent
  consumes:
    sources: [tracker]
    artifacts: []
    domains: team          # = the story team's domains, resolved by `qa-cli.js knowledge` — never a fixed list
  produces:
    artifacts: [requirements]
  methodology: docs/ai/QA_PROCESS.md
---

# story-analysis (task skill)

> Thin wrapper. The **how** is in [`docs/ai/QA_PROCESS.md`](../../../docs/ai/QA_PROCESS.md) Phase 1 and
> `CLAUDE.md` §2 STEP 1. This file defines the contract + qa-state bookkeeping — do not re-inline methodology.

## Purpose
Turn the Argus story (Argus since 27 Dec 2026) into a structured, reusable **requirements** baseline.

## Inputs
- **Story snapshot** from the tracker contract ([automation/tracker/README.md](../../../automation/tracker/README.md)):
  `npm run tracker -- snapshot <KEY> --out "<storyDir>/requirements-analysis/story-snapshot.json"` — title, state,
  description, **every acceptance-criteria source with its origin** (`description`, `prdDoc`, `prdDocLink`,
  `jiraChecklist`), **all comments** (comments may override/clarify/invalidate AC — always analyze them), attachments,
  links, parent, children, checklists, the PRD and its spec, and — for a story imported from Jira — its Jira history.
- **Specs live in Argus docs or Google Docs.** A `prdDoc` source carries the Argus doc text. A `prdDocLink` source is an
  external spec (usually a Google Doc): read it with the Google Drive connector, save the text to a file, and record it
  with `npm run tracker -- snapshot <KEY> --out <storyDir>/requirements-analysis/story-snapshot.json --doc-text <file>`
  **before** fingerprinting, so the spec is part of the freshness hash. Re-reading the doc is how an edit to it is
  caught; `--keep-doc-text` carries the last read over (marked as carried over) when the doc was not re-read.
- **Jira-era keys** (`B10-<n>`, in the story, its links or a Jira-era folder): read them with
  `npm run tracker -- history <KEY>` (local-first, never contacts Jira, reports completeness; `--offline` skips Argus)
  or look one up live with `npm run tracker -- where <KEY>`. Never fetch from Jira — it is retired.
- **Domains consumed:** the story team's: run `node qa-workflow/bin/qa-cli.js knowledge "<storyDir>" --json` and read only the `domain` and `team` layer files it lists. Never read another team's `qa-workflow/domains/**` or `teams/<other>/`; if the story needs an excluded domain, STOP and ask the operator, and on approval run `qa-cli.js cross-domain "<storyDir>" <domain> --by "<operator>" --reason "<why>"`. Apply those business rules; do not re-derive them here.

## Steps (per methodology)
1. Take the snapshot (above); note its `updated` timestamp and the origin of every AC source.
2. Extract: business objective, functional + non-functional requirements, dependencies, risks, **missing requirements**, testability concerns. Fold in comment overrides.
3. Write **`requirements-analysis/requirements.md`** (objective · requirements · dependencies · risks · gaps · open questions).

## Output & recording
- Writes: `<storyDir>/requirements-analysis/requirements.md`.
- Return to the workflow: `{ artifactPath, updated, domains, summary }` (compact — not the file body).
- The workflow fingerprints the story snapshot and records the artifact (`fingerprint-jira` is LEGACY — archived Jira JSON only):
  ```
  node qa-workflow/bin/qa-cli.js fingerprint "<storyDir>" --snapshot "<storyDir>/requirements-analysis/story-snapshot.json"
  node qa-workflow/bin/qa-cli.js record "<storyDir>" requirements \
       --path requirements-analysis/requirements.md --generator story-analysis@1.0 \
       --derive-sources tracker    # --domains defaults to the story team's (`jira` is a legacy alias)
  ```
