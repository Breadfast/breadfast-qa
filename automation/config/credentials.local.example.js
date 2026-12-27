'use strict';

/**
 * TEMPLATE — copy this file to `credentials.local.js` and fill in YOUR OWN credentials.
 *
 *   cp automation/config/credentials.local.example.js automation/config/credentials.local.js
 *
 * `credentials.local.js` is gitignored — never commit real secrets. Prefer environment
 * variables on CI/shared machines; this file is the local-dev convenience fallback.
 */
module.exports = {
  // YOUR QA TEAM — the id of a file in teams/ (e.g. 'card-core', 'payment'). It decides the Jira
  // project, the squad/components on bugs and the BrowserStack project. Nothing works until it is
  // set; no team's values are used by default. New team? See teams/README.md. Env QA_TEAM overrides.
  team: 'TODO',

  // Jira (Atlassian Cloud) — for REST calls the MCP can't do (e.g. attachments).
  jiraEmail:    'you@breadfast.com',
  jiraApiToken: 'ATATT...your-jira-api-token',   // id.atlassian.com > Security > API tokens

  // Argus — personal API key for the REST API (attaching bug evidence from disk:
  // automation/argus/attach_files.js). argus.breadfast.app > Account settings > API keys
  // (/account/api-keys). Shown once; it carries your own permissions. Env ARGUS_API_KEY wins.
  // argusApiKey: 'your-argus-api-key',

  // BrowserStack — UI login used to drive the Test Management CSV import via Playwright.
  browserstackEmail:    'you@breadfast.com',
  browserstackPassword: 'your-browserstack-password',

  // BrowserStack App/Automate hub credentials (bs_helper.js, browserstack-node-sdk).
  // BrowserStack > Account > Settings > Authentication & Security.
  browserstackUsername:  'your-browserstack-username',
  browserstackAccessKey: 'your-browserstack-access-key',

  // Optional: BrowserStack Test Management REST token (if you use the API path).
  // bsTmUsername: 'you@breadfast.com',
  // bsTmApiToken: 'your-tm-api-token',

  // Optional: Figma personal access token — METADATA only (design export goes through the
  // browser-native PNG channel). Figma > Settings > Security > Personal access tokens.
  // figmaApiToken: 'figd_...your-figma-token',

  // ── Card squad only (team 'card-core'). Other teams leave these out. ──────────────────────
  // Optional: card-panel admin password (else read from the Java framework's
  // cardServiceConfigs_testing.properties). Ask the card squad.
  // cardPanelAdminPassword: '...',

  // Live card-service DB (cards_hades_testing) over the VPN: SSH tunnel host + MySQL account.
  // REQUIRED for card-user teardown / KYC / audit helpers and the card sandbox — there is no
  // built-in default any more (the old one was a committed password). Env alternatives:
  // CARD_DB_HOST/USER/PASSWORD, CARD_DB_SSH_HOST/USER/PASSWORD (older BF_CARD_* names also work).
  // cardDbSshHost: 'ssh-host', cardDbSshUser: 'your-ssh-user', cardDbSshPassword: '...',
  // cardDbHost: 'db-host', cardDbUser: 'your-db-user', cardDbPassword: '...',

  // Card-service test cron trigger: Authorization JWT + x-auth-token (ask the card squad).
  // cardCronAuthorization: '...', cardCronToken: '...',

  // Pay notification-cards dashboard (pay-banners, PRD B10-61975). The UI sits behind Google IAP.
  // Staff admin login (ask the card squad):
  // payBannersUrl: 'https://pay-banners-testing.breadfast.tech',
  // payBannersUsername: 'admin', payBannersPassword: '...',
  // payBannersDbHost: '10.54.224.3', payBannersDbName: 'pay_banners',   // via the framework bastion, MySQL user testingTeam
  // Shared automation accounts (A = cards:manage, B = second user, C = 120 s token lifetime):
  // payBannersAutoAUsername: 'qa_auto_paycards_a', payBannersAutoAPassword: '...',
  // payBannersAutoBUsername: 'qa_auto_paycards_b', payBannersAutoBPassword: '...',
  // payBannersAutoCUsername: 'qa_auto_paycards_c', payBannersAutoCPassword: '...',
  // The Java framework reads the same accounts from cardServiceConfigs_testing.properties (payBanners* keys).
};
