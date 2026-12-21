---
name: qa-demo
description: >-
  Stakeholder demo videos for delivered stories (one per story of a PRD, or per scenario): narrated, captioned 1080p
  MP4s recorded live on the testing environment, with the Android app beside the dashboard when a story's result shows
  in the app. Use when the user asks to "create demo videos", "record a demo", or "make a walkthrough video" of stories
  or a PRD. Asks its decisions first, records ONE pilot for approval, then the rest. Takes a PRD or story keys.
---

# qa-demo — entrypoint

> Thin entrypoint. The workflow is [`qa-workflow/workflows/qa-demo-video.md`](../../../qa-workflow/workflows/qa-demo-video.md);
> the how is [`qa-workflow/skills/demo-video/SKILL.md`](../../../qa-workflow/skills/demo-video/SKILL.md).

## What to do
1. Follow the workflow's steps **in order**: read the stories → ask the decision batch (ONE `AskUserQuestion`,
   defaults from the workflow's table) → coverage plan → prepare → **pilot, then stop for approval** → batch
   (rehearse, record, verify each) → clean up and hand over.
2. Never screen-record; the toolkit records the page (`automation/demo-video/run-paycards.js`).
3. Verify every take with a contact sheet before reporting it. Delete any take that captured private information.
4. This workflow files no bugs and writes no story artifacts; anything that looked wrong is reported as an observation.
5. Restore shared test data and stop the emulator you started before handing over.
