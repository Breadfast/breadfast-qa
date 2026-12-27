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
  description, **every acceptance-criteria source with its origin** (`description`, `prdDescription`, `prdDoc`,
  `prdDocLink`, `jiraChecklist`), **all comments** (comments may override/clarify/invalidate AC — always analyze them),
  attachments, links, parent, children, checklists, the PRD (its description, files and comments) and its spec, every
  Figma / document link found in any of that text (`discovered`), and — for a story imported from Jira — its Jira history.
  The key may be an Argus key, `"PRD <n>"`, or a pasted Argus issue link.
- **The PRD description is a requirement source.** Most Argus PRDs carry their spec (or its Figma links) in the
  description, not in a doc (readiness check 27 Dec 2026: 237 of 448 PRDs; 0 Argus docs). It arrives as `prdDescription`.
- **Attachments are read, not listed.** A file name is not an understood attachment. Run
  `npm run tracker -- attachments <KEY> --out "<storyDir>/requirements-analysis/attachments"`: it downloads the story's and
  its PRD's files, checks their size, reads PDF/DOCX/XLSX/PPTX/text into `*.txt` next to each file, and writes
  `manifest.json`. Then **open every file the manifest marks `visual`** with the Read tool (images; PDF pages with no
  text layer; video frames made with `ffmpeg -i <file> -vf fps=1 <dir>/f-%03d.png`) and say what each shows. Cite
  attachments by file name and owner (`BS-31` or `PRD 247`). Report every `too-large`, `http-error`, `size-mismatch`,
  `unsupported` and `failed` item as an unread source: never as read. A screenshot is evidence of what someone saw, not a spec.
- **Specs live in Argus docs or Google Docs.** A `prdDoc` source carries the Argus doc text. A `prdDocLink` source is an
  external spec; its `linkType` says what it is. A Google Doc: read it **in full** with the Google Drive connector's
  `download_file_content` and `exportMimeType: text/markdown` (complete, links kept; `read_file_content` can cut a long
  doc off mid-sentence, and `text/plain` drops link URLs); a `.docx` stored in Drive: `read_file_content`, then check the
  text ends where the doc ends. **A Confluence `prdDocLink` (`access: unavailable`) cannot be read**: Confluence is
  retired and blocked, and no copy exists. List it under gaps as a missing requirement source and ask the PRD owner for
  an Argus doc or Google Doc copy (45 PRDs were in this state on 27 Dec 2026). Save the text you read to a file, and record it
  with `npm run tracker -- snapshot <KEY> --out <storyDir>/requirements-analysis/story-snapshot.json --doc-text <file>`
  **before** fingerprinting, so the spec is part of the freshness hash. Re-reading the doc is how an edit to it is
  caught; `--keep-doc-text` carries the last read over (marked as carried over) when the doc was not re-read.
- **Jira-era keys** (`B10-<n>`, in the story, its links or a Jira-era folder): read them with
  `npm run tracker -- history <KEY>` (local-first, never contacts Jira, reports completeness; `--offline` skips Argus;
  a key outside the 27 Dec sweep is found in Argus by the Jira key in its Jira block, status `argus-only`; a Jira
  checklist is never in Argus, so a missing `checklist/AC` means its items are only in Jira)
  or look one up live with `npm run tracker -- where <KEY>`. Never fetch from Jira — it is retired.
- **Domains consumed:** the story team's: run `node qa-workflow/bin/qa-cli.js knowledge "<storyDir>" --json` and read only the `domain` and `team` layer files it lists. Never read another team's `qa-workflow/domains/**` or `teams/<other>/`; if the story needs an excluded domain, STOP and ask the operator, and on approval run `qa-cli.js cross-domain "<storyDir>" <domain> --by "<operator>" --reason "<why>"`. Apply those business rules; do not re-derive them here.

## Steps (per methodology)
1. Take the snapshot (above); note its `updated` timestamp and the origin of every AC source.
2. Extract: business objective, functional + non-functional requirements, dependencies, risks, **missing requirements**, testability concerns. Fold in comment overrides.
3. Run the attachments step (above) and read every file; fold what they say into the requirements with their source.
4. Write **`requirements-analysis/requirements.md`** (objective · requirements · dependencies · risks · gaps · open questions),
   with a **sources table**: each source (description, PRD description, spec, comments, each attachment, Jira history),
   whether it was read in full, partly, or not at all, and why. Unread sources are gaps, not silence.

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
