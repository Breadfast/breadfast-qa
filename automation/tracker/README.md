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
  Argus is unreachable), then the archive for anything Argus lacks. Statuses: `complete`, `complete-from-archive`,
  `incomplete`, `restricted`, `archive-only`, `unresolved`, `not-in-sweep`, `archive-unavailable`. Nothing is
  inferred; unverified candidates are listed, never mapped. People fields are left out unless `--people`.
- Archive location: env `QA_JIRA_ARCHIVE`, else `<repo>/JIRA-ARCHIVE-20261227/` (local, gitignored, never shared).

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
```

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
`automation/argus/file_bug.js`; it is decision D9, pending the operator's ratification.
