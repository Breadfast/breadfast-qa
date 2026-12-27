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

Writes (bugs, comments, HLS checklists, evidence) join the contract in D4 phase 4.
