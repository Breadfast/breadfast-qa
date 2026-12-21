'use strict';
/**
 * B10-61986 — create a card, main flows with narration:
 * empty form (#1) · type, name required (#4, #15) · per-type illustration + live EN/AR preview (#2, #3) · content required,
 * counters and limits (#4–#6) · Spend tracker layout, Publish only (#16) · Commercial images: required + white preview,
 * format / size / dimensions, Upload + drag-and-drop, delete with confirmation (#19–#23) · button toggle off by default,
 * fields required when on (#7, #8) · schedule required (#9) · Publish now → Live, toast, counter (#11) · long name (#13)
 * · slot limit + red dates (#25) · draft while clashing (#28) · moving to a free window publishes Scheduled (#12, #26)
 * · Save as draft with only type + name (#14).
 */
const path = require('path');
const k = require('./_common');

const A = (f) => path.join(__dirname, '../../assets', f);
const NAME = `${k.DEMO} 30% off coffee at partner cafes with the Breadfast card`; // > 50 chars
const DRAFT = `${k.DEMO} Weekend cashback`;
const ONLY = `${k.DEMO} Bakery offer`;
const FREE = `${k.DEMO} Coffee offer`; // the live commercial demo card we end to free one slot

/** Cairo date + the current minute ('h:mm AM'), waiting out the last seconds of a minute so it doesn't turn "past". */
async function nowCairo(sleep) {
  const s = new Date().getSeconds();
  if (s > 45) await sleep((61 - s) * 1000);
  const d = new Date();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }).format(d);
  return { date, time };
}

module.exports = {
  meta: {
    order: 3, title: k.TITLE, footer: k.FOOTER,
    scenario: 'Create a card',
    stories: ['B10-61986 Create notification card'],
    summary: 'Five card types, English and Arabic content with live preview, image rules for Commercial cards, an optional button, and a schedule checked against the 5 live slots.',
    intro: 'This demo creates notification cards. We go through the five card types, the content and its limits, images for commercial cards, the optional button, and the schedule, which is checked against the five live slots.',
    endTitle: 'Create a card',
    endSummary: 'Publish creates a Live or Scheduled card, Save as draft keeps it unpublished, and a window that already has 5 cards is refused.',
    outro: 'That is card creation. Publish makes a card live or scheduled, Save as draft keeps it aside, and a time window that already has five cards is refused.',
  },

  narration: {
    open: 'Create card opens an empty form. No type is selected yet, and the preview on the right is empty.',
    empty: 'Publishing straight away is blocked. The dashboard asks for a card type, and the card name is required.',
    outage: 'I choose Outage. Its illustration is selected for me, and the preview takes the outage look, with a peach background.',
    contentReq: 'If I publish now, the four content fields are flagged. The header and subheader are required in both English and Arabic.',
    content: 'I type the content. Each field has a character counter, and the English and Arabic previews update while I type.',
    limit: 'The header takes twenty five characters and the subheader sixty. Going over the limit flags the field, and the card cannot be published.',
    types: 'Each type has its own illustration and background. Announcement is grey, and New feature is pink.',
    spend: 'Spend tracker is different. It has no content, image or button fields, because its message is fixed and shows the user\'s own spend. It can only be published, so there is no Save as draft here.',
    commercial: 'Commercial cards need an English and an Arabic image. Until the images are added, the preview is a plain white card.',
    gif: 'Images must be JPG or PNG. A GIF is refused.',
    dims: 'They must be exactly four hundred and eighty pixels square. A larger image is refused.',
    weight: 'And they can be three hundred kilobytes at most. This one is just over, so it is refused too.',
    upload: 'A valid image goes in with Upload image. That is the English one.',
    drop: 'The Arabic image can also be dragged and dropped. Each preview now shows its own image.',
    delCancel: 'Deleting an image asks for confirmation first. Cancel keeps it.',
    delOk: 'Confirming removes it, and I add it back.',
    toggle: 'The Add button toggle is off by default, so the preview has no button. When I switch it on, the button names and the deeplink become required.',
    button: 'I fill them in, and the button appears on both previews. Tapping anywhere on the card will open this deeplink.',
    schedReq: 'Publishing without a schedule is blocked. Both the start and the end date and time are required.',
    now: 'I start the card right now, and end it in a week. Four cards are live at the moment, so there is a free slot.',
    live: 'The card is published. A success message shows on the list, the card is live, and its long name is cut short in the list.',
    counter: 'The Live tab counter went up by one. All five slots are taken now.',
    clash: 'Next, a new card for tomorrow morning. That window already has five live cards, so Publish is refused. The dates turn red, and the clashing cards are listed.',
    draftClash: 'The clashing card can still be kept as a draft.',
    move: 'Instead, I move it to a window with free slots, and publish it. It is saved as a scheduled card, waiting for its start date.',
    only: 'Last, a draft needs only a card type and a name. Here is a commercial card with nothing else, saved as a draft.',
  },

  async prepare(c) {
    for (const x of await c.api.findAll(k.DEMO)) {
      if ([NAME, DRAFT, ONLY].includes(x.name) && ['draft', 'scheduled'].includes(x.status)) { await c.api.del(x.id); c.note('removed leftover', { id: x.id }); }
      if (x.name === NAME && x.status === 'live') { await c.api.end(x.id); c.note('ended leftover', { id: x.id }); }
    }
    const free = (await c.api.list({ tab: 'live' })).json.items.find((x) => x.name === FREE);
    if (free) { c.freed = (await c.api.get(free.id)).json; await c.api.end(free.id); c.note('ended to free a slot', { id: free.id }); }
    await k.ready(c);
  },

  async run(c) {
    const { page: p, b, pc } = c;
    const ed = pc.ed;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2000, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const fields = ['content-header_en', 'content-header_ar', 'content-subheader_en', 'content-subheader_ar'];

    // 1 · empty form
    await c.beat('open', 'Create card opens an empty form', 'No type selected, empty preview');
    await b.click(p, k.createBtn(p), { after: 400 });
    await p.locator('#card-name').waitFor({ timeout: 20000 });
    await b.ensureDemo(p); await sleep(700);
    await hl(p.locator('section[aria-labelledby=type-title]'), 'No type selected', 1800);
    await hl(ed.previewPanel(p), 'Empty preview', 1800);
    await c.beat('empty', 'Publishing an empty form is blocked', 'Card type and card name are required');
    await b.click(p, ed.btn(p, 'Publish'), { after: 900 });
    await hl(p.locator('section[aria-labelledby=type-title] p[role=alert]'), 'Choose a card type', 1800, { below: true });
    await hl(ed.field(p, 'card-name'), 'This field is required', 1800, { below: true });
    await b.unhighlight(p);

    // 2 · outage + content
    await c.beat('outage', 'Outage: its illustration is selected by default', 'Peach background');
    await b.click(p, ed.tile(p, 'Outage'), { after: 600 });
    await b.type(p, p.locator('#card-name'), `${k.DEMO} Card payments delayed`, { delay: 30 });
    await hl(ed.section(p, 'image-title'), 'Outage illustration', 1600);
    await hl(ed.previewPanel(p), 'Outage look', 1800);
    await c.beat('contentReq', 'Header and subheader are required in English and Arabic');
    await b.click(p, ed.btn(p, 'Publish'), { after: 900 });
    await hl(ed.section(p, 'content-title'), 'Required', 2800);
    await c.beat('content', 'Counters follow the typing; the previews update live');
    await b.type(p, p.locator('#content-header_en'), 'Card payments delayed', { delay: 45 });
    await b.type(p, p.locator('#content-header_ar'), 'تأخير في مدفوعات الكارت', { delay: 45 });
    await b.type(p, p.locator('#content-subheader_en'), 'We are fixing it, back to normal within 2 hours', { delay: 25 });
    await b.type(p, p.locator('#content-subheader_ar'), 'بنصلح المشكلة وهترجع طبيعية خلال ساعتين', { delay: 25 });
    await hl(ed.previewPanel(p), 'Live English + Arabic preview', 2200);
    await c.beat('limit', 'Header max 25, subheader max 60', 'Over the limit: flagged, Publish blocked');
    await b.click(p, p.locator('#content-header_en'), { after: 200 });
    await p.keyboard.press('End');
    await p.keyboard.type(' today', { delay: 110 });
    await hl(ed.field(p, 'content-header_en'), `${(await p.locator('#content-header_en').inputValue()).length}/25`, 1500, { below: true });
    await b.click(p, p.locator('#card-name'), { after: 500 });
    await hl(ed.field(p, 'content-header_en'), 'Max. 25 characters', 2000, { below: true });
    await b.unhighlight(p);
    await p.locator('#content-header_en').fill('Card payments delayed');

    // 3 · other types
    await c.beat('types', 'Each type has its own visual', 'Announcement · grey  ·  New feature · pink');
    await b.click(p, ed.tile(p, 'Announcement'), { after: 900 });
    await hl(ed.previewPanel(p), 'Announcement', 2000);
    await b.click(p, ed.tile(p, 'New feature'), { after: 900 });
    await hl(ed.previewPanel(p), 'New feature', 2000);
    await c.beat('spend', 'Spend tracker: no content, image or button fields', 'Fixed message · Publish only');
    await b.click(p, ed.tile(p, 'Spend tracker'), { after: 1000 });
    await hl(p.locator('app-card-editor-page form, app-card-editor-page .editor').first(), 'Type, name and schedule only', 2400);
    await hl(ed.previewPanel(p), 'The user\'s own spend + progress circle', 2600);
    await hl(ed.btn(p, 'Publish').locator('xpath=..'), 'Publish only — no Save as draft', 2400, { below: true });
    await b.unhighlight(p);

    // 4 · commercial + images
    await c.beat('commercial', 'Commercial: Image EN and Image AR are required', 'Plain white preview until they are added');
    await b.click(p, ed.tile(p, 'Commercial'), { after: 900 });
    await p.locator('#card-name').fill('');
    await b.type(p, p.locator('#card-name'), NAME, { delay: 14 });
    for (const [id, v] of [['content-header_en', '30% off coffee'], ['content-header_ar', 'خصم 30% على القهوة'],
      ['content-subheader_en', 'Pay with your Breadfast card at partner cafes'], ['content-subheader_ar', 'ادفع بكارت بريدفاست في الكافيهات المشاركة']]) await p.locator('#' + id).fill(v);
    await sleep(500);
    await hl(ed.section(p, 'image-title'), 'Image EN * · Image AR *', 1800);
    await hl(ed.previewPanel(p), 'White card, no image', 2000);
    await c.beat('gif', 'JPG or PNG only', 'A GIF is refused');
    await pc.addImage(p, 0, A('fmt-480.gif'), 'upload', { keepOpen: true });
    await hl(p.locator('[role=dialog] .drop-zone'), 'Use a JPG or PNG image.', 2200);
    await c.beat('dims', 'Exactly 480 × 480 px', 'A 960 × 960 image is refused');
    await pc.addImage(p, 0, A('dim-960x960.png'), 'upload', { keepOpen: true });
    await hl(p.locator('[role=dialog] .drop-zone'), 'Must be 480 × 480 px', 2200);
    await c.beat('weight', '300 KB at most', 'A 301 KB image is refused');
    await pc.addImage(p, 0, A('size-308224.png'), 'upload', { keepOpen: true });
    await hl(p.locator('[role=dialog] .drop-zone'), 'Larger than 300 KB', 2200);
    await b.click(p, p.locator('[role=dialog] button[aria-label=Close]'), { after: 600 });
    await c.beat('upload', 'A valid 480 × 480 PNG through Upload image', 'Image EN');
    await pc.addImage(p, 0, A('promo-en.png'), 'upload');
    await hl(ed.imageField(p, 0), 'Image EN', 1800);
    await c.beat('drop', 'Or drag and drop', 'Image AR · each preview shows its own image');
    await pc.addImage(p, 1, A('promo-ar.png'), 'drop');
    await hl(ed.imageField(p, 1), 'Image AR', 1400);
    await hl(ed.previewPanel(p), 'English + Arabic images', 2200);
    await c.beat('delCancel', 'Deleting an image asks first', 'Cancel keeps it');
    const del = ed.imageField(p, 1).getByRole('button', { name: /Delete Image AR/ });
    await ed.imageField(p, 1).hover(); await sleep(400);
    await b.click(p, del, { after: 800 });
    const confirm = p.locator('[role=dialog]').last();
    await hl(confirm, 'Are you sure you want to delete this image?', 2200);
    await b.click(p, confirm.getByRole('button', { name: /Cancel/ }), { after: 600 });
    await hl(ed.imageField(p, 1), 'Still there', 1400);
    await c.beat('delOk', 'Delete Image removes it');
    await ed.imageField(p, 1).hover(); await sleep(400);
    await b.click(p, del, { after: 800 });
    await b.click(p, p.locator('[role=dialog]').last().getByRole('button', { name: /^\s*Delete Image\s*$/ }), { after: 900 });
    await hl(ed.imageField(p, 1), 'Removed', 1400);
    await b.unhighlight(p);
    await pc.addImage(p, 1, A('promo-ar.png'), 'drop');

    // 5 · button
    await c.beat('toggle', 'Add button: off by default', 'When on, button names + deeplink are required');
    const toggle = p.locator('mat-slide-toggle button').first();
    await hl(p.locator('mat-slide-toggle').first(), 'Off · no button in the preview', 2000);
    await b.click(p, toggle, { after: 800 });
    await hl(p.locator('#button-name_en').locator('xpath=ancestor::section[1]'), 'Button name EN * · AR * · Deeplink *', 2600);
    await c.beat('button', 'The button shows on both previews', 'The whole card opens the deeplink');
    await b.type(p, p.locator('#button-name_en'), 'See perks', { delay: 50 });
    await b.type(p, p.locator('#button-name_ar'), 'شوف المزايا', { delay: 50 });
    await b.type(p, p.locator('#button-deeplink'), 'breadfast://screen?name=bcard-perks', { delay: 18 });
    await hl(ed.previewPanel(p), 'Button on the card', 2200);
    await b.unhighlight(p);

    // 6 · schedule: required, then publish now → Live
    await c.beat('schedReq', 'Start and end date & time are required');
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 900 });
    await hl(ed.section(p, 'schedule-title'), 'Required', 2600);
    await c.beat('now', 'Start now, end in a week', '4 cards live · one slot free');
    const n = await nowCairo(sleep);
    await pc.setDate(p, 'end', pc.day(7), '10:00 PM');
    await pc.setDate(p, 'start', n.date, n.time);
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 400 });
    await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 });
    const t1 = await pc.toast(p);
    await b.ensureDemo(p);
    await c.beat('live', 'Published: "Card created successfully" · Live', 'Long names are cut short in the list');
    await hl(t1, 'Card created successfully', 1800, { below: true });
    const row = k.rows(p).filter({ hasText: 'Demo · 30% off' }).first();
    await row.waitFor({ timeout: 10000 });
    await hl(row, 'Live · name shortened', 2800);
    const created = (await c.api.findAll('Demo · 30% off')).find((x) => x.name === NAME && x.status === 'live');
    c.note('created', { id: created && created.id });
    await c.beat('counter', 'The Live counter goes up by one', '5 of 5');
    await pc.listTab(p, 'Live');
    await hl(k.slotsBar(p).locator('.text'), (await k.slotsBar(p).locator('h2').innerText()).trim(), 2600);
    await b.unhighlight(p);

    // 7 · slot limit, draft, free window
    await c.beat('clash', 'Tomorrow 10 AM – 12 PM already has 5 live cards', 'Red dates · clashing cards listed');
    await b.click(p, k.createBtn(p), { after: 400 });
    await p.locator('#card-name').waitFor({ timeout: 20000 });
    await b.ensureDemo(p);
    await b.click(p, ed.tile(p, 'Announcement'), { after: 400 });
    await b.type(p, p.locator('#card-name'), DRAFT, { delay: 30 });
    for (const [id, v] of [['content-header_en', 'Weekend cashback'], ['content-header_ar', 'كاش باك الويك إند'],
      ['content-subheader_en', 'Extra cashback on every card purchase this weekend'], ['content-subheader_ar', 'كاش باك إضافي على كل عملية بالكارت الويك إند ده']]) await p.locator('#' + id).fill(v);
    await pc.setDate(p, 'start', pc.day(1), '10:00 AM');
    await pc.setDate(p, 'end', pc.day(1), '12:00 PM');
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 1500 });
    await hl(ed.section(p, 'schedule-title'), 'No slots available', 4200);
    await c.beat('draftClash', 'A clashing card can still be saved as a draft');
    await hl(ed.btn(p, 'Save as draft', 'last'), 'Save as draft is allowed', 2200, { below: true });
    await b.unhighlight(p);
    await c.beat('move', 'Move it to a free window and publish', 'Saved as Scheduled');
    await pc.setDate(p, 'start', pc.day(20), '10:00 AM');
    await pc.setDate(p, 'end', pc.day(27), '10:00 AM');
    await b.click(p, ed.btn(p, 'Publish', 'last'), { after: 400 });
    await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 });
    const t2 = await pc.toast(p);
    await b.ensureDemo(p);
    await hl(t2, (await t2.innerText()).trim(), 1600, { below: true });
    await hl(k.rows(p).filter({ hasText: DRAFT }).first(), 'Scheduled', 2400);
    await b.unhighlight(p);

    // 8 · draft with only type + name
    await c.beat('only', 'A draft needs only a type and a name', ONLY);
    await b.click(p, k.createBtn(p), { after: 400 });
    await p.locator('#card-name').waitFor({ timeout: 20000 });
    await b.ensureDemo(p);
    await b.click(p, ed.tile(p, 'Commercial'), { after: 400 });
    await b.type(p, p.locator('#card-name'), ONLY, { delay: 35 });
    await b.click(p, ed.btn(p, 'Save as draft'), { after: 400 });
    await p.waitForURL(/\/cards(\?|$)/, { timeout: 20000 });
    const t3 = await pc.toast(p);
    await b.ensureDemo(p);
    await hl(t3, 'Card saved as draft', 1600, { below: true });
    await hl(k.rows(p).filter({ hasText: ONLY }).first(), 'Draft', 2400);
    await b.unhighlight(p);
    await c.voiceDone();
    c.rec.clear();
  },

  /** End the card published live and put the Coffee offer demo card back, so the other demos keep 5 live cards. */
  async cleanup(c) {
    for (const x of await c.api.findAll(k.DEMO)) {
      if (x.name === NAME && x.status === 'live') { await c.api.end(x.id); c.note('ended', { id: x.id }); }
      if ([DRAFT, ONLY].includes(x.name) && ['draft', 'scheduled'].includes(x.status)) { await c.api.del(x.id); c.note('deleted', { id: x.id }); }
    }
    if (c.freed) {
      const s = new Date(Date.now() + 120000); s.setUTCSeconds(0, 0);
      const f = c.freed;
      const r = await c.api.create({ name: f.name, type: f.type, starts_at: s.toISOString().replace(/\.\d+Z$/, 'Z'), ends_at: f.ends_at, content: f.content, button: f.button, image: f.image, action: 'publish' });
      c.note('republished', { name: f.name, status: r.status, id: r.json && r.json.id });
    }
  },
};
