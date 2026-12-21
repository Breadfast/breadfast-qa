'use strict';
const { TITLE, engineRun, subscriptionTab, transactionsTab, hlField, sql } = require('./_common');

module.exports = {
  users: 1,
  needs: ['engine', 'dbeaver'],
  meta: {
    order: 1, title: TITLE, scenario: 'Due → Lapsed',
    stories: ['B10-59514 Subscription tab', 'B10-59507 Card Details & Transactions'],
    summary: 'A customer misses three monthly fees: Free Trial → Due 1/3 → 2/3 → 3/3, then the subscription lapses and the card is closed.',
    endTitle: 'Lapsed', endSummary: 'Three missed payments: status Lapsed, card closed, only Status and Total Missed Payments remain.',
  },

  async run(c) {
    const u = c.users[0]; const p = c.page;
    await c.snap('start');

    // 1 · Free Trial
    await transactionsTab(c);
    c.rec.caption('A new card user starts on Free Trial', `${u.m} · Card Details → Subscription status`);
    await hlField(c, 'Subscription status', 2600);
    await c.b.unhighlight(p);
    await c.panel.tab(p, 'Subscription');
    c.rec.caption('Subscription tab: details on the left, fee transactions on the right');
    await hlField(c, 'Status', 1600);
    await hlField(c, 'Next Billing Date', 1800);
    await hlField(c, 'Monthly Spend', 1800);
    await c.b.highlight(p, c.panel.subTx(p), 'No Transaction Yet!', { hold: 2200 });
    await c.b.unhighlight(p);

    // 2 · move the billing date two months back (DBeaver)
    await c.show('dbeaver');
    c.rec.caption('Simulate two months passing: move the billing date back in the database', `next_billing_date → ${c.D(-2)}`);
    await c.dbv.run(sql.sub(u.uid), { settle: 2800 });
    await c.dbv.run(`-- Billing anniversary two months ago, so two cycles are already overdue\nUPDATE subscriptions\nSET next_billing_date = '${c.D(-2)}'\nWHERE user_id = '${u.uid}';`, { settle: 2200 });
    await c.dbv.run(sql.sub(u.uid), { settle: 2800 });
    await c.snap('billing date moved back');

    // 3 · engine run 1 → Due 1/3
    await engineRun(c, 1, 'Billing engine run #1', 'Balance is below EGP 50, so the fee cannot be collected',
      (s) => s.sub.st === 'due' && s.cycles.length >= 1, 'Due 1/3');
    await subscriptionTab(c);
    c.rec.caption('Status Due · Missed Payments 1 of 3', 'Next Billing Date moves one month forward');
    await hlField(c, 'Status', 1500);
    await hlField(c, 'Missed Payments', 2000);
    await hlField(c, 'Next Billing Date', 1800);
    await hlField(c, 'Total Missed Payments', 1600);
    const row = c.panel.rows(c.panel.subTx(p)).first();
    c.rec.caption('The failed fee is listed as Declined, in red', 'Reference · Transaction Date · Billing Date · Amount · Status');
    await c.b.highlight(p, row, 'Declined fee · EGP 50', { hold: 2400 });
    await c.b.unhighlight(p);
    c.rec.caption('View opens the transaction details at the time of the charge', 'Available Balance · Previous Month\'s Spend · Decline Reason');
    await c.panel.viewRow(p, row);
    await c.b.highlight(p, row.locator('xpath=following-sibling::tr[1]'), 'Transaction Details', { hold: 3000 });
    await c.b.unhighlight(p);
    await c.b.click(p, row.getByRole('button', { name: /Close/ }), { after: 600 });

    c.rec.caption('Transactions tab: the fee shows as "Card Subscription Fee", Failed', 'Card Details → Subscription status: Due');
    await c.panel.tab(p, 'Transactions');
    await c.b.highlight(p, p.locator('tbody tr').filter({ hasText: 'Card Subscription Fee' }).first(), 'Card Subscription Fee · Failed', { hold: 2400 });
    await hlField(c, 'Subscription status', 2000, c.panel.cardDetails(p));
    await c.b.unhighlight(p);

    // 4 · engine run 2 → Due 2/3
    await engineRun(c, 2, 'Billing engine run #2: next anniversary, still no balance', 'The counter advances',
      (s) => s.cycles.filter((x) => x.status === 'due').length >= 2, 'Due 2/3');
    await subscriptionTab(c);
    c.rec.caption('Missed Payments 2 of 3', 'Two declined fees, one per billing cycle');
    await hlField(c, 'Missed Payments', 2200);
    await c.b.highlight(p, c.panel.subTx(p).locator('tbody'), 'Two declined fees', { hold: 2000 });
    await c.b.unhighlight(p);

    // 5 · engine run 3 → Due 3/3
    await engineRun(c, 3, 'Billing engine run #3: third missed month', 'Last chance before closure',
      (s) => s.cycles.filter((x) => x.status === 'due').length >= 3, 'Due 3/3');
    await subscriptionTab(c);
    c.rec.caption('Missed Payments 3 of 3, shown in red', 'The card will be closed at the next billing date if still unpaid');
    await hlField(c, 'Missed Payments', 2400);
    await hlField(c, 'Next Billing Date', 1800);
    await hlField(c, 'Total Missed Payments', 1600);
    await c.b.unhighlight(p);

    // 6 · align the dates so the closure deadline is today
    await c.show('dbeaver');
    c.rec.caption('Bring the closure deadline to today', `Cycles move one month back · next billing = ${c.D(0)}`);
    await c.dbv.run(sql.cycles(u.uid), { settle: 2800 });
    await c.dbv.run(`-- The three missed months end before today\nUPDATE subscription_cycles\nSET cycle_date = DATE_SUB(cycle_date, INTERVAL 1 MONTH)\nWHERE user_id = '${u.uid}';`, { settle: 2000 });
    await c.dbv.run(`-- Today is the closure deadline\nUPDATE subscriptions\nSET next_billing_date = '${c.D(0)}', last_billing_date = '${c.D(-1)}'\nWHERE user_id = '${u.uid}';`, { settle: 2000 });
    await c.dbv.run(sql.cycles(u.uid), { settle: 2800 });
    await c.snap('dates aligned');

    // 7 · engine run 4 → Lapsed + card closed
    await engineRun(c, 4, 'Billing engine run #4: still Due 3/3 at the deadline', 'The subscription lapses and the card is closed',
      (s) => s.sub.st === 'lapsed', 'Lapsed');
    await subscriptionTab(c);
    c.rec.caption('Status Lapsed · the card is Closed', 'Only Status and Total Missed Payments are shown');
    await c.b.highlight(p, p.getByText(/^\s*Closed\s*$/).first(), 'Card closed', { hold: 2000 });
    await hlField(c, 'Status', 1800);
    await hlField(c, 'Total Missed Payments', 2000);
    await c.b.unhighlight(p);
    await c.panel.tab(p, 'Transactions');
    c.rec.caption('Card Details → Subscription status: Lapsed');
    await hlField(c, 'Subscription status', 2600, c.panel.cardDetails(p));
    await c.b.unhighlight(p);
    c.rec.clear();
    await c.snap('end');
  },
};
