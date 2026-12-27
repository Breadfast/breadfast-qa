# automation/config — credentials & environment config

Shared config used across **all** stories.

## Files
| File | Committed? | Purpose |
|------|-----------|---------|
| `credentials.js` | ✅ yes (no secrets) | Loader. Resolves each value from **env var → `credentials.local.js` → helpful error**. |
| `credentials.local.example.js` | ✅ yes | Template. Copy it and fill in your own values. |
| `credentials.local.js` | ❌ **gitignored** | Your real secrets on this machine. Never commit/share. |
| `figma.js` | ✅ yes | Figma REST token (env `FIGMA_API_TOKEN` or fallback). |
| `environments/cardServiceConfigs_testing.js` | ✅ yes | Card Portal base URL + agent login. |

## Setup (new colleague)
```bash
cp automation/config/credentials.local.example.js automation/config/credentials.local.js
# then edit credentials.local.js with YOUR OWN:
#  - argusApiKey               (argus.breadfast.app > Account settings > API keys; shown once)
#  - browserstackEmail + browserstackPassword
```
Or set environment variables instead (preferred on CI / shared machines):
`ARGUS_API_KEY`, `BROWSERSTACK_EMAIL`, `BROWSERSTACK_PASSWORD`
(optional: `BS_TM_USERNAME`, `BS_TM_API_TOKEN`). Argus usage: [automation/argus/](../argus/README.md).
Env vars win over `credentials.local.js`. Check the Argus key with `npm run tracker -- whoami`
([automation/tracker/](../tracker/README.md)); Jira email/token are no longer needed.

## Usage
```js
const creds = require('./automation/config/credentials'); // adjust relative path

// Argus REST (the tracker since 27 Dec 2026): personal key in the x-api-key header.
const me = await (await fetch(`${creds.argus.apiBase}/me`, { headers: creds.argus.headers() })).json();
// me.authenticated is the only proof the key works: /me answers 200 even for a bad key.

// Jira is retired: creds.jira.email() / apiToken() / authHeader() throw (code JIRA_RETIRED).
// Jira history is in JIRA-ARCHIVE-20261227/ and in each imported Argus item's Jira block.

// BrowserStack UI login (Playwright-driven Test Management CSV import):
await page.fill('#email', creds.browserstack.email());
await page.fill('#password', creds.browserstack.password());
```
A missing credential throws a clear message telling you exactly which env var / local key to set.

## Rule: a secret never has a literal fallback

`process.env.X || '<the real value>'` puts the value in git history for good. That is how the card
DB and SSH passwords leaked (`helpers/CardConfig.js`, removed 2026-11-24). Resolve every secret
**env → `credentials.local.js` → error**, lazily (a getter), so requiring a module never needs the
secret, only using it does. `credentials.js → cardDb.config()` and
`environments/cardServiceConfigs_testing.js → adminPassword` are the reference implementations.

Two guards enforce this:
- `npm test` runs `scripts/secret-scan.mjs` over every tracked and new file (values are never printed).
- `npm run hooks:install` once per clone enables `.githooks/pre-commit`, which scans staged files.

A genuine test fixture goes in `scripts/secret-scan.allow.json` (file + line hash + reason).
