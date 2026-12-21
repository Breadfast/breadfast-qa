'use strict';
/** B10-61998 — Delete Scheduled / Draft cards: confirm dialog, Cancel, permanent removal, slot release; never on Live / Ended. */
const k = require('./_common');

const SLOT = (n) => `${k.DEMO} Slot check ${n}/5`;
const FLASH = `${k.DEMO} Flash sale`;
const DRAFT = `${k.DEMO} Weekend cashback`;

module.exports = {
  meta: {
    order: 5, title: k.TITLE, footer: k.FOOTER,
    scenario: 'Delete a card',
    stories: ['B10-61998 Delete notification card'],
    summary: 'Scheduled and draft cards can be deleted after a confirmation. A deleted card is gone for good and its slot opens up for another card.',
    endTitle: 'Delete a card',
    endSummary: 'Delete is offered on Scheduled and Draft cards only. Cancel keeps the card; Delete removes it everywhere and frees its slot.',
    intro: 'This demo deletes cards. Only scheduled and draft cards can be deleted, always after a confirmation, and a deleted card frees its slot for another one.',
    outro: 'That is delete. Only scheduled and draft cards can be deleted, Cancel keeps them, and a deleted card is gone for good and frees its slot.',
  },

  narration: {
    offered: 'The actions menu of a scheduled card includes Delete. A draft card offers Delete as well.',
    notOffered: 'A live card has no Delete, and neither does an ended card. Live cards are ended instead, and ended cards stay for the record.',
    full: 'To show the slot being freed, this hour next month already holds five scheduled cards. A new card for the same hour is refused, with the five clashing cards listed.',
    keepDraft: 'I keep this one as a draft for now.',
    ask: 'Now I delete one of the five scheduled cards. The dashboard asks: Are you sure you want to delete this card? with Delete and Cancel.',
    cancel: 'Cancel closes the dialog, and the card stays as it was.',
    gone: 'This time I confirm. The card is removed and disappears from the Scheduled tab.',
    search: 'It is gone for good. Searching for its ID finds nothing.',
    freed: 'Its slot is free again, so the flash sale draft can now be published in that same hour. It is published as a scheduled card.',
    draft: 'Drafts are deleted the same way, after the same confirmation.',
  },

  async prepare(c) {
    const { pc, api } = c;
    c.W = { d: pc.day(50), s: '10:00 AM', e: '11:00 AM' };
    const all = await api.findAll(k.DEMO);
    for (const x of all) if ((x.name === FLASH || x.name.startsWith(`${k.DEMO} Slot check`)) && ['draft', 'scheduled'].includes(x.status)) await api.del(x.id);
    c.slots = [];
    for (let n = 1; n <= 5; n++) {
      c.slots.push(await pc.seed({ name: SLOT(n), type: 'announcement', start: pc.cairo(c.W.d, '10:00'), end: pc.cairo(c.W.d, '11:00') }));
    }
    c.note('seeded slot window', { day: c.W.d, ids: c.slots.map((x) => x.id) });
    c.draft = all.find((x) => x.name === DRAFT && x.status === 'draft')
      || await pc.seed({ name: DRAFT, type: 'announcement', start: pc.cairo(pc.day(30), '10:00'), end: pc.cairo(pc.day(37), '10:00'), action: 'draft' });
    await k.ready(c);
  },

  async run(c) {
    const { page: p, b, pc } = c;
    const ed = pc.ed;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2200, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const status = (s) => k.rows(p).filter({ has: p.locator('td').nth(5).filter({ hasText: new RegExp(`^\\s*${s}\\s*$`) }) }).first();
    const menu = async (row, label, hold = 2000) => { const m = await k.openRowMenu(c, row); await hl(m, label, hold); await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(300); };

    // 1 · where Delete is offered
    await c.beat('offered', 'Delete is offered on Scheduled and Draft cards');
    await pc.listTab(p, 'Scheduled');
    await menu(k.rows(p).first(), 'Scheduled: View · Duplicate · Delete');
    await pc.listTab(p, 'All');
    await p.locator('#filter-name').fill('Weekend cashback');
    await k.search(c);
    await menu(pc.row(p, c.draft.id), 'Draft: View · Duplicate · Delete');
    await p.locator('#filter-name').fill('');
    await k.search(c);
    await c.beat('notOffered', 'Live and Ended cards cannot be deleted');
    await pc.listTab(p, 'Live');
    await menu(k.rows(p).first(), 'Live: no Delete');
    await pc.listTab(p, 'Ended');
    await menu(k.rows(p).first(), 'Ended: no Delete');
    await pc.listTab(p, 'All');

    // 2 · a full window
    await c.beat('full', `${pc.uiDate(c.W.d)}, 10–11 AM already has 5 scheduled cards`, 'A new card for that hour is refused');
    await b.click(p, k.createBtn(p), { after: 300 });
    await p.locator('#card-name').waitFor({ timeout: 20000 });
    await b.ensureDemo(p);
    await b.click(p, ed.tile(p, 'Announcement'), { after: 300 });
    await b.type(p, p.locator('#card-name'), FLASH, { delay: 35 });
    for (const [id, v] of [['content-header_en', 'Flash sale today'], ['content-header_ar', 'تخفيضات النهارده'],
      ['content-subheader_en', 'Extra cashback for one hour only'], ['content-subheader_ar', 'كاش باك إضافي لمدة ساعة بس']]) await p.locator('#' + id).fill(v);
    await pc.setDate(p, 'start', c.W.d, c.W.s);
    await pc.setDate(p, 'end', c.W.d, c.W.e);
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 1500 });
    await hl(ed.section(p, 'schedule-title'), 'No slots: 5 cards in this hour', 3200);
    await b.unhighlight(p);
    await c.beat('keepDraft', 'Keep it as a draft for now');
    await b.click(p, ed.btn(p, 'Save as draft', 'last'), { after: 400 });
    await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 });
    await sleep(1500);
    await b.ensureDemo(p);

    // 3 · cancel, then delete a scheduled card
    const victim = c.slots[4];
    await pc.listTab(p, 'Scheduled');
    await c.beat('ask', 'Delete one of the 5 scheduled cards', `${victim.name} · ID ${victim.id}`);
    let m = await k.openRowMenu(c, pc.row(p, victim.id));
    await b.click(p, m.getByRole('menuitem', { name: /Delete/ }), { after: 800 });
    let dlg = p.locator('[role=dialog]').last();
    await hl(dlg, (await dlg.innerText()).split('\n')[0].trim(), 2600);
    await c.beat('cancel', 'Cancel closes the dialog: the card stays');
    await b.click(p, dlg.getByRole('button', { name: /Cancel/ }), { after: 800 });
    await hl(pc.row(p, victim.id), 'Unchanged', 1600);
    await b.unhighlight(p);
    await c.beat('gone', 'Delete removes it permanently');
    m = await k.openRowMenu(c, pc.row(p, victim.id));
    await b.click(p, m.getByRole('menuitem', { name: /Delete/ }), { after: 800 });
    dlg = p.locator('[role=dialog]').last();
    await b.click(p, dlg.getByRole('button', { name: /^\s*Delete\s*$/ }), { after: 1500 });
    await p.waitForLoadState('networkidle').catch(() => {});
    await b.ensureDemo(p);
    const tt = p.locator('mat-snack-bar-container, .mat-mdc-snack-bar-container').first();
    if (await tt.count()) await hl(tt, (await tt.innerText()).trim() || 'Deleted', 1800, { below: true });
    await hl(k.table(p), 'Gone from Scheduled', 1800);
    await b.unhighlight(p);
    await c.beat('search', 'Searching for its ID finds nothing', `ID ${victim.id}`);
    await pc.listTab(p, 'All');
    await b.type(p, k.idInput(p), String(victim.id));
    await k.search(c);
    await hl(k.noResults(p), 'No results found', 2200);
    await b.unhighlight(p);
    await k.idInput(p).fill('');

    // 4 · the freed slot
    await c.beat('freed', 'Its slot is free: the Flash sale card can now be published in that hour');
    await k.search(c);
    const fl = k.rows(p).filter({ hasText: FLASH }).first();
    m = await k.openRowMenu(c, fl);
    await b.click(p, m.getByRole('menuitem', { name: /View/ }), { after: 1200 });
    await b.ensureDemo(p);
    await b.click(p, p.locator('a', { hasText: /^\s*Edit\s*$/ }).first(), { after: 1200 });
    await b.ensureDemo(p);
    await b.click(p, ed.btn(p, 'Publish'), { after: 400 });
    await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 }).catch(() => {});
    await sleep(1200);
    await b.ensureDemo(p);
    const t2 = p.locator('mat-snack-bar-container, .mat-mdc-snack-bar-container').first();
    if (await t2.count()) await hl(t2, (await t2.innerText()).trim(), 2000, { below: true });
    await hl(k.rows(p).filter({ hasText: FLASH }).first(), 'Published: Scheduled', 2400);
    await b.unhighlight(p);

    // 5 · delete a draft
    await c.beat('draft', 'Drafts can be deleted the same way', DRAFT);
    await pc.listTab(p, 'All');
    await p.locator('#filter-name').fill('Weekend cashback');
    await k.search(c);
    m = await k.openRowMenu(c, pc.row(p, c.draft.id));
    await b.click(p, m.getByRole('menuitem', { name: /Delete/ }), { after: 800 });
    dlg = p.locator('[role=dialog]').last();
    await hl(dlg, 'Delete / Cancel', 1600);
    await b.click(p, dlg.getByRole('button', { name: /^\s*Delete\s*$/ }), { after: 1500 });
    await b.ensureDemo(p);
    await hl(k.noResults(p).or(k.table(p)).first(), 'Draft removed', 2000);
    await b.unhighlight(p);
    await c.voiceDone();
    c.rec.clear();
  },

  async cleanup(c) {
    for (const x of await c.api.findAll(k.DEMO)) {
      if ((x.name === FLASH || x.name.startsWith(`${k.DEMO} Slot check`)) && ['draft', 'scheduled'].includes(x.status)) { await c.api.del(x.id); c.note('cleanup deleted', { id: x.id }); }
    }
  },
};
