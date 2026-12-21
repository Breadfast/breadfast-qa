'use strict';
/** B10-62000 — End a Live card: offered on Live only, confirm dialog (Cancel / End now), card leaves the app, moves to Ended, slot frees. */
const k = require('./_common');

const TARGET = `${k.DEMO} Card payments delayed`;

module.exports = {
  phone: true,
  meta: {
    order: 7, title: k.TITLE, footer: k.FOOTER,
    scenario: 'End a live card',
    stories: ['B10-62000 End notification card'],
    summary: 'Stop a live card early: it disappears from the app on the next Pay home load, moves to Ended with the time it was ended, and frees its slot.',
    endTitle: 'End a live card',
    endSummary: 'End now is offered on Live cards only. After confirming, the card is gone from Pay home, listed as Ended, and the slot is free again.',
    intro: 'This demo ends a live card early. The dashboard is on the left and the Breadfast app on the right, so we can see the card leave the app.',
    outro: 'That is ending a card. Only live cards can be ended, the card leaves the app on the next load, and its slot is free again.',
  },

  narration: {
    start: 'Five cards are live. The Live tab is full, and the app shows all five in the Updates section on Pay home, starting with the outage card.',
    offered: 'A live card offers End now in its actions menu.',
    notOffered: 'Scheduled, draft and ended cards do not. Scheduled and draft cards can be deleted instead, and an ended card is already over.',
    ask: 'End now asks: Are you sure you want to end this card now? Cancel closes the dialog, and the card stays live, on the dashboard and in the app.',
    confirm: 'This time I confirm with End now.',
    slot: 'The card leaves the Live tab, and the counter drops to four of five. Its slot is free for another card.',
    ended: 'On the Ended tab, its end is now the moment it was ended, not the original end date.',
    app: 'In the app, the next Pay home load drops the card. I pull to refresh.',
    appDone: 'The outage card is gone, and Updates now starts with the announcement card. The other live cards stay.',
  },

  async prepare(c) {
    c.target = (await c.api.findAll(TARGET)).find((x) => x.name === TARGET && x.status === 'live');
    if (!c.target) throw new Error('no live target card — run paycards-setup.js demo-live');
    await c.phone.openPay();
    await k.ready(c, 'Live');
  },

  async run(c) {
    const { page: p, b, pc, phone } = c;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2200, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const menuFor = async (row) => { const m = await k.openRowMenu(c, row); await sleep(300); return m; };

    // 1 · starting point
    await c.beat('start', '5 cards are live: on the dashboard and in the app\'s Updates section', 'Outage card first: "Card payments delayed"');
    await hl(k.slotsBar(p).locator('.text'), (await k.slotsBar(p).locator('h2').innerText()).trim(), 2600);
    await phone.swipe(300, 1370, 900, 1370, 300, 600); // make sure the carousel shows its first card
    await sleep(1500);

    // 2 · where End is offered
    await c.beat('offered', 'End now is offered on Live cards');
    const row = pc.row(p, c.target.id);
    let m = await menuFor(row);
    await hl(m, 'View · End now', 2200);
    await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(400);
    await c.beat('notOffered', 'Scheduled, Draft and Ended cards have no End option');
    await pc.listTab(p, 'Scheduled');
    m = await menuFor(k.rows(p).first());
    await hl(m, 'Scheduled: no End now', 2000);
    await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(300);
    await pc.listTab(p, 'All');
    m = await menuFor(k.rows(p).filter({ has: p.locator('td').nth(5).filter({ hasText: /^\s*Draft\s*$/ }) }).first());
    await hl(m, 'Draft: no End now', 2000);
    await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(300);
    await pc.listTab(p, 'Ended');
    m = await menuFor(k.rows(p).first());
    await hl(m, 'Ended: no End now', 2000);
    await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(300);

    // 3 · cancel
    await pc.listTab(p, 'Live');
    await c.beat('ask', 'End now asks for confirmation', 'Cancel keeps the card live');
    m = await menuFor(pc.row(p, c.target.id));
    await b.click(p, m.getByRole('menuitem', { name: /End now/ }), { after: 800 });
    const dlg = p.locator('[role=dialog]').last();
    await hl(dlg, (await dlg.innerText()).split('\n')[0].trim(), 2600);
    await b.click(p, dlg.getByRole('button', { name: /Cancel/ }), { after: 800 });
    await hl(pc.row(p, c.target.id), 'Still Live', 1600);
    await b.unhighlight(p);

    // 4 · end now
    await c.beat('confirm', 'Confirm End now');
    m = await menuFor(pc.row(p, c.target.id));
    await b.click(p, m.getByRole('menuitem', { name: /End now/ }), { after: 800 });
    const endedAt = new Date();
    await b.click(p, p.locator('[role=dialog]').last().getByRole('button', { name: /End now/ }), { after: 1500 });
    await p.waitForLoadState('networkidle').catch(() => {});
    await b.ensureDemo(p);
    await c.beat('slot', 'The slot frees up', 'One fewer live card');
    await hl(k.slotsBar(p).locator('.text'), (await k.slotsBar(p).locator('h2').innerText()).trim(), 2600);
    await hl(k.slotsBar(p).locator('.segments'), 'One segment empty', 1800, { below: true });
    await b.unhighlight(p);

    await c.beat('ended', 'It moves to the Ended tab', 'Ended = the time it was ended, not the original end date');
    await pc.listTab(p, 'Ended');
    const er = pc.row(p, c.target.id);
    await hl(er.locator('td').nth(4), `Ended ${endedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}`, 2600);
    await b.unhighlight(p);

    // 5 · app
    await c.beat('app', 'Next Pay home load: the card is gone from the app', 'Pull to refresh');
    await phone.refresh();
    await sleep(2500);
    await c.beat('appDone', 'Updates now starts with the Announcement card', 'The ended Outage card no longer shows');
    await sleep(2000);
    await c.voiceDone();
    c.rec.clear();
  },

  /** Put a live Outage card back so the other demos still have 5 live cards. */
  async cleanup(c) {
    const body = c.pc.cardBody({ name: TARGET, type: 'outage', start: (() => { const d = new Date(Date.now() + 120000); d.setUTCSeconds(0, 0); return d.toISOString().replace(/\.\d+Z$/, 'Z'); })(), end: c.pc.cairo(c.pc.day(10), '23:00'), button: { enabled: false, name_en: null, name_ar: null, deeplink: null } });
    const r = await c.api.create(body);
    c.note('republished outage', { status: r.status, id: r.json?.id });
  },
};
