---
name: qa-demo-video
type: workflow
version: 1.0
description: Stakeholder demo videos — one narrated, captioned 1080p video per story of a PRD (or per scenario), recorded live on the testing environment.
purpose: Show what a delivered story does, AC by AC, to people who will not read test reports (PM, EM, design, support). Not a test run — no verdicts, no defects filed.
inputs: { prd: required (Jira key of the PRD or a list of story keys), outDir: optional (default ~/Desktop/<PRD name>/demos) }
---

# Workflow — Stakeholder demo videos

**Executor:** Claude Code. **How (toolkit + authoring):** [`../skills/demo-video/SKILL.md`](../skills/demo-video/SKILL.md)
· toolkit [`../../automation/demo-video/README.md`](../../automation/demo-video/README.md).
**Discipline:** **ask, then pilot, then batch.** Nothing is recorded before the operator has answered the
decision batch (Step 2), and only ONE pilot video is made before the operator approves the look (Step 5).

Origin: operator requests for the subscription-fee stories (2026-11-25, epic B10-58656) and the Pay Home Notification
Cards PRD (2026-12-17 → 2026-12-21, B10-61975). Every rule below was either an operator decision or a failure seen
in those runs.

## Steps

### 1 · Read the stories
Read each story's approved suite (`<story>/testcases/testcases.csv`, distinct titles), `requirements-analysis/requirements.md`
(AC + clause ids), and the story's defects/validation notes. Pull **bug status** for every child bug
(`parent in (<stories>) AND issuetype = Bug`) — scenarios that would show an open bug are skipped (Step 2 default).
Count the cases per story: that number decides the length question below.

### 2 · Ask — ONE batch, before anything is built
Ask with `AskUserQuestion`; offer the recommended option first. Record every answer in memory.

| Decision | Options | Default from past runs |
|---|---|---|
| Granularity | one video per story · one per scenario · per story with long stories split | **one video per story** (2026-12-17); long stories stay ONE long video (2026-12-21) |
| Coverage | every approved case · main flows + the rules the AC itself states · happy paths only | **main flows + AC rules** — no races, expired sessions, API-refusal, fault-injection or other edge cases (2026-12-21) |
| Voice-over | local neural TTS (samples first) · macOS voice · ElevenLabs (needs connector + credits) | **Kokoro, `af_heart`, speed 1.0** (2026-12-21; `am_michael` rejected as slow). Always send 3–4 SAMPLES of a real narration line and let the operator pick |
| Captions | keep caption band + voice · voice only | **keep both** |
| Mobile stories | Android emulator beside the dashboard · BrowserStack session videos · dashboard only | **emulator beside the dashboard**, Android, EN + AR |
| Other accounts | log in other users for audience / state cases · one user only | **log them in** (Due, Fully Exempted, never-applied, …), logins fast-forwarded |
| Shared test data | end/republish shared cards · future windows only · operator frees them | operator allowed ending/publishing (2026-12-17) — **snapshot first, restore after** |
| Known bugs | skip and list on the end card · show labelled · show unlabelled | **skip, list on the end card** |
| Secrets on screen | allowed · mask | allowed for both PRDs so far (operator rotates them) — ask again for a new PRD |

### 3 · Plan coverage
Write `<outDir>/../coverage-plan.md`: per story, which case numbers are shown, shown in another video (↗), or not
shown (✗ + reason). Reasons that are always valid: needs a dashboard with zero data, browser-native dialog (a page
recording cannot capture it), fault injection, iOS (no local device), open bug. Present the counts and wait for
approval or a trim instruction.

### 4 · Prepare the environment
- Dashboard / web app: the recording browser profile must pass any SSO/IAP — open it once **headed** and let the
  operator sign in (never type their credentials).
- Shared data: snapshot what the demos will end or change (`paycards-setup.js snapshot` pattern), then seed demo data
  with a **"Demo ·" prefix** and whole-minute start times.
- Phone: own headless emulator instance (never touch an emulator someone else started), proxy setting cleared,
  test users known (passcodes from the team's domain test-accounts file).
- Voice: Kokoro venv + model (`automation/demo-video/tts/setup.sh`).

### 5 · Pilot — then STOP
Build and record the shortest story first (usually login). Verify it (Step 7), hand the operator the path, and wait
for approval of pace, captions, highlights, voice and cards. Apply the feedback to every later video.

### 6 · Batch
For each remaining story: write the scenario (narration + beats), **rehearse** headless (`--rehearse`: no recording,
real data changes, prints every caption / highlight / narration line), fix, record. Rehearsals mutate data — re-seed
before the take (each scenario's `prepare` does this).

### 7 · Verify every take (never hand over an unchecked video)
Build a contact sheet (12–16 frames) of every final MP4 and read it: highlight boxes present and on the right element,
captions match the screen, no blank/black frames, no foreign window, phone in sync with the dashboard, the audio stream
exists. Zoom into any frame that looks off. Re-record on any failure. **A take that captured private information (another
window, an email address, a personal account) is deleted immediately**, including the raw files.

### 8 · Clean up and hand over
End/delete every "Demo ·" record, restore the snapshotted shared data (check it is live again), stop the emulator you
started, move intermediates to `<outDir>/_work/`. Report: one table (video · length · what it shows), what was left out
and why, every change to shared test data (new IDs), and anything you noticed that looked wrong — **as an observation,
not a filed bug** (this workflow files nothing).

## Hard rules (each one cost a take)
- **Record the page, never the screen.** Screen capture recorded the display going to sleep and, once, the operator's own
  Chrome with their Google account chooser. The toolkit's default is a headless browser + CDP screencast; `--screen` exists
  only for apps that are not web pages.
- **Disable the browser password manager** in the recording profile and bypass the site CSP (otherwise highlights are not drawn).
- **Never claim more than the frame shows**: highlight labels and narration describe what is on screen at that moment;
  a dynamic count goes in a caption, not in the narration (narration is synthesized before the take).
- **No fast-forward under narration** — `c.fast()` waits for the current line; speed-ups are for logins, SMS codes and waits.
- Approved behaviour that differs from the AC wording (e.g. an agreed heading) is captioned as it is, never called a bug.
