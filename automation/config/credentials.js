'use strict';

/**
 * Shared credential loader for the QA Companion (used across all stories).
 *
 * Resolution order for every value:
 *   1. Environment variable   (best for CI / shared machines)
 *   2. credentials.local.js   (gitignored — each person keeps their OWN copy)
 *   3. a helpful error        (tells you exactly what to set)
 *
 * This file contains NO secrets and is safe to commit.
 * A colleague who clones the repo runs:
 *   cp automation/config/credentials.local.example.js automation/config/credentials.local.js
 * then fills in their own Argus API key + BrowserStack login.
 */

let local = {};
try { local = require('./credentials.local'); } catch (_) { /* no local overrides — env vars only */ }

/** First non-empty env var among `envKeys` (a name or a list of aliases), else the local key. */
const pick = (envKeys, localKey) => {
  for (const k of [].concat(envKeys)) {
    if (process.env[k] != null && process.env[k] !== '') return process.env[k];
  }
  return local[localKey];
};

const required = (val, label, hint) => {
  if (!val) throw new Error(`Missing credential: ${label}.\n  -> ${hint}`);
  return val;
};

/** The error every Jira accessor throws since the 27 Dec 2026 cutover (D4). */
const jiraRetired = () => Object.assign(new Error('Jira is retired (27 Dec 2026): the tracker is Argus. '
  + 'Use the Argus workflow (automation/argus/, npm run argus-attach). Jira history: JIRA-ARCHIVE-20261227/.'), { code: 'JIRA_RETIRED' });

module.exports = {
  // RETIRED 27 Dec 2026 (D4): no active workflow may call Jira. The accessors that would build a request
  // throw instead of returning a token, so a leftover Jira call fails loudly rather than reaching Jira.
  // Jira history is read from JIRA-ARCHIVE-20261227/ and from Argus's Jira blocks, never from Jira.
  // baseUrl stays only to print links to historical tickets; it is never used for a request.
  jira: {
    retired: true,
    baseUrl: 'https://breadfast.atlassian.net',
    email() { throw jiraRetired(); },
    apiToken() { throw jiraRetired(); },
    authHeader() { throw jiraRetired(); },
  },

  // Argus, the tracker that took over from Jira for new bugs (2026-12-23). Its REST API lives on
  // argus-api.breadfast.app; the web app on argus.breadfast.app sits behind Google IAP and is not
  // usable from a script. Auth = a PERSONAL API key in the `x-api-key` header, with its owner's
  // permissions. API reference: <apiBase>/docs (OpenAPI JSON at <apiBase>/docs/json).
  argus: {
    apiBase: pick('ARGUS_API_BASE', 'argusApiBase') || 'https://argus-api.breadfast.app',
    webBase: pick('ARGUS_WEB_BASE', 'argusWebBase') || 'https://argus.breadfast.app',
    apiKey() { return required(pick('ARGUS_API_KEY', 'argusApiKey'), 'Argus API key',
      'Create a personal key at https://argus.breadfast.app/account/api-keys (it is shown once), then set env ARGUS_API_KEY or argusApiKey in credentials.local.js'); },
    headers() { return { 'x-api-key': this.apiKey() }; },
  },

  browserstack: {
    // Test Management REST token (NOT the App Automate access key — that 401s on the TM API).
    tmUsername() { return pick('BS_TM_USERNAME', 'bsTmUsername') || pick('BROWSERSTACK_USERNAME', 'browserstackUsername'); },
    tmApiToken() { return pick('BS_TM_API_TOKEN', 'bsTmApiToken'); },
    // UI login — used to drive the Test Management CSV import via Playwright (TM REST import is SSO-gated).
    email()    { return required(pick('BROWSERSTACK_EMAIL', 'browserstackEmail'), 'BrowserStack login email',
      'Set env BROWSERSTACK_EMAIL or browserstackEmail in credentials.local.js'); },
    password() { return required(pick('BROWSERSTACK_PASSWORD', 'browserstackPassword'), 'BrowserStack login password',
      'Set env BROWSERSTACK_PASSWORD or browserstackPassword in credentials.local.js'); },
  },

  // Live card-service DB (cards_hades_testing): SSH tunnel through a VPN-routed host, then MySQL.
  // Not the bastion copy in config_testing.properties — that one is a stale snapshot.
  // Returns a DbHelper config: new DbHelper(credentials.cardDb.config()).
  // This is the ONLY resolver for the card DB (helpers/CardConfig.js delegates here). No value has a
  // literal fallback: this file is tracked by git. The BF_CARD_* env names are the older aliases
  // CardConfig.js used to read, kept so existing shells keep working.
  cardDb: {
    config(database = pick(['CARD_DB_NAME', 'BF_CARD_DB_NAME'], 'cardDbName') || 'cards_hades_testing') {
      const hint = (k, e) => `Set env ${e} or ${k} in credentials.local.js (ask the card squad for the live card-service DB access)`;
      return {
        db: {
          host: required(pick(['CARD_DB_HOST', 'BF_CARD_DB_HOST'], 'cardDbHost'), 'card DB host', hint('cardDbHost', 'CARD_DB_HOST')),
          port: Number(pick(['CARD_DB_PORT', 'BF_CARD_DB_PORT'], 'cardDbPort') || 3306),
          user: required(pick(['CARD_DB_USER', 'BF_CARD_DB_USER'], 'cardDbUser'), 'card DB user', hint('cardDbUser', 'CARD_DB_USER')),
          password: required(pick(['CARD_DB_PASSWORD', 'BF_CARD_DB_PASS'], 'cardDbPassword'), 'card DB password', hint('cardDbPassword', 'CARD_DB_PASSWORD')),
          database,
        },
        ssh: {
          required: true,
          host: required(pick(['CARD_DB_SSH_HOST', 'BF_CARD_SSH_HOST'], 'cardDbSshHost'), 'card DB SSH host', hint('cardDbSshHost', 'CARD_DB_SSH_HOST')),
          port: Number(pick(['CARD_DB_SSH_PORT', 'BF_CARD_SSH_PORT'], 'cardDbSshPort') || 22),
          username: required(pick(['CARD_DB_SSH_USER', 'BF_CARD_SSH_USER'], 'cardDbSshUser'), 'card DB SSH user', hint('cardDbSshUser', 'CARD_DB_SSH_USER')),
          password: required(pick(['CARD_DB_SSH_PASSWORD', 'BF_CARD_SSH_PASS'], 'cardDbSshPassword'), 'card DB SSH password', hint('cardDbSshPassword', 'CARD_DB_SSH_PASSWORD')),
          readyTimeout: 15000,
        },
      };
    },
  },

  // Repository grants for team onboarding / repo discovery. PER PERSON — never committed: which local clone
  // to read and whether this tester authorized reading it. Shape in credentials.local.js:
  //   repos: { '<id from teams/<team>/repos.json>': { path: '/abs/clone', granted: true, grantedAt: 'YYYY-MM-DD' } }
  // A repo that exists on disk but is not granted here is NEVER read.
  // env QA_REPO_GRANTS (the same object as JSON) overrides the file — for CI and tests.
  repos() {
    if (process.env.QA_REPO_GRANTS) {
      try { return JSON.parse(process.env.QA_REPO_GRANTS); } catch (_) { throw new Error('QA_REPO_GRANTS is not valid JSON'); }
    }
    return (local && typeof local.repos === 'object' && local.repos) || {};
  },

  // Card-service test cron trigger: GET <cardServicesBaseURL>/api/v1/web/test?cronJobType=<type>
  // (e.g. subscriptionBillingSweep). It runs the job for every eligible record on testing, not one user.
  cardCron: {
    headers() {
      const hint = k => `Set ${k} in credentials.local.js (ask the card squad for the test cron trigger)`;
      return {
        Authorization: required(pick('CARD_CRON_AUTHORIZATION', 'cardCronAuthorization'), 'card cron Authorization', hint('cardCronAuthorization')),
        'x-auth-token': required(pick('CARD_CRON_TOKEN', 'cardCronToken'), 'card cron x-auth-token', hint('cardCronToken')),
      };
    },
  },
};
