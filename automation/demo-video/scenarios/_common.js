'use strict';
/** Shared beats for the subscription demos. `c` is the context built by run.js. */

const TITLE = 'Card subscription fees · Card panel';

/** Runs the billing engine on camera, then waits (sped up) until `until(state)` holds. */
async function engineRun(c, n, caption, sub, until, label) {
  await c.show('engine');
  c.rec.caption(caption, sub);
  await c.engine.runSweep(c.tabs.engine, c.rec, n);
  c.rec.fast(8);
  const s = await c.data.waitFor(c.users[0].uid, until, { timeout: 90000, label });
  c.rec.normal();
  await c.snap(`after engine run ${n}`);
  return s;
}

/** Opens the user's Subscription tab fresh and returns the page. */
async function subscriptionTab(c, uid = c.users[0].uid) {
  await c.show('panel');
  c.rec.fast(6);
  await c.panel.openUser(c.page, uid, 'subscription');
  c.rec.normal();
  return c.page;
}

async function transactionsTab(c, uid = c.users[0].uid) {
  await c.show('panel');
  c.rec.fast(6);
  await c.panel.openUser(c.page, uid, 'transactions');
  c.rec.normal();
  return c.page;
}

/** Highlights a Subscription Details field with its current value as the label. */
async function hlField(c, label, hold = 1800, scope) {
  const f = c.panel.field(c.page, label, scope);
  const v = (await f.locator('.value').innerText().catch(() => '')).trim();
  await c.b.highlight(c.page, f, `${label}: ${v}`, { hold });
  return v;
}

/** SQL helpers that keep the on-screen statements readable. */
const sql = {
  sub: (uid) => `-- The customer's subscription row\nSELECT id, user_id, next_billing_date, last_billing_date, current_billing_status\nFROM subscriptions\nWHERE user_id = '${uid}';`,
  cycles: (uid) => `-- Billing cycles the engine created for this customer\nSELECT id, status, amount, status_reason, cycle_date, collection_date\nFROM subscription_cycles\nWHERE user_id = '${uid}'\nORDER BY cycle_date;`,
};

module.exports = { TITLE, engineRun, subscriptionTab, transactionsTab, hlField, sql };
