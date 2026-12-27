---
name: defect-reporting
description: Defect Reporting (QA_PROCESS Phase 6). File bugs in Argus (the tracker since 27 Dec 2026) — functional and visual Design bugs — with evidence, severity, and priority. Inline (files to Argus through npm run file-bug).
metadata:
  type: task
  version: 1.1
  phase: Defect Reporting
  workflow: [qa-implementation-validation]
  runsAs: inline
  consumes:
    sources: []
    artifacts: [execution, visual-findings]
    domains: []
  produces:
    artifacts: [defects]
  methodology: docs/ai/bug-reporting.md
---

# defect-reporting (task skill)

> **STOP. Before filing anything, open [`docs/ai/bug-reporting.md`](../../../docs/ai/bug-reporting.md) and
> read §1.1 (the Defect Grounding Gate) and §4 (the bug structure — the Argus shape since 27 Dec 2026,
> ratified the same day (D9); the Jira-era B10 structure is kept there as history). Citing that document is not reading
> it.** **v1.1 (2026-07-28)** exists because **five bugs were once filed without doing either — and
> all five were rejected** (lesson `card/L-05`). The filer had named the document in the defect log and never opened it, so the
> bugs carried a wrong title shape, an empty Steps/Actual/Expected set, the whole report dumped in
> `description`, and **zero attachments**.

## Inputs (by path)
`execution` (functional failures + evidence) + `visual-findings` (confirmed Design defects + annotated evidence).

---

## Step 1 · Run the Grounding Gate over YOUR OWN candidate list — in writing

Take every candidate finding and write the verdict of §1.1 checks 1–8 next to it. **Do not skip this because
the findings are your own — that is exactly when it gets skipped.**

The two checks that killed all five of those bugs:

- **Check 1 — Source cited.** Name the exact **AC**, **Figma element** or **business rule** violated. If the
  sentence starts *“it should…”* and you cannot point at where it says so, it is an **observation**, not a
  defect. Four of five died here — filed against invented expectations, one of them a whole dimension
  (accessibility) that was never in scope.
  - **When an AC and the design disagree, the AC wins** (check 7). If your own write-up says *“the build
    follows the AC literally”*, that is a **stop**, not a footnote.
  - **A clarification-gate decision is not a spec.** An assumption you asked to have locked cannot outrank an
    explicit AC — if they conflict, raise a **requirements question**, do not file a bug.
  - **Never test a dimension outside the story's ACs** (accessibility, API contracts, performance) unless
    asked. Real-but-out-of-scope observations belong in the report or the automation notes.
- **Check 8 — verify the negative.** A negative read from an accessibility/DOM dump is worthless until the
  container is exhausted: **scroll a scrollable list to its end** (or query the data layer) before concluding
  something is absent. One of those bugs was a plain factual error from dumping a scrollable grid once.

Everything that fails the gate becomes a **report-only observation** in `defects/defects.md` — the value is
kept and the tracker stays clean.

## Step 2 · Capture the evidence BEFORE building the ticket

Attachments are **mandatory**, so gather them first rather than bolting them on:

| # | File | Naming |
|---|---|---|
| 1 | the **actual** screenshot of the wrong result | `actual-<slug>.png` |
| 2 | the **design / expected** frame (when a design exists) | `design-<slug>.png` |
| 3 | a **short screen recording** of the failing flow | `F-0N-<slug>.mp4` |

Convert `.webm` → `.mp4`. Never `image1.png`. For BrowserStack runs the session video is a legitimate source.

### Every image and the recording carries an INDICATOR (mandatory)

Mark the wrong thing, on every still and in the video, with
[`automation/visual/annotate.js`](../../../automation/visual/annotate.js) — `mark` (red box + label),
`markEmpty` (a defect of absence), `pointer` (real hover **and** a drawn cursor, since the video shows
none), `caption` (step text, at the top). A change or a drift needs a **before/after pair on the same
element**; `compose_side_by_side.js` labels them into one image.

**Collect the mark results and fail the capture when one did not land** — a selector that matches
nothing returns quietly, and once that put out a screenshot (lesson `card/L-10`) with no mark on the only thing it
was about. Never let an overlay cover the evidence, and never leave superseded evidence on the bug: a
corrected still keeps its name and goes up with `npm run argus-attach -- <KEY> <file> --replace` (a same name
with a different size is otherwise refused). (Jira era: a re-upload sat beside the old one and had to be deleted.)

Standard: [`docs/ai/bug-reporting.md`](../../../docs/ai/bug-reporting.md) §4.0b.

## Step 2a · Write it in the OPERATOR'S VOICE — invoke `/humanizer:humanizer` (MANDATORY)

These tickets reach developers as **his** reports, so they must be indistinguishable in voice from the
bugs he writes by hand. Run the `humanizer` skill over Title / Steps / Actual / Expected **on creates and
on updates alike**, then check the shape:

- **Title** — the wrong behaviour, plainly. No AC numbers, no internal vocabulary.
- **Steps** — `1-`, `2-`, `3-` with **no space after the dash** (the script does this); first step
  capitalised, the rest lowercase imperatives, UI labels in double quotes, **last step is the check**.
- **Actual** — short and direct, usually a restatement of the title. Under ~50 words.
- **Expected** — one line, using **should**.
- **No rgb/hex values, font weights, ratios, stem widths or methodology in the ticket.** They belong in
  `visual-findings.md` / `defects.md` beside the grounding gate. The filer warns if they appear.
- Never imitate his typos — match brevity, structure and word choice only.

Standard + worked example: [`docs/ai/bug-reporting.md`](../../../docs/ai/bug-reporting.md) §4.0a.

## Step 3 · File it with the script — never by hand

Since 27 Dec 2026 bugs go to **Argus**; `automation/file_jira_bug.js` refuses (exit 3).

```
npm run file-bug -- --spec <bug.json> --dry     # validate + preview, writes nothing
npm run file-bug -- --spec <bug.json>           # create + attach + verify
npm run file-bug -- --verify <ISSUE-KEY>        # audit any bug against the standard
```

`npm run file-bug` (`automation/argus/file_bug.js`; spec format in its header) encodes §4 completely — the
**Argus bug shape (D9, ratified 27 Dec 2026)**: the `[System Testing][<combo>]` title (live bugs
`[Live][<area>][<platform>]`), the report built into the markdown **description** as the `**Steps :**` /
`**Actual Result :**` / `**Expected Result :**` sections (Argus has no separate fields for them), every
required field resolved by name in the target project (Bug type `System Bug` / `Live Bug`, Bug Category,
Severity, Testing Phase, Platform, Priority, Components as Argus labels from the team profile), `parent` = the
story key **in the story's project** (a story bug is a **subtask**; a live bug is standalone in the team's
project and joins its live-bugs PRD), the write allowlist (D11), attachment upload with a byte-for-byte
read-back, and a **post-create re-read that compares every intended value**.

It **refuses to write** when a spec has no attachments, carries an AC number in any field, restates Severity
in text, passes its own `description`, uses a generic attachment filename, or puts an **Environment block on a
web bug**. It also **assembles the report for you** from `builds` / `language` / `precondition` / `stepList`,
so the Environment shape cannot be got wrong:

- **Environment = version + build number only** (mobile). No device, locale, account or BrowserStack session.
- **Web bugs get NO Environment block.**
- `Language : Arabic` only when the bug is **locale-specific**.
- **`Precondition:` is omitted unless genuinely mandatory** to reproduce.

Environment (KSA/Egypt), Huawei platforms, Squad and the `ai-created` / `qa-found` labels have **no Argus
home** (part of D9) — do not invent a substitute.

And it **warns when Actual/Expected read as machine-written** — methodology notes, hedging (*“plausibly”*,
*“arguably”*), essay connectives (*“furthermore”*, *“in other words”*), *“Note for triage:”* paragraphs, or
first person. Those fields are a senior QA engineer's note: state the fact, give the number or exact string,
cite the authority, stop.

Evidence added after the bug exists: `npm run argus-attach -- <ISSUE-KEY> <files…> --dry`, then without
`--dry` (it reads the list back and compares bytes). A bug under the wrong story:
`npm run tracker -- set-parent <BUG-KEY> <STORY-KEY>`.

### Correcting a bug that is already filed
Never refile — it loses the key, the comments and the attachments:

```
npm run file-bug -- --spec <bug.json> --update <ISSUE-KEY> [--attach]
```

The spec is validated exactly as a create is; the report is rewritten, any listed attachment not already
present is added (`--attach`), and the bug is re-read to show what landed.

## Step 4 · Read the verify output before telling anyone the bug is filed

**HTTP 201 is not proof of a well-formed bug.** The script prints a ✓/✗ line per required element plus the
attachment list. If any line is ✗, fix it *before* the bug appears in a summary, a tracker comment or a report.
Never report a bug as filed on the strength of the create call alone — that is how five malformed bugs got
announced as done.

## Step 5 · Write the index

`defects/defects.md` — filed bugs with keys, severity, **the gate verdict that justified each one**, evidence
links, **and the report-only observations with the reason each was not filed**.

## Guardrails
- Filing bugs in Argus is an **outward action** — file per the story process; never fabricate, never duplicate an
  existing bug. Group a recurring issue (one shared component/token) into a single bug.
- **One defect = one bug.** Never bundle.
- Severity/Priority live in the **Argus fields only** — never restated in any text field.
- Every tracker write stays inside the team's allowlist (`tracker.projects` + `tracker.storyProjects`, D11)
  unless the operator names another project explicitly.
- If a filed bug is later shown to be invalid, **retract it explicitly**: comment the reason on the ticket
  (`npm run tracker -- comment <ISSUE-KEY> --file <body.md>`, `--dry` first),
  correct `defects.md` and the QA summary, and correct every report that cited it. Never leave a rejected bug
  standing as if it were valid.

## Recording
```
node qa-workflow/bin/qa-cli.js record "<storyDir>" defects \
     --path defects/defects.md --generator defect-reporting@1.0 --derive-artifacts execution,visual-findings
```
