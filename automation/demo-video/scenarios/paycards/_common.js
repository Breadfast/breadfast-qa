'use strict';
/** Shared beats for the Pay notification-cards demos. `c` is the context built by run-paycards.js. */

const TITLE = 'Pay Home Notification Cards · Dashboard';
const FOOTER = 'Breadfast Pay · Notification cards dashboard (testing)';
const DEMO = 'Demo ·'; // prefix of every card the demos create, so they are easy to find and clean up

/** Logs in off camera and opens the list. */
async function ready(c, tab) {
  await c.pc.gotoLogin(c.page);
  await c.pc.login(c.page, 'a', { typed: false });
  await c.pc.openList(c.page, tab);
}

const createBtn = (p) => p.locator('a, button').filter({ hasText: /^\s*Create card\s*$/ }).first();
const nameInput = (p) => p.locator('#filter-name');
const idInput = (p) => p.locator('#filter-id');
const searchBtn = (p) => p.getByRole('button', { name: /^\s*Search\s*$/ });
const filters = (p) => p.locator('form[role=search]');
const table = (p) => p.locator('table').first();
const headerRow = (p) => p.locator('thead tr').first();
const rows = (p) => p.locator('tbody tr');
const slotsBar = (p) => p.locator('app-slots-bar');
const noResults = (p) => p.getByText(/No results found/).first();
const pager = (p) => p.locator('app-list-pagination nav');

async function pickType(c, label) {
  const p = c.page;
  await c.b.click(p, p.locator('#filter-type'), { after: 600 });
  await c.b.click(p, p.getByRole('option', { name: new RegExp(`^\\s*${label}\\s*$`) }), { after: 500 });
}

async function search(c) {
  await c.b.click(c.page, searchBtn(c.page), { after: 300 });
  await c.page.waitForLoadState('networkidle').catch(() => {});
  await c.mac.sleep(1200);
}

/** The row-actions menu of a list row; returns the open menu panel. */
async function openRowMenu(c, row) {
  await c.b.click(c.page, row.locator('td').last().locator('button'), { after: 600 });
  return c.page.locator('.mat-mdc-menu-panel').last();
}

module.exports = { createBtn, TITLE, FOOTER, DEMO, ready, nameInput, idInput, searchBtn, filters, table, headerRow, rows, slotsBar, noResults, pager, pickType, search, openRowMenu };
