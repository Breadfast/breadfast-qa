# automation/demo-video — stakeholder demo videos

Narrated, captioned 1080p demo videos recorded live on testing. Process: [`qa-workflow/workflows/qa-demo-video.md`](../../qa-workflow/workflows/qa-demo-video.md)
· authoring guide: [`qa-workflow/skills/demo-video/SKILL.md`](../../qa-workflow/skills/demo-video/SKILL.md) · entrypoint `/qa-demo`.

## Run

```bash
node automation/demo-video/run-paycards.js <scenario> --rehearse   # headless dry run: prints captions, highlights, narration
node automation/demo-video/run-paycards.js <scenario>              # record + compose → <out>/<NN-scenario>.mp4
#   --out <dir>   default ~/Desktop/Pay Home Notification Cards/demos
#   --headed      show the rehearsal browser · --screen  record the desktop stage instead (not for web apps)
node automation/demo-video/paycards-setup.js status|snapshot|end-shared|demo-live|end-demo|restore
```

Scenarios: `scenarios/paycards/{login,list,create,view-edit,delete,duplicate,end,mobile}.js` (PRD B10-61975).
`run.js` + `scenarios/lapsed.js` are the earlier card-panel (subscription fees) runner.

## One-time setup

| Need | How |
|---|---|
| Node deps | repo `npm install` (Playwright) · `ffmpeg` (brew) |
| Recording browser profile | `.auth/demo-chrome-profile` (gitignored). For an SSO/IAP site, open it headed once and let the operator sign in |
| Voice-over | `bash automation/demo-video/tts/setup.sh` → venv + Kokoro model in `~/.local/share/demo-tts` (~350 MB) |
| Phone (optional) | Android SDK AVD with the testing APK; `brew install scrcpy`. Start a read-only, window-less instance: `emulator -avd <avd> -read-only -no-window -no-audio -port 5580` (`DEMO_ADB_SERIAL` overrides the serial) |
| Credentials | read from `automation/config/credentials.local.js` (never committed) |

## Layout

| File | Role |
|---|---|
| `run-paycards.js` | runner: prepare → voice → record (page + phone) → run → cleanup → compose |
| `lib/pagerec.js` | records the PAGE through the CDP screencast (headless; immune to other windows / display sleep) |
| `lib/screen.js` | desktop-region recorder (`--screen`), keeps the display awake |
| `lib/phone.js` | adb input + scrcpy recorder; Pay gates, login/logout, carousel helpers |
| `lib/voice.js`, `tts/kokoro_tts.py` | offline Kokoro voice-over, synthesized before the take, cached |
| `lib/compose.js` | title/end cards (stay up as long as their narration), caption band, sped-up waits, side-by-side, narration mix |
| `lib/browser.js` | headless/headed Chromium with fake cursor, click ripples, highlight boxes (CSP bypassed) |
| `lib/paycards.js` | notification-cards dashboard UI + API helpers |
| `paycards-setup.js` | snapshot / end / publish / restore the 5 Live slots around a recording |
| `assets/` | demo images (480×480 promos, rejected-format/size/dimension samples) |
