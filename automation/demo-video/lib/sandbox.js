'use strict';
/**
 * BF Payment Sandbox (payment-sandbox-testing) "Advice message" dialog, driven on camera.
 * An approved advice is forwarded to card-panel-testing and becomes a real card transaction.
 * Needs the Google session in the demo browser profile (sign in once at /auth/signin).
 */
const b = require('./browser');
const { sleep } = require('./macos');

const URL = 'https://payment-sandbox-testing.breadfast.tech/';
const TYPE_LABEL = { INSTAPAY: 'InstaPay (23)', POS_PURCHASE: 'POS Purchase (28)', ECOMMERCE_PURCHASE: 'E-commerce Purchase (25)' };

async function open(ctx) {
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForLoadState('networkidle').catch(() => {});
  if (page.url().includes('/auth/')) throw new Error('payment sandbox session expired — sign in at ' + URL + 'auth/signin in the demo browser');
  await b.ensureDemo(page);
  return page;
}

/** A labelled field inside the advice dialog (labels are upper-case captions above the inputs). */
function input(dlg, label) {
  return dlg.locator(`xpath=.//*[normalize-space(translate(text(),'abcdefghijklmnopqrstuvwxyz','ABCDEFGHIJKLMNOPQRSTUVWXYZ'))="${label.toUpperCase()}"]/following::*[self::input or self::select][1]`).first();
}

/**
 * Sends one advice through the UI: Advice message → card id, type, amount → Send advice.
 * Returns the text of the dialog's log line so the caller can assert "OK".
 */
async function sendAdvice(page, { cardId, type, amount }) {
  await page.bringToFront();
  await b.click(page, page.getByRole('button', { name: /Advice message/ }).first(), { after: 900 });
  const dlg = page.locator('[role=dialog], dialog, .modal').filter({ hasText: 'Send advice' }).first();
  await b.type(page, input(dlg, 'Card ID'), cardId);
  const sel = input(dlg, 'Transaction type');
  await b.click(page, sel, { after: 300 });
  await sel.selectOption({ label: TYPE_LABEL[type] || type });
  await sleep(600);
  await b.type(page, input(dlg, 'Amount (EGP)'), amount);
  await b.highlight(page, dlg.getByRole('button', { name: /^Send advice$/ }), `${TYPE_LABEL[type] || type} · EGP ${amount}`, { hold: 1200 });
  await b.unhighlight(page);
  await b.click(page, dlg.getByRole('button', { name: /^Send advice$/ }), { after: 2500 });
  const log = await dlg.getByText(/Logs/).first().innerText().catch(() => '');
  return log;
}

async function closeDialog(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(400);
}

module.exports = { open, sendAdvice, closeDialog, URL };
