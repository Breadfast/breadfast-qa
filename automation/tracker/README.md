# automation/tracker

The tracker contract (D4). Skills and scripts use this, never Argus or Jira tools directly. Jira is retired.

```bash
npm run tracker -- whoami                                  # the Argus key is accepted
npm run tracker -- snapshot BS-31 --out <storyDir>/requirements-analysis/story-snapshot.json
npm run tracker -- history B10-63515                       # what Jira said; local-first, never Jira
npm run tracker -- where B10-57635                         # live lookup through Argus's Jira connection
```

- **snapshot** (`story-snapshot/1`): the story from Argus (title, state, description, comments, attachments
  without their public URLs, links, parent, children, checklists), its PRD and spec, every acceptance-criteria
  source with its origin (`description`, `prdDoc`, `prdDocLink` for a Google Doc to read with the Google Drive
  connector, `jiraChecklist`), the Jira history of an imported story, and a freshness `hash`.
- **history**: resolves a Jira key through the local mapping, then the Argus Jira block (or the sweep's copy when
  Argus is unreachable), then the archive for anything Argus lacks. A key the sweep never saw (most imported records:
  it covered 155 keys) or found no record for is looked up in Argus: the snapshot hands over the item it already read,
  or every visible project is text-searched, and a hit counts **only when its Jira block names exactly that key**. That
  reads Argus's own data, not its Jira connection. Statuses: `complete`, `complete-from-archive`, `incomplete`,
  `argus-only` (found in Argus, no archive copy to check against), `restricted`, `archive-only`, `unresolved`,
  `not-in-sweep`, `archive-unavailable`. Nothing is inferred; unverified candidates are listed, never mapped. People
  fields are left out unless `--people`.
- **Jira checklists are never in Argus.** The Jira block keeps only "Checklist Progress %" (`Checklist: 17/17`). The
  items come from the archive when it has the record; otherwise `checklist/AC` is reported missing with the item count.
  On 27 Dec 2026, 411 of 2,426 imported records had a non-empty Jira checklist (4,327 items); 11 are in the archive.
- Archive location: env `QA_JIRA_ARCHIVE`, else `<repo>/JIRA-ARCHIVE-20261227/`, else the same folder in the main
  checkout when running from a git worktree (local, gitignored, never shared).

- Without the archive (a teammate's machine), keys still resolve through the committed keys-only map
  `jira-argus-keys.json` (decision D12): Jira key → Argus key, id, kind and the names of the areas Argus lacks. Those
  areas are then reported missing. Rebuild it from the archive with `npm run tracker:keymap` (`--check` reports drift).

## Writes (D4 phase 4)

```
npm run tracker -- comment BS-31 --file <body.md> [--dry] [--allow-project <KEY>]
npm run tracker -- set-parent BS-1500 BS-31 [--dry]
npm run post-hls -- --story BS-31 --file <storyDir>/hls/hls.md [--dry] [--replace]
npm run file-bug -- --spec <bug.json> [--dry] | --update <KEY> [--attach] | --verify <KEY>
npm run argus-attach -- BS-1500 <files…> [--dry]
npm run tracker -- remove-attachment BS-1500 <filename> [--id <attachmentId>] [--dry]   # cannot be undone
```

## Attachments, PRD content and links (readiness fixes, 27 Dec 2026)

```
npm run tracker -- attachments BS-31 --out <storyDir>/requirements-analysis/attachments [--no-prd] [--max-mb 100]
npm run tracker -- attachments "PRD 247" --out <dir>
```

- **attachments** downloads the issue's files and its PRD's (Argus lists them with a relative path; the adapter makes it
  absolute), checks each against the size Argus reports, keeps a sha256, and reads the text where no external tool is
  needed: text formats, PDF (pdf-parse), DOCX / XLSX (rows, tab-separated) / PPTX (built-in ZIP reader, so the same on
  macOS and Windows). Images, videos and PDFs without a text layer are marked `visual`: open them with the Read tool
  (videos: `ffmpeg` frames first). `manifest.json` lists every file with its owner, status (`retrieved`, `size-mismatch`,
  `http-error`, `too-large`, `failed`), reader and the Figma/doc links found in its text, and holds no download URL.
  Exit 1 when any file was not retrieved.
- **The snapshot carries the PRD's description** as the AC source `prdDescription`, and the PRD's attachments (names
  only) and comments. For a story whose PRD has a description, the freshness hash now includes it (a PRD edit marks
  requirements stale).
- **`discovered`** in the snapshot: `figma` (file key, node id, every place the link appears) and `docs` (Google Doc /
  Sheet / Slides / Drive file / Confluence / Jira links) found in the description, comments, PRD description, recorded
  spec text and Jira history. A found link is not a read design or document.
- **`prdDocLink` has `linkType` and `access`.** Confluence (`access: unavailable`) is retired and blocked: the snapshot
  flags it as an inaccessible requirement source. Read a Google Doc in full with the Google Drive connector's
  `download_file_content` and `exportMimeType: text/markdown` (`read_file_content` can cut long docs off; `text/plain`
  drops link URLs).
- **Argus's PRD story list can be incomplete** (`GET /prds/{id}/issues` omitted stories that name the PRD: PRD 230,
  PRD 247). A PRD snapshot says so in `notes`; read a known story by its own key.
- A pasted Argus issue link (`https://argus.breadfast.app/breadfast/issue/BS-31`) is accepted wherever a key is.

Reads added on 27 Dec:

```
npm run tracker -- snapshot "PRD 233" --out <file>          # a Jira-era story Argus imported as a PRD
npm run tracker -- snapshot BS-31 --out <file> --doc-text <spec.txt>   # record a Google Doc spec's text
npm run tracker -- children BS-31 [--type Bug] [--open]
npm run tracker -- search "<text>" --project BS [--limit 20]
```

- A story linked to a PRD (`qa-cli.js tracker-link <dir> --prd 233`) snapshots with `ref.kind: "prd"`, the PRD's
  stories as `children`, and the Jira history of the key the mapping names for it (never a guess).
- `--doc-text` records the external spec's text (read by the agent with the Google Drive connector) with its read
  time; it is part of the story's hash. Without it only the link is hashed. `--keep-doc-text` carries the last read
  over from the existing `--out` file, marked as carried over, and never across a changed link.
- `children` shows each sub-item's type and board column. A column's stateType is not an open/closed signal in
  Argus ("Cancelled" is `backlog`, "PM Review" is `completed`), so `--open` only drops completed and Cancelled /
  Duplicate / Not a bug columns and always prints the column name.

Every write follows the same three rules:
1. **Allowlist first (D11).** The target must be one of the team's projects (`tracker.projects` in
   `teams/<team>.json`), or the project of the story the write is on or under when the team tests stories there
   (`tracker.storyProjects`). Anything else is refused before a request is sent, unless the operator passes
   `--allow-project <KEY>`.
2. **`--dry` sends nothing** and prints exactly what would be sent.
3. **Success means a fresh read matched.** Each write is followed by a new read of the item and a comparison
   (`automation/argus/verify.js`); a `200`/`201` alone is never reported as success. Re-running an identical HLS or
   comment target changes nothing; filing a bug whose exact title already exists under the story is refused.

The bug shape (report in the description, fields by name per project) is described at the top of
`automation/argus/file_bug.js`; it is decision D9, ratified 27 Dec 2026.
