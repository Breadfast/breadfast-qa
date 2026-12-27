'use strict';
/**
 * BF Payment Sandbox (payment-sandbox-testing) "Advice message" dialog, driven on camera.
 * An approved advice is forwarded to card-panel-testing and becomes a REAL card transaction for that card's user
 * (balance, transactions and subscription spend all move) plus a real push.
 * Needs the Google session in the demo browser profile: /auth/signin → "Continue with Google" (the account chooser
 * picks the signed-in @breadfast.com account). Layout (v7.8.0): Orders view → provider picker "MDP" (view-only, client
 * side) → "Advice message" (#mdpAdviceOpen) → #mdpAdv_cardId / #mdpAdv_type / #mdpAdv_amount → "Send advice".
 * Never touch "Reset all", "Fault injection" or the provider settings: they are shared by every tester.
 */
const b = require('./browser');
const { sleep } = require('./macos');

const URL = 'https://payment-sandbox-testing.breadfast.tech/';

/** Opens the sandbox on `page` (or a new page in ctx) at the MDP transactions view. */
async function open(ctxOrPage) {
  const page = ctxOrPage.goto ? ctxOrPage : await ctxOrPage.newPage();
  await page.goto(URL);
  await page.waitForLoadState('networkidle').catch(() => {});
  if (page.url().includes('/auth/')) {
    await page.getByText('Continue with Google').click();
    await page.waitForTimeout(4000);
    const acct = page.locator('[data-identifier$="@breadfast.com"], [data-email$="@breadfast.com"]').first();
    if (await acct.count()) { await acct.click(); await page.waitForTimeout(5000); }
    await page.waitForLoadState('networkidle').catch(() => {});
    if (page.url().includes('/auth/') || /accounts\.google/.test(page.url())) throw new Error('payment sandbox: Google sign-in needed in the demo profile');
  }
  await page.evaluate(() => { // the operator's name in the header is not part of the demo ("Welcome, <b>name</b>": hide the whole block, and keep hiding it on re-render)
    const hide = () => {
      for (const el of document.querySelectorAll('body *')) {
        const t = el.textContent.trim();
        if (!/^Welcome,/.test(t) || t.length > 80) continue;
        if ([...el.children].some((ch) => /^Welcome,/.test(ch.textContent.trim()))) continue; // deepest match only
        el.style.visibility = 'hidden';
      }
    };
    hide(); if (!window.__hideWelcome) window.__hideWelcome = setInterval(hide, 300);
  }).catch(() => {});
  await page.getByRole('button', { name: /^Orders$/ }).click();
  await page.locator('select#providerView').selectOption('mdp');
  await sleep(600);
  await b.ensureDemo(page);
  return page;
}

/**
 * Sends one approved advice through the UI (cursor + typing on camera). type: the option value, e.g. POS_PURCHASE.
 * Returns the dialog's log text.
 */
async function sendAdvice(page, { cardId, type = 'POS_PURCHASE', amount }, { onFilled } = {}) {
  await b.click(page, page.locator('#mdpAdviceOpen'), { after: 900 });
  const dlg = page.locator('dialog[open], [role=dialog]').filter({ hasText: 'Send advice' }).first();
  await b.type(page, page.locator('#mdpAdv_cardId'), cardId, { delay: 45 });
  await page.locator('#mdpAdv_type').selectOption(type);
  await b.type(page, page.locator('#mdpAdv_amount'), String(amount), { delay: 90 });
  if (onFilled) await onFilled(dlg);
  await b.click(page, dlg.getByRole('button', { name: /^Send advice$/ }), { after: 2500 });
  const logs = dlg.locator('details, summary').filter({ hasText: /Logs/ }).first();
  return (await logs.innerText().catch(() => '')).trim();
}

async function closeDialog(page) {
  const x = page.locator('dialog[open] button[aria-label=Close], dialog[open] .close, dialog[open] button:has-text("✕")').first();
  if (await x.count()) await x.click().catch(() => {}); else await page.keyboard.press('Escape').catch(() => {});
  await sleep(400);
}

module.exports = { open, sendAdvice, closeDialog, URL };
