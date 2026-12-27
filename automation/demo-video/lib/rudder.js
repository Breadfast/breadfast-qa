'use strict';
/**
 * Rudder Control (testing: rudder.breadfast.tech) — the live event Debugger of the Android TESTING source, for showing an
 * app event on camera. The testing app's events reach rudder.breadfast.TECH (not .com, whose testing source stays empty).
 * Needs the operator's Google sign-in in the demo profile (rudder.breadfast.tech/admin/login).
 * Never record Users / Sources lists (colleagues' emails, write keys): open the source's Debugger directly.
 */
const b = require('./browser');
const { sleep } = require('./macos');

const BASE = 'https://rudder.breadfast.tech';
const ANDROID_TESTING = '/admin/sources/y4T7699BB-QgxHoid0bVi'; // "Breadtfast-Android-Testing"

/** Blanks the signed-in admin's email in the header (the operator's identity is not part of the demo). */
async function hideIdentity(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('header *, nav *')) if (el.children.length === 0 && /@breadfast\.com/.test(el.textContent)) el.textContent = '';
  }).catch(() => {});
}

/** Opens the Debugger tab and makes sure a debugging session is running. */
async function openDebugger(page) {
  await page.goto(BASE + ANDROID_TESTING);
  await page.waitForLoadState('networkidle').catch(() => {});
  if (/\/login/.test(page.url())) throw new Error('rudder.breadfast.tech: Google sign-in needed in the demo profile');
  await page.getByText('Debugger', { exact: true }).first().click();
  await sleep(1200);
  await hideIdentity(page);
  await page.evaluate(() => { // mask the request IP in any payload the moment it renders
    const mask = () => { for (const pre of document.querySelectorAll('pre')) { const w = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const v = n.nodeValue.replace(/("request_ip"\s*:\s*")[^"•]+(")/g, '$1•••.•••.•••.•••$2'); if (v !== n.nodeValue) n.nodeValue = v; } } };
    if (!window.__maskIp) { window.__maskIp = new MutationObserver(mask); window.__maskIp.observe(document.body, { childList: true, subtree: true, characterData: true }); }
    mask();
  }).catch(() => {});
  await b.ensureDemo(page);
  const start = page.getByRole('button', { name: /Start debugging/ });
  if (await start.count()) await b.click(page, start, { after: 1200 });
  return page;
}

/** Filters the feed by event name and waits for the newest matching row; returns that row. */
async function waitForEvent(page, name, { timeout = 90000 } = {}) {
  const search = page.locator('input[placeholder^="Search events"]');
  await b.type(page, search, name, { delay: 35 });
  const row = page.locator('li button').filter({ hasText: name }).first();
  await row.waitFor({ timeout });
  await sleep(800);
  return row;
}

/** Opens a row's payload and wraps its "properties" block in a span so it can be highlighted; returns that span. */
async function properties(page, row) {
  await b.click(page, row, { after: 1200 });
  await page.evaluate(() => {
    const pre = document.querySelector('pre');
    if (!pre || pre.querySelector('#__props')) return;
    // the request IP is the operator's network: mask it before anything is on camera
    const t = pre.textContent.replace(/("request_ip"\s*:\s*")[^"]*(")/g, '$1•••.•••.•••.•••$2'); const i = t.indexOf('"properties"');
    if (i < 0) { pre.textContent = t; return; }
    const j = t.indexOf('}', i) + 1;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    pre.innerHTML = esc(t.slice(0, i)) + '<span id="__props" style="display:inline-block">' + esc(t.slice(i, j)) + '</span>' + esc(t.slice(j));
  });
  const span = page.locator('#__props');
  await span.scrollIntoViewIfNeeded().catch(() => {});
  return span;
}

module.exports = { BASE, openDebugger, waitForEvent, properties, hideIdentity };
