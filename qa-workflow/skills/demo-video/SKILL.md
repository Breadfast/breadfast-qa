---
name: demo-video
description: Build narrated, captioned stakeholder demo videos of delivered stories with the automation/demo-video toolkit — headless page recording, optional Android emulator beside it, offline neural voice-over, title/end cards. Used by the qa-demo-video workflow.
metadata:
  type: task
  version: 1.0
  phase: Demo (outside the QA phases — no verdicts, no defects)
  workflow: [qa-demo-video]
  runsAs: inline
  consumes:
    sources: [jira, app]
    artifacts: [testcases, requirements]
  produces:
    artifacts: []        # videos go to the operator's output folder, not the story folder
---

# demo-video (task skill)

The **process and the decisions to ask** are in the workflow
[`../../workflows/qa-demo-video.md`](../../workflows/qa-demo-video.md). This skill is the **how**.
Toolkit reference: [`../../../automation/demo-video/README.md`](../../../automation/demo-video/README.md).

## 1 · The pipeline

```
scenario.prepare()  → seed data off camera, log in, open the start page (phone: open the app)
voice.prepare()     → synthesize every narration line with Kokoro BEFORE the take (cached)
PageRecorder        → CDP screencast of the headless page (2× DPR) ┐
PhoneRecorder       → scrcpy --no-window recording of the emulator  ┘ synced by wall clock
scenario.run()      → beats: caption + narration line + actions + highlight boxes
scenario.cleanup()  → undo what the take changed
compose()           → [sideBySide] → title card + body (sped-up waits) + end card + caption band + narration track
```

Run: `node automation/demo-video/run-paycards.js <scenario> [--rehearse] [--out <dir>]`.
`--rehearse` = headless, no recording, real data changes; it prints every caption (`[t]`), highlight (`▢`) and line (`🔊`).

## 2 · Writing a scenario (`scenarios/<product>/<name>.js`)

```js
module.exports = {
  phone: true,                       // only when the result is visible in the app
  meta: { order, title, footer, scenario, stories: ['B10-xxxxx Title'], summary, intro,
          endTitle, endSummary, outro, endNotes: ['Not shown: …'] },
  narration: { key: 'One or two plain sentences, spoken while the step happens.' },
  async prepare(c) { /* seed "Demo ·" data, ready(c) */ },
  async run(c) {
    await c.beat('key', 'Caption: what happens', 'Sub-caption: the detail / value');
    // actions — b.click / b.type / pc.setDate / phone.tap … — then highlight the result:
    await c.b.highlight(c.page, locator, 'Label of what is shown', { hold: 2000 });
    await c.fast(8); /* login, SMS code, waits */ c.normal();
    await c.voiceDone(); c.rec.clear();
  },
  async cleanup(c) { /* end/delete what the take created, restore changed records */ },
};
```

**Beat rules.** One beat per AC clause / case. `c.beat()` waits for the previous line, so a line is never cut and the
picture never runs ahead of the voice. Highlight AFTER the action, on the smallest element that proves it (a row, a cell,
the error text) — `b.highlightFirst(page, rows, n, …)` for tall tables. Each step's highlight is cleared by the next click.

**Narration style** (a demo for stakeholders, not a test log): first person, present tense, plain words, 1–2 sentences,
says *what the user sees and why it matters* ("Tomorrow morning already has five live cards, so Publish is refused").
No case ids, no AC numbers, no selectors, no "verify". Numbers that change per run belong in captions, not narration.
Intro: what the demo covers. Outro: the 1-sentence takeaway.

## 3 · Product specifics already in the toolkit

| Product | Library | Notes |
|---|---|---|
| Pay notification-cards dashboard | `lib/paycards.js` (+ `scenarios/paycards/_common.js`) | UI helpers (login, list, editor, image dialog, dates), API client, `seed()`/`cardBody()`. Shared Live slots: `paycards-setup.js snapshot / end-shared / demo-live / end-demo / restore / status` |
| Breadfast Android app | `lib/phone.js` | `openPay`, `payGate` (passcode + Pay SMS code, verified), `login`/`logout` (login code from Google Chat), `swipeTo(re)`, `refresh`, Arabic-aware passcode, `tab()` waits for the bottom bar to settle |
| Card panel (subscription fees) | `lib/panel.js`, `lib/data.js`, `scenarios/lapsed.js`, `run.js` | older screen-recorded runner (`--screen` style) |

## 4 · Traps (each one cost a take)
- Highlights invisible → the site CSP blocked the overlay styles: launch with `bypassCSP: true` (default in `lib/browser.js`).
- Chrome "Save password?" bubble in the recording → password manager disabled in the profile prefs; delete `Login Data*`.
- Screen recording → display sleep, foreign windows, private data. Don't. (`PageRecorder` is the default.)
- Dates typed key-by-key don't commit; `pc.setDate` fills + blurs and never clicks the time field (it opens a picker).
- API-created records with seconds in a start time cannot be edited from the UI (form keeps HH:MM → 409): seed whole minutes.
- Lists sort newest-first and page at 15: seeded rows sink — filter by name/ID before opening a row menu.
- The read-only emulator keeps an old proxy in its network stack → app hangs on its splash. The runner sets
  `http_proxy :0`; the bottom bar shifts 5 → 3 tabs after location detection (use `phone.tab()`).
- Ended Spend tracker rows have no Duplicate — pick rows by type when the narration names the actions.
- Toasts vanish in ~4 s: highlight them right after the action, before the next beat's narration.

## 5 · Voice
Kokoro (`tts/kokoro_tts.py`, venv `~/.local/share/demo-tts`, set up by `tts/setup.sh`). Default voice `af_heart` at 1.0
(`DEMO_VOICE`, `DEMO_VOICE_SPEED` override). Lines are cached by text, so re-takes do not re-synthesize. Samples for an
operator choice: `kokoro_tts.py --voice <v> --speed <s> --out x.wav "<a real narration line>"`.
