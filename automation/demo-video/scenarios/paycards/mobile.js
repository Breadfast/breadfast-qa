'use strict';
/**
 * B10-61977 — the "Updates" section on Pay home (Android build ≥ 15853) beside the dashboard, main flows with narration.
 * A. a brand-new active card holder (bcard-user, 0 % spend): placement, skeleton, type order, swipe / snap / no auto-advance,
 *    visuals, animations once, no-CTA card, tap anywhere → deeplink + the RudderStack event (rudder.breadfast.tech Debugger),
 *    outside Pay + passcode on return.
 * B. spend tracker 0 % → payment-sandbox purchase EGP 1,250 → 25 % (= Manage subscription) → EGP 3,750 → 100 % reached.
 * C. Arabic. D. other users: due warning · fully exempted (no tracker) · never applied (no Updates).
 * E. back to the new user — dashboard changes in the app: edited content, a broken deeplink (toast), ending one card,
 *    a deleted scheduled card that never appears, and the empty state once every card is ended.
 */
const { execSync } = require('child_process');
const path = require('path');
const k = require('./_common');
const sandbox = require('../../lib/sandbox');
const rudder = require('../../lib/rudder');
const data = require('../../lib/data');

const CARDS = [ // app order: Outage → Announcement → New feature → Spend tracker → Commercial
  { name: `${k.DEMO} Card payments delayed`, label: 'Outage · peach · no button' },
  { name: `${k.DEMO} New card benefits`, label: 'Announcement · grey' },
  { name: `${k.DEMO} Help centre`, label: 'New feature · pink' },
  { name: `${k.DEMO} Spend tracker`, label: 'Spend tracker · progress circle' },
  { name: `${k.DEMO} Coffee offer`, label: 'Commercial · uploaded image' },
];
const USERS = {
  due: { phone: '1001001048', code: '102030' },    // card fee due
  exempt: { phone: '1001001049', code: '102030' }, // fully exempted
  never: { phone: '1181087149' },                  // never applied for the card
};
const BROKEN = 'breadfast://paywhwqjhbwj';
const NEW_HEADER = 'Double cashback today';
const ROOT = path.resolve(__dirname, '../../../..');

module.exports = {
  phone: true,
  meta: {
    order: 8, title: 'Pay Home Notification Cards · Breadfast app',
    footer: 'Breadfast Pay · Android app + notification cards dashboard (testing)',
    scenario: 'Updates on Pay home',
    stories: ['B10-61977 Display notification cards'],
    summary: 'The cards published on the dashboard appear in an "Updates" carousel on the Pay tab home: ordered by type, tracked in RudderStack, with a spend tracker that follows real purchases.',
    intro: 'This demo shows the notification cards in the Breadfast app. Cards published on the dashboard appear in a new Updates section on the Pay tab. We also follow the analytics event, real purchases moving the spend tracker, and changes made on the dashboard.',
    endTitle: 'Updates on Pay home',
    endSummary: 'Active card holders see up to 5 cards, ordered by type. Taps are tracked, the spend tracker follows real purchases, and dashboard changes reach the app on the next load.',
    outro: 'That is the Updates section. Cards follow a fixed order, every tap is tracked, the spend tracker follows real purchases, and whatever changes on the dashboard reaches the app on the next load.',
  },

  narration: {
    open: 'Five cards are live on the dashboard. On the right is a brand new card holder. I open the Pay tab.',
    skeleton: 'While the cards load, the Updates section shows a skeleton placeholder.',
    placement: 'The Updates section sits right under the card balance, and above Recent transactions.',
    order: 'The cards follow a fixed order by type: outage first, then announcement, new feature, spend tracker, and commercial last.',
    swipe1: 'A card moves only when the user swipes, and it snaps to the middle. The announcement card is grey.',
    swipe2: 'New feature cards are pink.',
    swipe3: 'The spend tracker shows this month\'s spend, with a progress circle.',
    swipe4: 'And the commercial card shows the uploaded image.',
    noAuto: 'Nothing moves on its own. There is no auto advance.',
    once: 'Animations play the first time a card comes into view. Swiping back does not replay them.',
    noCta: 'The outage card has no button, so tapping it does nothing.',
    rudderStart: 'Every tap is tracked in RudderStack. On the left, I start the live debugger of the Android testing source.',
    cta: 'Cards with a button open their deeplink when tapped anywhere on the card. This announcement opens the card perks.',
    event: 'The tap arrives in RudderStack as Pay Notification Card Tapped. Its properties carry the card ID, the card type, and the deeplink that was opened.',
    outside: 'Deeplinks can also lead outside Pay. The new feature card opens the Help centre, and coming back into Pay asks for the passcode again.',
    zero: 'Now the spend tracker. This user has spent nothing yet this month, so the tracker is at zero percent, and says how much to spend to skip next month\'s fee: five thousand pounds.',
    buy1: 'In the payment sandbox, I send a card purchase of one thousand two hundred and fifty pounds for this user\'s card. It becomes a real transaction on the card.',
    after1: 'After a refresh, the tracker shows the new spend: one thousand two hundred and fifty pounds, twenty five percent, and three thousand seven hundred and fifty left to skip the fee.',
    manage: 'These are the same figures as the Manage subscription screen.',
    buy2: 'A second purchase of three thousand seven hundred and fifty pounds brings the total to the five thousand pound target.',
    reached: 'The tracker fills to one hundred percent, and the message changes: the card fee for next month is skipped.',
    arabic: 'Now in Arabic. I switch the app language from the settings.',
    arabicDone: 'The Updates section runs right to left, with the Arabic content of every card, and the illustrations mirrored. The order is the same.',
    due: 'Next, other users. This user has a card fee due. The due warning stays exactly as it was, and the Updates section sits right under it.',
    exempt: 'This user is fully exempted from the card fee. Like on Manage subscription, there is no spend tracker, so Updates shows only four cards.',
    never: 'And a user who never applied for the Breadfast card gets today\'s Pay home, with no Updates section at all.',
    back: 'Back to our card holder, to see dashboard changes reach the app.',
    edit: 'On the dashboard, I edit the announcement card\'s header and save.',
    editApp: 'On the next Pay home load, the app shows the new header.',
    broken: 'Next, I change the new feature card\'s deeplink to a broken one, breadfast colon slash slash pay, followed by random letters, and save.',
    brokenApp: 'Tapping the card now shows the error message: Something went wrong. Try again later. And the user stays on Pay home.',
    end: 'Ending a specific card on the dashboard removes it from the app. I end the outage card.',
    endApp: 'After a refresh, the outage card is gone, and the other cards stay.',
    delete: 'A scheduled card that is deleted never reaches the app. This card was scheduled to start in two minutes. I delete it.',
    deleteApp: 'Its start time has now passed, and the card still does not appear. Deleted cards never show.',
    empty: 'Finally, I end every remaining live card. The Live tab is empty.',
    emptyApp: 'With no cards to show, the whole Updates section disappears, and Recent transactions moves up under the card balance.',
  },

  async prepare(c) {
    const { phone, mac, api, pc, note } = c;
    const live = (await api.list({ tab: 'live' })).json.items;
    for (const x of CARDS) { x.id = (live.find((l) => l.name === x.name) || {}).id; if (!x.id) throw new Error('not live: ' + x.name); }
    for (const x of await api.findAll(`${k.DEMO} Weekend flash sale`)) if (['scheduled', 'draft'].includes(x.status)) await api.del(x.id);
    // a brand-new active card holder at 0 % spend (bcard-user), so real purchases can move the tracker on camera
    // DEMO_FRESH_PHONE: reuse an untouched active card holder (0 transactions) when bcard-user cannot make one
    let phoneLocal = process.env.DEMO_FRESH_PHONE;
    if (!phoneLocal) {
      const out = execSync('npm run -s bcard-user -- --stage active', { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
      const m = out.match(/local:\s*(\d{10})/); if (!m) throw new Error('bcard-user: no phone in output\n' + out.slice(-400));
      phoneLocal = m[1];
    }
    c.fresh = { phone: phoneLocal, code: '123321' };
    const r = await data.q("SELECT c.externalId ext FROM wallet_users w JOIN Cards c ON c.walletUserId=w.id AND c.deletedAt IS NULL WHERE w.mobile_number LIKE ?", ['%' + c.fresh.phone]);
    c.fresh.card = r[0] && r[0].ext; if (!c.fresh.card) throw new Error('no card for ' + c.fresh.phone);
    note('fresh user', c.fresh);
    await phone.logout().catch(() => {});
    await phone.login(c.fresh.phone);
    await phone.payGate(c.fresh.phone, c.fresh.code);
    // no cold restart: a new user's next app start asks for the Pay SMS code again — park on Home instead
    const home = await phone.tab('bottomBar_home_btn');
    await phone.tap(home.x, home.y, 2500);
    await k.ready(c, 'Live');
  },

  async run(c) {
    const { page: p, b, pc, phone, api } = c;
    const ed = pc.ed;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2000, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const rowOf = (i) => pc.row(p, CARDS[i].id);
    const next = () => phone.swipe(900, 1370, 180, 1370, 280, 1300);
    const prev = () => phone.swipe(180, 1370, 900, 1370, 280, 1300);
    const switchUser = async (u) => { await c.fast(8); await phone.logout(); await phone.login(u.phone); if (u.code) await phone.payGate(u.phone, u.code); else { const t = await phone.tab('bottomBar_pay_btn'); await phone.tap(t.x, t.y, 5000); } c.normal(); };
    /** Pull-to-refresh until the tracker text matches (the backend refresh is throttled per user ~10 s). */
    const refreshUntil = async (re) => { for (let i = 0; i < 8; i++) { await sleep(6000); await phone.refresh(); const t = await phone.swipeTo(/spent this month/); if (t && re.test(t.text)) return true; const n = await phone.nodes(); if (n.some((x) => re.test(x.text))) return true; } return false; };
    const dashboard = async (tab) => { await pc.openList(p, tab); };
    const editLive = async (id, fn) => { await pc.goAuthed(p, `${pc.URL}/cards/${id}`); await p.locator('#card-name').waitFor({ timeout: 20000 }); await b.ensureDemo(p); await b.click(p, p.locator('a', { hasText: /^\s*Edit\s*$/ }).first(), { after: 1000 }); await p.locator('#card-name').waitFor(); await b.ensureDemo(p); await fn(); await b.click(p, ed.btn(p, 'Save'), { after: 1500 }); await b.ensureDemo(p); };

    // A · first load, order, taps
    await c.beat('open', '5 cards are live · a brand-new card holder', `+20 ${c.fresh.phone}`);
    await hl(k.slotsBar(p).locator('.text'), '5 of 5 live', 1500);
    const payTab = await phone.tab('bottomBar_pay_btn');
    await phone.tap(payTab.x, payTab.y, 300);
    await phone.passcodeIfAsked(c.fresh.code); // the Pay SMS code was done off camera in prepare
    await c.beat('skeleton', 'A skeleton shows while the cards load');
    await sleep(1200);
    await c.beat('placement', '"Updates" sits below Card balance, above Recent transactions');
    await c.beat('order', 'Ordered by type', 'Outage → Announcement → New feature → Spend tracker → Commercial');
    await hl(rowOf(0), CARDS[0].label, 2200);
    for (let i = 1; i < CARDS.length; i++) {
      await c.beat(`swipe${i}`, `Swipe: the next card snaps to the middle · ${i + 1} of 5`, CARDS[i].label);
      await next();
      await hl(rowOf(i), CARDS[i].label, 1600);
    }
    await b.unhighlight(p);
    await c.beat('noAuto', 'No auto-advance: cards move only when swiped');
    await sleep(2500);
    await c.beat('once', 'Animations play once per visit');
    for (let i = 0; i < 4; i++) await prev();
    await c.beat('noCta', 'A card without a button does nothing', 'Outage card');
    await phone.tap(420, 1330, 2500);

    await c.beat('rudderStart', 'Every tap is tracked: RudderStack live debugger', 'Breadtfast-Android-Testing source');
    await rudder.openDebugger(p);
    await c.beat('cta', 'Tap anywhere on a card with a button: its deeplink opens', 'Announcement → Card perks');
    const ann = await phone.swipeTo(/^New card benefits$/);
    await phone.tap(ann.x, ann.y, 4000);
    await phone.back(1500);
    await phone.passcodeIfAsked(c.fresh.code);
    await c.fast(6);
    const row = await rudder.waitForEvent(p, 'Pay Notification Card Tapped');
    c.normal();
    await c.beat('event', '"Pay Notification Card Tapped" arrives in RudderStack', 'notification_card_id · card_type · deep_link');
    await hl(row, 'Pay Notification Card Tapped', 1500);
    const props = await rudder.properties(p, row);
    await hl(props, 'notification_card_id · card_type · deep_link', 4000);
    await b.unhighlight(p);
    await c.beat('outside', 'Deeplinks can lead outside Pay; coming back asks for the passcode', 'New feature → Help');
    const help = await phone.swipeTo(/^Help is one tap away$/);
    await phone.tap(help.x, help.y, 4500);
    await phone.back(2200);
    await sleep(1500);
    await c.fast(4);
    await phone.passcodeIfAsked(c.fresh.code);
    await phone.swipeTo(/spent this month/);
    c.normal();

    // B · spend tracker follows real purchases
    await c.beat('zero', 'Spend tracker at 0%', '"EGP 0 spent this month · Spend EGP 5,000 to skip next month\'s fee"');
    await sleep(1500);
    await c.beat('buy1', 'Payment sandbox: a card purchase of EGP 1,250', `MDP card ${c.fresh.card} · POS Purchase`);
    await sandbox.open(p);
    await sandbox.sendAdvice(p, { cardId: c.fresh.card, amount: 1250 }, { onFilled: (dlg) => hl(dlg, 'POS Purchase · EGP 1,250', 1800) });
    await hl(p.locator('dialog[open] details, dialog[open] summary').filter({ hasText: /Logs/ }).first(), 'Sent · OK', 1500);
    await sandbox.closeDialog(p);
    await c.fast(6);
    await refreshUntil(/1,250/);
    c.normal();
    await c.beat('after1', 'Below the target: EGP 1,250 · 25%', '"Spend EGP 3,750 to skip next month\'s fee"');
    await sleep(2000);
    await c.beat('manage', 'The same figures on Manage subscription');
    await phone.tap(842, 807, 2000);
    await phone.tapText(/^Manage subscription$/);
    await sleep(2500);
    await c.fast(4);
    await phone.back(1500);
    await phone.back(1500);
    await phone.passcodeIfAsked(c.fresh.code);
    c.normal();
    await c.beat('buy2', 'A second purchase: EGP 3,750', 'Total EGP 5,000 = the target');
    await sandbox.sendAdvice(p, { cardId: c.fresh.card, amount: 3750 }, { onFilled: (dlg) => hl(dlg, 'POS Purchase · EGP 3,750', 1600) });
    await sandbox.closeDialog(p);
    await c.fast(6);
    await refreshUntil(/5,000/);
    c.normal();
    await c.beat('reached', 'Target reached: 100%', '"You\'ve skipped the card fee for next month! 🎉"');
    await sleep(2500);

    // C · Arabic
    await c.beat('arabic', 'Arabic', 'Settings → Language → العربية');
    await c.fast(4);
    let more = await phone.tab('bottomBar_more_btn');
    await phone.tap(more.x, more.y, 2000);
    await phone.tapText(/^Settings$/); await phone.tapText(/^Language$/); await phone.tapText(/^العربية$/); await phone.tapText(/^Change$/);
    await sleep(8000);
    await phone.openPay({ cold: false, code: c.fresh.code });
    c.normal();
    await c.beat('arabicDone', 'Right to left · Arabic content · mirrored illustrations', 'Same order');
    for (let i = 0; i < 4; i++) await phone.swipe(180, 1370, 900, 1370, 280, 1500);
    await c.voiceDone();
    await c.fast(8);
    more = await phone.tab('bottomBar_more_btn');
    await phone.tap(more.x, more.y, 2000);
    await phone.tapText(/^(Settings|الإعدادات)$/); await phone.tapText(/^(Language|اللغة)$/); await phone.tapText(/^English$/); await phone.tapText(/^(Change|تغيير)$/);
    await sleep(8000);
    c.normal();

    // D · other users
    await dashboard('Live');
    c.rec.caption('Other users: a card fee due', '+20 100 100 1048');
    await switchUser(USERS.due);
    await c.beat('due', 'Due-amount warning unchanged, Updates right under it');
    await sleep(2500);
    c.rec.caption('Fully exempted user', '+20 100 100 1049');
    await switchUser(USERS.exempt);
    await c.beat('exempt', 'Fully exempted: no Spend tracker', '4 cards');
    for (let i = 0; i < 3; i++) await next();
    c.rec.caption('A user who never applied for the card', '+20 118 108 7149');
    await switchUser(USERS.never);
    await c.beat('never', 'Never applied: no Updates section', 'Only active card holders see it');
    await sleep(1500);

    // E · dashboard changes reach the app
    await c.beat('back', 'Back to the card holder: dashboard changes in the app');
    await switchUser(c.fresh);
    await c.beat('edit', 'Edit a live card\'s header', `"New card benefits" → "${NEW_HEADER}"`);
    await editLive(CARDS[1].id, async () => { await p.locator('#content-header_en').fill(''); await b.type(p, p.locator('#content-header_en'), NEW_HEADER, { delay: 45 }); });
    await c.beat('editApp', 'Next Pay home load: the new header', 'Pull to refresh');
    await phone.refresh();
    await phone.swipeTo(new RegExp(`^${NEW_HEADER}$`));
    await sleep(1500);
    await c.beat('broken', 'Change a card\'s deeplink to a broken one', BROKEN);
    await editLive(CARDS[2].id, async () => { await p.locator('#button-deeplink').fill(''); await b.type(p, p.locator('#button-deeplink'), BROKEN, { delay: 40 }); await hl(p.locator('#button-deeplink'), BROKEN, 1400, { below: true }); });
    await phone.refresh();
    const hb = await phone.swipeTo(/^Help is one tap away$/);
    await c.beat('brokenApp', 'Tapping it: "Something went wrong. Try again later."', 'The user stays on Pay home');
    await phone.tap(hb.x, hb.y, 3500);
    await sleep(1500);
    await c.beat('end', 'End one specific card', CARDS[0].name);
    await dashboard('Live');
    const m = await k.openRowMenu(c, rowOf(0));
    await b.click(p, m.getByRole('menuitem', { name: /End now/ }), { after: 800 });
    await b.click(p, p.locator('[role=dialog]').last().getByRole('button', { name: /End now/ }), { after: 1500 });
    await b.ensureDemo(p);
    await c.beat('endApp', 'Gone from the app on the next load; the others stay');
    await phone.refresh();
    await sleep(2500);
    // a scheduled card in the freed slot, starting in 2 minutes — then deleted
    const start = new Date(Date.now() + 120000); start.setUTCSeconds(0, 0); start.setUTCMinutes(start.getUTCMinutes() + 1);
    const soon = await pc.seed({ name: `${k.DEMO} Weekend flash sale`, type: 'announcement', start: start.toISOString().replace(/\.\d+Z$/, 'Z'), end: pc.cairo(pc.day(3), '23:00') });
    c.note('scheduled to delete', { id: soon.id, starts_at: soon.starts_at });
    await c.beat('delete', 'A scheduled card, due to start in 2 minutes, is deleted', `${k.DEMO} Weekend flash sale`);
    await dashboard('Scheduled');
    await hl(pc.row(p, soon.id), 'Starts in 2 minutes', 1800);
    const m2 = await k.openRowMenu(c, pc.row(p, soon.id));
    await b.click(p, m2.getByRole('menuitem', { name: /Delete/ }), { after: 800 });
    await b.click(p, p.locator('[role=dialog]').last().getByRole('button', { name: /^\s*Delete\s*$/ }), { after: 1500 });
    await b.ensureDemo(p);
    await c.fast(10);
    while (Date.now() < start.getTime() + 20000) await sleep(2000);
    await phone.refresh();
    c.normal();
    await c.beat('deleteApp', 'Its start time has passed: it never appears');
    for (let i = 0; i < 3; i++) await next();
    await c.beat('empty', 'End every remaining live card', 'Live tab: 0 of 5');
    for (const x of (await api.list({ tab: 'live' })).json.items.filter((y) => y.name.startsWith(k.DEMO))) await api.end(x.id);
    await dashboard('Live');
    await hl(k.slotsBar(p).locator('.text'), (await k.slotsBar(p).locator('h2').innerText()).trim(), 1800);
    await hl(p.getByText(/There are no live notification cards/).first(), 'Empty state', 1600);
    await b.unhighlight(p);
    await c.beat('emptyApp', 'No cards: the whole Updates section is hidden', 'Recent transactions moves up');
    await phone.refresh();
    await sleep(3000);
    await c.voiceDone();
    c.rec.clear();
  },

  /** Put the shared Live cards back (this is the last demo of the series). */
  async cleanup(c) {
    for (const x of await c.api.findAll(k.DEMO)) {
      if (x.status === 'live') await c.api.end(x.id);
      if (['draft', 'scheduled'].includes(x.status)) await c.api.del(x.id);
    }
    try { execSync('node automation/demo-video/paycards-setup.js restore', { cwd: ROOT, stdio: 'inherit' }); c.note('shared cards restored', {}); } catch (e) { c.note('restore failed', { error: String(e) }); }
    await data.close().catch(() => {});
  },
};
