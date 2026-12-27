# Team profiles

The QA process is the same for every team. What differs between teams is a handful of values: the Argus
project(s), the component labels on bugs, and the BrowserStack project and folder. Those values live
here, one file per team, so no script or document assumes a particular squad. (Argus since 27 Dec 2026; the
`jira` block is legacy, see below.)

| File | Team |
|---|---|
| [`card-core.json`](card-core.json) | Card Core (BCard) |
| [`payment.json`](payment.json) | Payment (skeleton: fill in on first use) |
| [`_template.json`](_template.json) | Blank, with a description of every field |

This table is informational — **any** squad can add itself without editing it (the tooling reads `teams/*.json`).

## Use an existing team

Pick your team once, in either place:

```js
// automation/config/credentials.local.js  (gitignored, your own copy)
team: 'payment',
```

```bash
export QA_TEAM=payment      # macOS / Linux
setx QA_TEAM payment        # Windows
```

`npm run doctor` shows which team is selected and lists any value that is still `TODO`.

## Add a new team

Any squad (growth, shopping, logistics, …) does exactly this:

1. `node qa-workflow/bin/qa-cli.js team-init <team-id> --name "<Squad>" --surfaces web,mobile,backend`
   (lowercase, hyphens). Pass your Argus values and BrowserStack project / folder as flags
   (`--tracker-projects`, `--story-projects`, `--web-tracker-components`, `--mobile-tracker-components`,
   `--live-prd`, `--bs-project`, … — see `qa-cli.js team-init`), or leave them TODO and the doctor asks for them.
2. Check the `tracker` block (see [The `tracker` block](#the-tracker-block) below) and replace any remaining
   `TODO`. Ask your squad lead for anything you don't know. `_template.json` explains where each value comes from.
3. Delete `tracker.bug.components.mobile` if your team doesn't test mobile. **Keep
   `tracker.bug.components.web` even for a backend-only team** — backend (`be`) bugs use the web components.
4. Commit the file so your teammates get it.
5. **Onboard the team once** — until `teams/<team-id>/context.md` exists, Claude offers onboarding at the start of
   every run (skippable; it never blocks). Run the
   `team-onboarding` skill (`qa-workflow/skills/team-onboarding/SKILL.md`): it learns the product, surfaces,
   environments, repos and docs, and writes a confidence-tagged context (`_template/context.md` shows the
   shape). Commit `teams/<team-id>/` too.
6. Set `domains` to the product domains your stories need (ids from `qa-workflow/registry/knowledge.json`),
   or `[]` and let onboarding create yours with `qa-cli.js domain-init <domain> --owner <team-id> --markers …`.
   Your sessions load **only** those domains; another squad's domain needs a per-story `qa-cli.js cross-domain`.

## The `tracker` block

Argus is the tracker since 27 Dec 2026. Every team file carries a `tracker` block (`_template.json` `_doc`
describes each field; `automation/config/team.js` reads it):

| Field | What it holds |
|---|---|
| `tracker.platform` | `"argus"`. |
| `tracker.projects` | Your squad's Argus project key(s), e.g. `["BS"]`. The **first** is where standalone items such as live bugs go. New story folders, branches and test classes are named from these keys (D1): folder `BS-<n>/`, branch `<year>/sprintQ<n>.<n>/bs-<n>-<slug>` (key in lowercase), class `BS_<n>_<Feature>Tests`. |
| `tracker.storyProjects` | Other Argus projects whose stories your team tests (optional), e.g. `["MA", "CA", "PS"]`. |
| `tracker.bug.components.web` / `.mobile` | Argus labels from the "Components" label group, for web and mobile bugs. They must match the label names in Argus exactly. |
| `tracker.bug.livePrdId` | The numeric id of the PRD that collects your squad's live bugs this quarter (e.g. `219`). Needed only for live bugs. |

**Write allowlist (D11, approved 27 Dec 2026).** Claude writes to Argus (bugs, HLS checklists, comments,
evidence) only in a `tracker.projects` project, or in a `tracker.storyProjects` project when the write is on
or under a story of that project. A write anywhere else happens only when the operator names that project
explicitly for that write.

**The `jira` block is LEGACY.** Jira is retired (27 Dec 2026). The block stays so Jira-era `B10-<n>` story
folders and keys still resolve; nothing writes to Jira. A new team has no Jira-era stories, so it has
nothing new to put there.
<!-- TODO(argus): the doctor (team.unfilledPaths) still reports a `TODO` left inside the legacy `jira` block
(e.g. jira.bug.web.squad) as a missing value, so a new team is asked for Jira squad/components it no longer
needs. Decide in Phase 5: skip `jira.*` in that check, or drop the block from the template. -->

## What happens when something is missing

Nothing falls back to another team's values. If no team is selected, or a value a script needs still reads
`TODO`, the script stops and names the field. At the start of a story, the prerequisite step
(`qa-workflow/skills/detect-prerequisites`) asks for the missing values in one batch.

Code reads profiles through [`automation/config/team.js`](../automation/config/team.js).
