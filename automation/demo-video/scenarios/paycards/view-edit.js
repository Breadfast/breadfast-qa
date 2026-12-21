'use strict';
/**
 * B10-61996 — View + Edit, main flows with narration (phone beside the dashboard):
 * View Live / Scheduled / Draft with Edit (#1, #2) · Ended view-only (#3) · Edit form filled, Cancel edit (#5)
 * · Live: type + start locked, end date editable (#7) · Live save on details, list and Pay home (#6, #15)
 * · Scheduled: type + start date change, slot re-check (#8, #9, #12) · Draft: Save keeps it a draft, Publish → Scheduled
 * (#17, #18) · leaving with changes: Back popup + Discard (#21).
 */
const k = require('./_common');

const LIVE = `${k.DEMO} New card benefits`;
const SCHED = `${k.DEMO} Split bills launch`;
const DRAFT = `${k.DEMO} Cashback week`;
const NEW_HEADER = 'Double cashback today';

module.exports = {
  phone: true,
  meta: {
    order: 4, title: k.TITLE, footer: k.FOOTER,
    scenario: 'View and edit a card',
    stories: ['B10-61996 View and edit notification card'],
    summary: 'Open any card read-only with its English and Arabic preview, and edit Live, Scheduled and Draft cards. Changes to a live card reach the app straight away.',
    intro: 'This demo views and edits cards. Any card opens read only with its preview, and Live, Scheduled and Draft cards can be edited. On the right is the Breadfast app, so we can see a live change arrive.',
    endTitle: 'View and edit a card',
    endSummary: 'Ended cards are view-only. Live cards keep their start and type; Scheduled and Draft cards can change both, with the slot check re-run on new dates.',
    outro: 'That is view and edit. Ended cards are view only, live cards keep their start and type, and new dates are always checked against the five slots.',
  },

  narration: {
    view: 'View opens a card on the Card details page. Every field is read only, and the English and Arabic previews are shown. A live card has an Edit button.',
    ended: 'An ended card opens the same way, but there is no Edit button. Ended cards are view only.',
    schedDraft: 'Scheduled and draft cards have the Edit button too.',
    edit: 'Edit switches the page to Edit card, using the same form as Create, filled with the card\'s values. Cancel edit leaves without changing anything.',
    locks: 'On a live card, the card type and the start date and time are locked. The end date can still be changed.',
    change: 'I change the header and save. The change shows on the card details straight away.',
    app: 'And because the card is live, the app shows the new header on the next Pay home load. Here, after a pull to refresh.',
    sched: 'A scheduled card can change its type and its start date. I switch this one from New feature to Announcement, and the form and preview follow.',
    clash: 'New dates are checked against the five slots again. Tomorrow morning already has five live cards, so Save is blocked, and the dates turn red.',
    free: 'In a window with free slots, it saves.',
    draft: 'Editing a draft offers Save, which keeps it as a draft, and Publish.',
    publish: 'I give it dates next month and publish it. The draft becomes a scheduled card.',
    leave: 'If I leave the form after making a change, the dashboard asks first, with Discard and Save. Discard leaves without saving, and the card is unchanged.',
  },

  async prepare(c) {
    const all = await c.api.findAll(k.DEMO);
    const pick = (n, st) => all.find((x) => x.name === n && x.status === st);
    c.live = pick(LIVE, 'live'); c.sched = pick(SCHED, 'scheduled'); c.draft = pick(DRAFT, 'draft');
    c.ended = all.find((x) => x.status === 'ended' && x.type !== 'spend_tracker');
    if (!c.draft) c.draft = await c.pc.seed({ name: DRAFT, type: 'announcement', start: c.pc.cairo(c.pc.day(30), '10:00'), end: c.pc.cairo(c.pc.day(37), '10:00'), action: 'draft' });
    if (!c.live || !c.sched || !c.ended) throw new Error('missing demo cards ' + JSON.stringify({ live: !!c.live, sched: !!c.sched, ended: !!c.ended }));
    c.orig = { live: (await c.api.get(c.live.id)).json, sched: (await c.api.get(c.sched.id)).json, draft: (await c.api.get(c.draft.id)).json };
    await c.phone.openPay();
    await c.phone.swipeTo(/^New card benefits$/);
    await k.ready(c);
  },

  async run(c) {
    const { page: p, b, pc, phone } = c;
    const ed = pc.ed;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2000, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const open = async (id) => { await p.goto(`${pc.URL}/cards/${id}`); await p.locator('#card-name').waitFor({ timeout: 20000 }); await sleep(900); await b.ensureDemo(p); };
    const editLink = () => p.locator('a', { hasText: /^\s*Edit\s*$/ }).first();
    const field = (id) => p.locator('#' + id).locator('xpath=ancestor::*[contains(@class,"bf-field")][1]');
    const toast = async () => { const t = p.locator('mat-snack-bar-container, .mat-mdc-snack-bar-container').first(); if (await t.count()) await hl(t, (await t.innerText()).trim(), 1600, { below: true }); };
    const startEdit = async (id) => { await open(id); await b.click(p, editLink(), { after: 1000 }); await p.locator('#card-name').waitFor(); await b.ensureDemo(p); };

    // 1 · view
    await c.beat('view', 'View opens a card read-only on "Card details"', `${LIVE} · Live`);
    const m = await k.openRowMenu(c, pc.row(p, c.live.id));
    await b.click(p, m.getByRole('menuitem', { name: /View/ }), { after: 600 });
    await p.locator('#card-name').waitFor({ timeout: 20000 }); await sleep(800); await b.ensureDemo(p);
    await hl(p.locator('h1'), 'Card details', 1400, { below: true });
    await hl(ed.section(p, 'content-title'), 'Read-only', 1600);
    await hl(ed.previewPanel(p), 'English + Arabic preview', 1800);
    await hl(editLink(), 'Edit', 1400, { below: true });
    await c.beat('ended', 'Ended cards are view-only: no Edit', c.ended.name);
    await open(c.ended.id);
    await hl(p.locator('h1').locator('xpath=..'), 'No Edit button', 2600, { below: true });
    await c.beat('schedDraft', 'Scheduled and Draft cards can be edited');
    await open(c.sched.id);
    await hl(editLink(), 'Scheduled: Edit', 1400, { below: true });
    await open(c.draft.id);
    await hl(editLink(), 'Draft: Edit', 1400, { below: true });
    await b.unhighlight(p);

    // 2 · edit live
    await c.beat('edit', '"Edit card": the Create form, filled in', 'Cancel edit leaves the card unchanged');
    await startEdit(c.live.id);
    await hl(p.locator('h1'), 'Edit card', 1400, { below: true });
    await hl(ed.section(p, 'content-title'), 'Filled with the card\'s values', 1800);
    await hl(ed.btn(p, 'Cancel edit'), 'Cancel edit', 1400, { below: true });
    await c.beat('locks', 'Live card: type and start locked, end date editable');
    await hl(p.locator('section[aria-labelledby=type-title] .tiles'), 'Type: locked', 1800);
    await hl(field('start-date').locator('xpath=..'), 'Start: locked', 1800, { below: true });
    await hl(field('end-date').locator('xpath=..'), 'End: editable', 1800, { below: true });
    await c.beat('change', 'Change the header and save', `"${c.orig.live.content.header_en}" → "${NEW_HEADER}"`);
    await p.locator('#content-header_en').fill('');
    await b.type(p, p.locator('#content-header_en'), NEW_HEADER, { delay: 50 });
    await b.click(p, ed.btn(p, 'Save'), { after: 400 });
    await sleep(1500); await b.ensureDemo(p);
    await toast();
    await open(c.live.id);
    await hl(field('content-header_en'), NEW_HEADER, 1800, { below: true });
    await b.unhighlight(p);
    await c.beat('app', 'Live changes reach the app on the next Pay home load', 'Pull to refresh');
    await phone.refresh();
    await phone.swipeTo(/Double cashback today/);
    await sleep(1500);

    // 3 · scheduled: type + dates
    await c.beat('sched', 'Scheduled: type and start date can change', 'New feature → Announcement');
    await startEdit(c.sched.id);
    await b.click(p, ed.tile(p, 'Announcement'), { after: 900 });
    await hl(ed.previewPanel(p), 'Announcement', 1800);
    await c.beat('clash', 'New dates are re-checked against the 5 slots', 'Tomorrow 10 AM – 12 PM is full');
    await pc.setDate(p, 'start', pc.day(1), '10:00 AM');
    await pc.setDate(p, 'end', pc.day(1), '12:00 PM');
    await b.click(p, ed.btn(p, 'Save', 'last'), { after: 1500 });
    await hl(ed.section(p, 'schedule-title'), 'No slots · Save blocked', 3000);
    await c.beat('free', 'A free window saves', `${pc.uiDate(pc.day(42))} → ${pc.uiDate(pc.day(49))}`);
    await pc.setDate(p, 'start', pc.day(42), '10:00 AM');
    await pc.setDate(p, 'end', pc.day(49), '10:00 AM');
    await b.click(p, ed.btn(p, 'Save', 'last'), { after: 400 });
    await sleep(1500); await b.ensureDemo(p);
    await toast();
    await b.unhighlight(p);

    // 4 · draft
    await c.beat('draft', 'Editing a draft: Save keeps it a draft, or Publish', DRAFT);
    await startEdit(c.draft.id);
    await hl(ed.btn(p, 'Publish').locator('xpath=..'), 'Save · Publish', 2200, { below: true });
    await c.beat('publish', 'Publish the draft into a free window', 'It becomes Scheduled');
    for (const [id, v] of [['content-header_ar', 'مزايا جديدة للكارت'], ['content-subheader_en', 'Enjoy more cashback on every purchase this month'], ['content-subheader_ar', 'استمتع بكاش باك أكتر على كل عملية الشهر ده']]) {
      if (!(await p.locator('#' + id).inputValue())) await p.locator('#' + id).fill(v);
    }
    await pc.setDate(p, 'start', pc.day(33), '10:00 AM');
    await pc.setDate(p, 'end', pc.day(34), '10:00 AM');
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 400 });
    await sleep(1800); await b.ensureDemo(p);
    await toast();
    await pc.openList(p, 'Scheduled');
    await hl(pc.row(p, c.draft.id), 'Now Scheduled', 2400);
    await b.unhighlight(p);

    // 5 · leaving with changes
    await c.beat('leave', 'Leaving with unsaved changes asks first', 'Back → Discard / Save');
    await startEdit(c.live.id);
    await b.click(p, p.locator('#card-name'), { after: 200 });
    await p.keyboard.press('End');
    await p.keyboard.type(' (test)', { delay: 60 });
    await p.goBack();
    await sleep(900);
    const dlg = p.locator('[role=dialog]').last();
    await b.ensureDemo(p);
    await hl(dlg, (await dlg.innerText()).split('\n')[0].trim(), 2400);
    await b.click(p, dlg.getByRole('button', { name: /Discard/ }), { after: 1200 });
    await b.ensureDemo(p);
    await c.voiceDone();
    c.rec.clear();
  },

  /** Put the cards back as they were (the draft goes back to being a draft). */
  async cleanup(c) {
    const strip = (x) => ({ name: x.name, type: x.type, starts_at: x.starts_at, ends_at: x.ends_at, content: x.content, button: x.button, image: x.image });
    const r1 = await c.api.patch(c.live.id, { ...strip(c.orig.live), action: 'save' });
    const r2 = await c.api.patch(c.sched.id, { ...strip(c.orig.sched), action: 'save' });
    const d = (await c.api.get(c.draft.id)).json;
    if (d && d.status === 'scheduled') { await c.api.del(c.draft.id); await c.pc.seed({ name: DRAFT, type: 'announcement', start: c.pc.cairo(c.pc.day(30), '10:00'), end: c.pc.cairo(c.pc.day(37), '10:00'), action: 'draft' }); }
    c.note('restored', { live: r1.status, sched: r2.status, draft: 're-seeded' });
  },
};
