'use strict';
/** Card panel (card-panel-testing) screens used by the subscription demos. */
const b = require('./browser');
const { PANEL, k } = require('./data');
const { sleep } = require('./macos');

async function login(page) {
  await page.goto(PANEL + '/#/pages/login'); // a cold load of #/dashboard while logged out renders blank
  const form = page.locator('input[placeholder="Username Name"]');
  const home = page.getByText('Welcome to BPay Card');
  await Promise.race([form.waitFor({ timeout: 30000 }), home.waitFor({ timeout: 30000 })]);
  if (!(await form.isVisible())) return;
  await page.fill('input[placeholder="Username Name"]', k.adminUserName);
  await page.fill('input[type="password"]', k.adminPassword);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/#/dashboard', { timeout: 30000 });
}

/** Opens a card user on a tab ('transactions' | 'subscription' | 'documents'), forcing a fresh fetch. */
async function openUser(page, uid, tab = 'transactions') {
  const url = `${PANEL}/#/walletUsers/view-user/${uid}/${tab}`;
  if (page.url() === url) await page.reload(); else { await page.goto(url); await page.reload(); }
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.locator('mat-card').first().waitFor({ timeout: 30000 });
  await sleep(1500);
  await b.ensureDemo(page);
}

/** Clicks a user-page tab by its visible name (cursor moves to it). */
async function tab(page, name) {
  await b.click(page, page.locator('.mat-tab-link, a[mat-tab-link], [role=tab]').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first(), { after: 300 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await sleep(1800);
}

/** The value element of a labelled data point (e.g. "Status", "Next Billing Date", "Subscription status"). */
function field(page, label, scope) {
  return (scope || page).locator('app-bf-data-point .data-point').filter({ has: page.locator('p.label', { hasText: new RegExp(`^\\s*${label}\\s*$`) }) }).first();
}
const card = (page, title) => page.locator('mat-card').filter({ has: page.locator(`h2:text-is("${title}"), mat-card-title:text-is("${title}")`) }).first();

const subDetails = (page) => card(page, 'Subscription Details');
const subTx = (page) => card(page, 'Subscription Transactions');
const cardDetails = (page) => card(page, 'Card Details');
const rows = (scope) => scope.locator('tbody tr').filter({ hasNot: scope.page().locator('td[colspan]') });

/** Picks an option in an app-bf-autocomplete filter (Transactions tab: Type / Status). */
async function autocomplete(page, label, option) {
  const box = page.locator(`app-bf-autocomplete[label="${label}"] input`).first();
  await b.click(page, box, { after: 300 });
  await box.fill('');
  await box.pressSequentially(option.slice(0, 8), { delay: 70 });
  await sleep(700);
  await b.click(page, page.locator('mat-option').filter({ hasText: option }).first(), { after: 400 });
}

async function search(page, scope) {
  await b.click(page, (scope || page).getByRole('button', { name: /^\s*Search\s*$/ }).first(), { after: 300 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await sleep(1800);
}

/** Expands the Transaction Details of a table row (View → Close) and returns the row. */
async function viewRow(page, row) {
  await b.click(page, row.getByRole('button', { name: /View/ }), { after: 900 });
  return row;
}

/** Card actions menu (… next to Balance) → item. */
async function cardMenu(page, item) {
  await b.click(page, page.locator('button:has-text("more_horiz")').first(), { after: 600 });
  await b.click(page, page.getByRole('menuitem', { name: item }), { after: 900 });
}

module.exports = { login, openUser, tab, field, card, subDetails, subTx, cardDetails, rows, autocomplete, search, viewRow, cardMenu };
