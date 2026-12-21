'use strict';
/**
 * B10-61995 — listing, main flows with narration: page anatomy (#1) · All + Status (#2) · Live tab + counter (#3, #8/9)
 * · Scheduled (#4) · Ended Started/Ended (#5) · Draft only in All (#6) · type labels (#7) · Name / partial name / ID / Type
 * filters on Search (#12–#14, #26) · No results (#15) · 15 per page newest first (#16) · long names (#18)
 * · row actions per status (#23) · no Duplicate on Spend tracker (#24) · Create card entry.
 */
const k = require('./_common');

const DRAFT = `${k.DEMO} Cashback week`;
const SCHED = `${k.DEMO} Split bills launch`;
const LONG = `${k.DEMO} Ramadan cashback on groceries, coffee and every card purchase`;

module.exports = {
  meta: {
    order: 2, title: k.TITLE, footer: k.FOOTER,
    scenario: 'Cards list',
    stories: ['B10-61995 List notification cards'],
    summary: 'Every notification card in one list: status tabs, live-slot counter, filters by name, ID and type, 15 cards per page, newest first.',
    intro: 'This demo walks through the cards list: the status tabs, the live slot counter, the filters, paging, and the actions each card offers.',
    endTitle: 'Cards list',
    endSummary: 'Tabs split cards by status, the Live tab counts the 5 slots, filters apply on Search, and an empty search says "No results found".',
    outro: 'That is the cards list. Each tab shows one status, the Live tab counts the five slots, and the filters only apply when you press Search.',
  },

  narration: {
    anatomy: 'This is the list of Pay notification cards. At the top right there is a Create card button, and the cards are split into four tabs: All, Live, Scheduled and Ended.',
    all: 'The All tab lists every card. Its columns are name, ID, type, start and end, plus a status column.',
    statuses: 'The status reads Draft, Scheduled, Live or Ended, and the newest cards come first.',
    types: 'The type column uses the dashboard names of the five card types.',
    live: 'On the Live tab, a counter shows how many of the five slots are in use. Here all five are taken, so there are no free slots, and the bar is full.',
    liveRows: 'This tab lists only the live cards.',
    sched: 'The Scheduled tab lists cards that are waiting for their start date. It has no slot counter.',
    ended: 'On the Ended tab, the date columns read Started and Ended instead.',
    draft: 'Drafts only appear on the All tab. Here is a draft, and no other tab lists it.',
    name: 'Now the filters. I type part of a card name. Nothing changes yet, because filters only apply when I press Search.',
    nameDone: 'After Search, the list shows the matching cards.',
    partial: 'The name filter matches any part of the name, in any letter case.',
    id: 'The ID filter finds one card by its exact ID.',
    type: 'The type filter keeps only cards of the chosen type. Here, Commercial.',
    none: 'When nothing matches, the list says No results found.',
    long: 'Long card names are cut short in the list, but searching for the full name still finds the card.',
    paging: 'The list shows fifteen cards per page, newest first. Page two continues with older cards.',
    menuLive: 'Each row has an actions menu. A live card offers View, Duplicate and End now.',
    menuSched: 'A scheduled card offers View, Duplicate and Delete. So does a draft.',
    menuEnded: 'An ended card only offers View and Duplicate.',
    menuSpend: 'And a Spend tracker card can never be duplicated, so its menu has no Duplicate.',
    create: 'Finally, Create card opens the form for a new card.',
  },

  async prepare(c) {
    const have = await c.api.findAll(k.DEMO);
    const ensure = async (name, opts) => {
      const hit = have.find((x) => x.name === name && ['draft', 'scheduled'].includes(x.status));
      if (hit) return hit;
      const card = await c.pc.seed({ name, ...opts });
      c.note('seeded', { id: card.id, name, status: card.status });
      return card;
    };
    c.draft = await ensure(DRAFT, { type: 'announcement', start: c.pc.cairo(c.pc.day(30), '10:00'), end: c.pc.cairo(c.pc.day(37), '10:00'), action: 'draft' });
    c.sched = await ensure(SCHED, { type: 'new_feature', start: c.pc.cairo(c.pc.day(40), '10:00'), end: c.pc.cairo(c.pc.day(47), '10:00') });
    c.long = await ensure(LONG, { type: 'announcement', start: c.pc.cairo(c.pc.day(55), '10:00'), end: c.pc.cairo(c.pc.day(56), '10:00') });
    await k.ready(c);
  },

  async run(c) {
    const { page: p, b, pc } = c;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 1800, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const statusRow = (s) => k.rows(p).filter({ has: p.locator('td').nth(5).filter({ hasText: new RegExp(`^\\s*${s}\\s*$`) }) }).first();
    const menu = async (row, label, hold = 2400) => { const m = await k.openRowMenu(c, row); await hl(m, label, hold); await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(300); };
    const clear = async () => { await k.nameInput(p).fill(''); await k.idInput(p).fill(''); };

    // 1 · anatomy + All tab
    await c.beat('anatomy', 'The Pay notification cards list', 'Create card and four status tabs');
    await hl(k.createBtn(p), 'Create card', 1800, { below: true });
    await hl(p.locator('[role=tablist]'), 'All · Live · Scheduled · Ended', 2600);
    await c.beat('all', 'All tab: Name, ID, Type, Starts, Ends and Status');
    await hl(k.headerRow(p), 'Columns', 3000);
    await c.beat('statuses', 'Status reads Draft, Scheduled, Live or Ended', 'Newest first');
    for (const s of ['Draft', 'Scheduled', 'Live', 'Ended']) { const r = statusRow(s); if (await r.count()) await hl(r, s, 1300); }
    await c.beat('types', 'Type uses the dashboard names of the five types');
    await p.locator('table').first().evaluate((t) => t.scrollIntoView({ block: 'start' }));
    await b.highlightFirst(p, k.rows(p).locator('td:nth-child(3)'), 6, 'Outage · Announcement · New feature · Spend tracker · Commercial', { hold: 3000, below: true });
    await b.unhighlight(p);

    // 2 · Live / Scheduled / Ended / Draft
    await c.beat('live', 'Live tab: how many of the 5 slots are in use');
    await pc.listTab(p, 'Live');
    await hl(k.slotsBar(p).locator('.text'), (await k.slotsBar(p).locator('h2').innerText()).trim(), 2600);
    await hl(k.slotsBar(p).locator('.segments'), 'One segment per live card', 2200, { below: true });
    await c.beat('liveRows', 'Only Live cards on this tab');
    await b.highlightFirst(p, k.rows(p), 5, `${await k.rows(p).count()} live cards`, { hold: 2000 });
    await c.beat('sched', 'Scheduled tab: waiting for their start date', 'No slot counter here');
    await pc.listTab(p, 'Scheduled');
    await b.highlightFirst(p, k.rows(p), 4, 'Scheduled cards', { hold: 2400 });
    await c.beat('ended', 'Ended tab: the date columns read Started and Ended');
    await pc.listTab(p, 'Ended');
    await hl(k.headerRow(p).locator('th').nth(3), 'Started', 1500);
    await hl(k.headerRow(p).locator('th').nth(4), 'Ended', 1800);
    await c.beat('draft', 'Drafts are listed on the All tab only', DRAFT);
    await pc.listTab(p, 'All');
    await hl(pc.row(p, c.draft.id), 'Draft · All tab only', 2600);
    await b.unhighlight(p);

    // 3 · filters
    await c.beat('name', 'Filter by Name: the list changes only on Search');
    await b.type(p, k.nameInput(p), 'Split bills', { delay: 60 });
    await b.highlightFirst(p, k.rows(p), 4, 'Not filtered yet', { hold: 1800 });
    await c.beat('nameDone', 'Search applies the filter');
    await k.search(c);
    await b.highlightFirst(p, k.rows(p), 3, `${await k.rows(p).count()} matching cards`, { hold: 2200 });
    await c.beat('partial', 'Any part of the name, in any letter case', '"CASHBACK"');
    await k.nameInput(p).fill('');
    await b.type(p, k.nameInput(p), 'CASHBACK', { delay: 60 });
    await k.search(c);
    await b.highlightFirst(p, k.rows(p), 3, 'Matches "cashback"', { hold: 2400 });
    await clear();
    await c.beat('id', 'Filter by ID', `ID ${c.sched.id}`);
    await b.type(p, k.idInput(p), String(c.sched.id), { delay: 70 });
    await k.search(c);
    await hl(k.rows(p).first(), `Card ${c.sched.id}`, 2200);
    await clear();
    await c.beat('type', 'Filter by Type', 'Commercial');
    await k.pickType(c, 'Commercial');
    await k.search(c);
    await b.highlightFirst(p, k.rows(p).locator('td:nth-child(3)'), 6, 'Commercial only', { hold: 2400 });
    await k.pickType(c, 'All');
    await c.beat('none', 'No match: "No results found"', 'ID 999999');
    await b.type(p, k.idInput(p), '999999', { delay: 60 });
    await k.search(c);
    await hl(k.noResults(p), 'No results found', 2400);
    await clear();
    await c.beat('long', 'Names over 50 characters are cut short; the full name still finds the card');
    await b.type(p, k.nameInput(p), LONG.replace(`${k.DEMO} `, ''), { delay: 18 });
    await k.search(c);
    await hl(k.rows(p).first().locator('td').first(), 'Shortened in the list', 2600);
    await clear();
    await k.search(c);
    await b.unhighlight(p);

    // 4 · paging
    await c.beat('paging', '15 cards per page, newest first');
    await b.highlightFirst(p, k.rows(p).locator('td:nth-child(2)'), 6, `${await k.rows(p).count()} cards on page 1`, { hold: 2200 });
    await hl(k.pager(p), 'Pages', 1500);
    await b.click(p, k.pager(p).getByRole('button', { name: 'Page 2', exact: true }), { after: 400 });
    await p.waitForLoadState('networkidle').catch(() => {});
    await sleep(1200);
    await b.highlightFirst(p, k.rows(p), 5, `${await k.rows(p).count()} more on page 2`, { hold: 2200 });
    await b.unhighlight(p);

    // 5 · row actions
    await c.beat('menuLive', 'Row actions: a Live card', 'View · Duplicate · End now');
    await pc.listTab(p, 'Live');
    await menu(k.rows(p).filter({ hasText: 'Coffee offer' }).first(), 'View · Duplicate · End now');
    await c.beat('menuSched', 'Scheduled and Draft cards', 'View · Duplicate · Delete');
    await pc.listTab(p, 'Scheduled');
    await menu(k.rows(p).first(), 'Scheduled: View · Duplicate · Delete', 2000);
    await pc.listTab(p, 'All');
    await menu(pc.row(p, c.draft.id), 'Draft: View · Duplicate · Delete', 2000);
    await c.beat('menuEnded', 'An Ended card', 'View · Duplicate');
    await pc.listTab(p, 'Ended');
    await menu(k.rows(p).filter({ hasNot: p.locator('td:nth-child(3)', { hasText: 'Spend tracker' }) }).first(), 'View · Duplicate');
    await c.beat('menuSpend', 'A Spend tracker card has no Duplicate');
    await pc.listTab(p, 'Live');
    await menu(k.rows(p).filter({ hasText: 'Spend tracker' }).first(), 'View · End now — no Duplicate', 2800);

    // 6 · create entry
    await c.beat('create', 'Create card opens the card form');
    await p.evaluate(() => window.scrollTo(0, 0));
    await b.click(p, k.createBtn(p), { after: 400 });
    await p.waitForLoadState('networkidle').catch(() => {});
    await sleep(1500); await b.ensureDemo(p);
    await hl(p.getByRole('heading').first(), 'Create card', 2400);
    await b.unhighlight(p);
    await c.voiceDone();
    c.rec.clear();
  },
};
