'use strict';
/**
 * B10-61999 — Duplicate: offered for every status except Spend tracker cards, form pre-filled with everything,
 * start date reset to now (editable), Create's validation + slot check, saved as a NEW card, original untouched.
 */
const k = require('./_common');

const SRC = `${k.DEMO} Coffee offer`;
const COPY = `${k.DEMO} Coffee offer · January`;
const ENDED_COPY = `${k.DEMO} Card payments delayed · rerun`;

module.exports = {
  meta: {
    order: 6, title: k.TITLE, footer: k.FOOTER,
    scenario: 'Duplicate a card',
    stories: ['B10-61999 Duplicate notification card'],
    summary: 'Start a new card from an existing one: everything is copied, the start date is reset to today, and the copy is saved as a new card.',
    endTitle: 'Duplicate a card',
    endSummary: 'Duplicate copies type, name, content, images, button and end date into a new card. The original stays exactly as it was. Spend tracker cards cannot be duplicated.',
    intro: 'This demo duplicates cards. Everything is copied into a new card, the start date is reset to today, and the original card stays exactly as it was.',
    outro: 'That is duplicate. Every card except a spend tracker can be copied, the copy is a new card, and the original never changes.',
  },

  narration: {
    live: 'Duplicate is in the actions menu of every card. Here it is on a live card.',
    spend: 'Spend tracker cards are the exception. Their menu has no Duplicate.',
    others: 'Scheduled cards and ended cards can be duplicated too.',
    go: 'I duplicate the live commercial card.',
    copied: 'The card form opens with everything copied from the original: the type, the name, the English and Arabic content, both images, the button and the end date.',
    start: 'Only the start date changes. It is set to the moment of duplication, and it can still be edited.',
    slots: 'The same checks as Create apply. Starting now would need a sixth live slot, so Publish is refused.',
    edit: 'Every field can be edited. I rename the copy, and move it to next month.',
    save: 'Save as draft creates a brand new card, with its own ID, as a draft.',
    original: 'The original card is untouched. It is still live, with the same name, content and dates.',
    rerun: 'Ended cards are a quick way to run a card again. I duplicate an ended outage card, give it new dates next month, and publish it. It is saved as a new scheduled card.',
  },

  async prepare(c) {
    for (const x of await c.api.findAll(k.DEMO)) {
      if ((x.name === COPY || x.name === ENDED_COPY) && ['draft', 'scheduled'].includes(x.status)) await c.api.del(x.id);
    }
    c.src = (await c.api.findAll(SRC)).find((x) => x.name === SRC && x.status === 'live');
    if (!c.src) throw new Error('no live source card ' + SRC);
    c.srcBefore = (await c.api.get(c.src.id)).json;
    c.ended = (await c.api.findAll(`${k.DEMO} Card payments delayed`)).find((x) => x.status === 'ended');
    await k.ready(c, 'Live');
  },

  async run(c) {
    const { page: p, b, pc } = c;
    const ed = pc.ed;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2200, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const menu = async (row, label, hold = 1800) => { const m = await k.openRowMenu(c, row); await hl(m, label, hold); await p.keyboard.press('Escape'); await b.unhighlight(p); await sleep(300); };

    // 1 · where Duplicate is offered
    await c.beat('live', 'Duplicate is offered for every status', 'Live');
    await menu(pc.row(p, c.src.id), 'Live: Duplicate');
    await c.beat('spend', 'Spend tracker cards cannot be duplicated', 'No Duplicate in the menu');
    await menu(k.rows(p).filter({ hasText: `${k.DEMO} Spend tracker` }).first(), 'Spend tracker: no Duplicate', 2400);
    await c.beat('others', 'Duplicate is offered for every status', 'Scheduled · Ended');
    await pc.listTab(p, 'Scheduled');
    await menu(k.rows(p).first(), 'Scheduled: Duplicate');
    await pc.listTab(p, 'Ended');
    await menu(k.rows(p).first(), 'Ended: Duplicate');

    // 2 · the pre-filled form
    await pc.listTab(p, 'Live');
    await c.beat('go', 'Duplicate the live Commercial card', SRC);
    const m = await k.openRowMenu(c, pc.row(p, c.src.id));
    await b.click(p, m.getByRole('menuitem', { name: /Duplicate/ }), { after: 600 });
    await p.locator('#card-name').waitFor({ timeout: 20000 });
    await sleep(1200);
    await b.ensureDemo(p);
    await c.beat('copied', 'The card form opens with everything copied', 'Type, name, content, images, button and end date');
    await hl(ed.tile(p, 'Commercial'), 'Type: Commercial', 1600);
    await hl(ed.field(p, 'card-name'), 'Name copied', 1600, { below: true });
    await hl(ed.section(p, 'content-title'), 'Content EN + AR copied', 1800);
    await hl(ed.section(p, 'image-title'), 'Images EN + AR copied', 1800);
    await hl(p.locator('mat-slide-toggle').locator('xpath=ancestor::section[1]'), 'Button + deeplink copied', 1800);
    await c.beat('start', 'Only the start date changes: it is set to now', 'The end date is the original\'s');
    await hl(p.locator('#start-date').locator('xpath=ancestor::*[contains(@class,"bf-field")][1]'), `Start: ${await p.locator('#start-date').inputValue()} ${await p.locator('#start-time').inputValue()}`, 2600, { below: true });
    await hl(p.locator('#end-date').locator('xpath=ancestor::*[contains(@class,"bf-field")][1]'), `End: ${await p.locator('#end-date').inputValue()}`, 1800, { below: true });
    await b.unhighlight(p);

    // 3 · same slot check as Create
    await c.beat('slots', 'Publishing now is refused: all 5 live slots are taken', 'Same slot check as Create');
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 1500 });
    await hl(ed.section(p, 'schedule-title'), 'No slots available', 3000);
    await b.unhighlight(p);

    // 4 · everything editable; save as a new draft
    await c.beat('edit', 'Every field is editable', 'Rename it and move it to next month');
    await p.locator('#card-name').fill('');
    await b.type(p, p.locator('#card-name'), COPY, { delay: 30 });
    const s = pc.day(25), e = pc.day(32);
    await pc.setDate(p, 'start', s, '10:00 AM');
    await pc.setDate(p, 'end', e, '10:00 AM');
    await c.beat('save', 'Save as draft creates a new card with a new ID');
    await b.click(p, ed.btn(p, 'Save as draft', 'last'), { after: 400 });
    await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 });
    const t = await pc.toast(p);
    await b.ensureDemo(p);
    await hl(t, (await t.innerText()).trim(), 1800, { below: true });
    await pc.listTab(p, 'All');
    const copy = (await c.api.findAll('Coffee offer · January')).find((x) => x.name === COPY);
    if (copy) c.note('created', { id: copy.id, status: copy.status });
    await hl(k.rows(p).filter({ hasText: 'Coffee offer · Jan' }).first(), `New card · ID ${copy ? copy.id : ''} · Draft`, 2600);
    await b.unhighlight(p);

    // 5 · original untouched
    await c.beat('original', 'The original card is unchanged', `ID ${c.src.id} · still Live, same dates and content`);
    await p.goto(`${pc.URL}/cards/${c.src.id}`);
    await p.locator('#card-name').waitFor({ timeout: 20000 });
    await sleep(1000);
    await b.ensureDemo(p);
    await hl(ed.field(p, 'card-name'), SRC, 1800, { below: true });
    await hl(p.locator('#schedule-title').locator('xpath=..'), 'Original schedule', 2200);
    await b.unhighlight(p);
    const after = (await c.api.get(c.src.id)).json;
    c.note('original unchanged', { same: JSON.stringify({ ...after, updated_at: 0, allowed_actions: 0 }) === JSON.stringify({ ...c.srcBefore, updated_at: 0, allowed_actions: 0 }), status: after.status });

    // 6 · duplicate an ended card and publish it
    if (c.ended) {
      await c.beat('rerun', 'Ended cards can be run again', `Duplicate "${c.ended.name}" and publish it for next month`);
      await pc.openList(p, 'Ended');
      await k.idInput(p).fill(String(c.ended.id));
      await k.search(c);
      const m2 = await k.openRowMenu(c, pc.row(p, c.ended.id));
      await b.click(p, m2.getByRole('menuitem', { name: /Duplicate/ }), { after: 600 });
      await p.locator('#card-name').waitFor({ timeout: 20000 });
      await sleep(1000);
      await b.ensureDemo(p);
      await p.locator('#card-name').fill(ENDED_COPY);
      await pc.setDate(p, 'start', pc.day(35), '9:00 AM');
      await pc.setDate(p, 'end', pc.day(36), '9:00 PM');
      await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 400 });
      await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 });
      const t2 = await pc.toast(p);
      await b.ensureDemo(p);
      await hl(t2, (await t2.innerText()).trim(), 1800, { below: true });
      await pc.listTab(p, 'Scheduled');
      await hl(k.rows(p).filter({ hasText: 'rerun' }).first(), 'New Scheduled card', 2400);
      await b.unhighlight(p);
    }
    await c.voiceDone();
    c.rec.clear();
  },

  async cleanup(c) {
    for (const x of await c.api.findAll(k.DEMO)) {
      if ((x.name === COPY || x.name === ENDED_COPY) && ['draft', 'scheduled'].includes(x.status)) { await c.api.del(x.id); c.note('cleanup deleted', { id: x.id }); }
    }
  },
};
