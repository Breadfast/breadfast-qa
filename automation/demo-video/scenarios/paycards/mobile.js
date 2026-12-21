'use strict';
/**
 * B10-61977 — the "Updates" section on Pay home (Android) beside the dashboard's Live list, main flows with narration:
 * active holder: placement (#1), skeleton (#12), type order (#7), swipe / snap / no auto-advance (#8), per-type visuals
 * (#19–#22), animations once per visit (#25, #26), no-CTA card (#18), tap anywhere → deeplink (#17), outside Pay + passcode
 * on return (#50), spend tracker over target + Manage subscription (#30, #51), Arabic (#24, #31)
 * · other accounts: due-amount warning with Updates under it (#6) and below-target tracker (#28) · fully exempted: no
 * tracker (#34) · never applied: no Updates section (#2).
 */
const k = require('./_common');

const CARDS = [ // app order: Outage → Announcement → New feature → Spend tracker → Commercial
  { name: `${k.DEMO} Card payments delayed`, label: 'Outage · peach · no button' },
  { name: `${k.DEMO} New card benefits`, label: 'Announcement · grey' },
  { name: `${k.DEMO} Help centre`, label: 'New feature · pink' },
  { name: `${k.DEMO} Spend tracker`, label: 'Spend tracker · progress circle' },
  { name: `${k.DEMO} Coffee offer`, label: 'Commercial · uploaded image' },
];
const USERS = {
  main: { phone: '1119748291', code: '123321' },   // active card holder, spend over target
  due: { phone: '1001001048', code: '102030' },    // Due, EGP 0 spent
  exempt: { phone: '1001001049', code: '102030' }, // fully exempted
  never: { phone: '1181087149' },                  // never applied for the card
};

module.exports = {
  phone: true,
  meta: {
    order: 8, title: 'Pay Home Notification Cards · Breadfast app',
    footer: 'Breadfast Pay · Android app + notification cards dashboard (testing)',
    scenario: 'Updates on Pay home',
    stories: ['B10-61977 Display notification cards'],
    summary: 'The cards published on the dashboard appear in an "Updates" carousel on the Pay tab home, ordered by type, in English and Arabic.',
    intro: 'This demo shows the notification cards in the Breadfast app. The cards published on the dashboard, on the left, appear in a new Updates section on the Pay tab, on the right.',
    endTitle: 'Updates on Pay home',
    endSummary: 'Active card holders see up to 5 cards, ordered by type, swiped by hand and snapped to the middle. A card with a button opens its deeplink from anywhere on the card.',
    outro: 'That is the Updates section. Active card holders see up to five cards, ordered by type, and a card with a button opens its link from anywhere on the card.',
  },

  narration: {
    open: 'Five cards are live on the dashboard. In the app, I open the Pay tab.',
    skeleton: 'While the cards load, the Updates section shows a skeleton placeholder.',
    placement: 'The Updates section sits right under the card balance, and above Recent transactions.',
    order: 'The cards follow a fixed order by type: outage first, then announcement, new feature, spend tracker, and commercial last. The dashboard list order does not matter here.',
    swipe1: 'Each card moves only when the user swipes, and it snaps to the middle of the screen. The announcement card has a grey background.',
    swipe2: 'New feature cards are pink.',
    swipe3: 'The spend tracker shows the user\'s spend this month, with a progress circle.',
    swipe4: 'And the commercial card shows the uploaded image on a white background.',
    noAuto: 'Nothing moves on its own. There is no auto advance.',
    once: 'The animations play the first time each card comes into view. Swiping back does not replay them.',
    noCta: 'The outage card has no button, so tapping it does nothing.',
    cta: 'Cards with a button open their deeplink when tapped anywhere, not only on the button. This announcement opens the card perks.',
    outside: 'Deeplinks can also lead outside Pay. The new feature card opens the Help centre.',
    passcode: 'Coming back into Pay from outside asks for the Pay passcode again.',
    spend: 'This user has spent more than the five thousand pound target this month, so the tracker is full at one hundred percent, and next month\'s fee is skipped.',
    manage: 'The figures come from the same data as the Manage subscription screen, which shows the same spend and percentage.',
    arabic: 'Now in Arabic. I switch the app language from the settings.',
    arabicDone: 'The Updates section runs right to left, with the Arabic header and subheader of every card, and the illustrations mirrored. The order is the same.',
    due: 'Next, other users. This user has a card fee due. The due warning stays exactly as it was, and the Updates section sits right under it.',
    below: 'This user hasn\'t spent anything yet this month. Below the target, the tracker shows the amount left to skip next month\'s fee, and the percentage reached.',
    exempt: 'This user is fully exempted from the card fee. Like on the Manage subscription screen, there is no spend tracker, so Updates shows only the other four cards.',
    never: 'And a user who never applied for the Breadfast card gets today\'s Pay home, with no Updates section at all. Only active card holders see it.',
  },

  async prepare(c) {
    const { phone, mac } = c;
    const live = (await c.api.list({ tab: 'live' })).json.items;
    for (const x of CARDS) { x.id = (live.find((l) => l.name === x.name) || {}).id; if (!x.id) throw new Error('not live: ' + x.name); }
    // the main user, through every Pay gate once, then a cold start on Home so the first Pay load is on camera
    if (!(await phone.find(/^Card balance$|Outside delivery zone/, { timeout: 3000 })) || process.env.DEMO_RELOGIN) {
      await phone.logout().catch(() => {});
      await phone.login(USERS.main.phone);
      await phone.payGate(USERS.main.phone, USERS.main.code);
    }
    const { sh, PKG } = require('../../lib/phone');
    sh(`am force-stop ${PKG}`); await mac.sleep(600);
    sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
    await phone.tab('bottomBar_pay_btn');
    await k.ready(c, 'Live');
  },

  async run(c) {
    const { page: p, b, pc, phone } = c;
    const sleep = c.mac.sleep;
    const hl = (loc, label, hold = 2000, o = {}) => b.highlight(p, loc, label, { hold, ...o });
    const rowOf = (i) => pc.row(p, CARDS[i].id);
    const next = () => phone.swipe(900, 1370, 180, 1370, 280, 1300);
    const prev = () => phone.swipe(180, 1370, 900, 1370, 280, 1300);
    const switchUser = async (u) => { await c.fast(8); await phone.logout(); await phone.login(u.phone); if (u.code) await phone.payGate(u.phone, u.code); else { const t = await phone.tab('bottomBar_pay_btn'); await phone.tap(t.x, t.y, 5000); } c.normal(); };

    // 1 · first load
    await c.beat('open', '5 cards are live on the dashboard', 'Open the Pay tab in the app');
    await hl(k.slotsBar(p).locator('.text'), '5 of 5 live', 1500);
    await phone.payGate(USERS.main.phone, USERS.main.code); // passcode (+ the Pay code if this device asks again)
    await c.beat('skeleton', 'A skeleton shows while the cards load');
    await sleep(1500);
    await c.beat('placement', '"Updates" sits below Card balance, above Recent transactions');
    await sleep(1000);

    // 2 · order + visuals
    await c.beat('order', 'Ordered by type, not by the dashboard list', 'Outage → Announcement → New feature → Spend tracker → Commercial');
    await hl(rowOf(0), CARDS[0].label, 2400);
    for (let i = 1; i < CARDS.length; i++) {
      await c.beat(`swipe${i}`, `Swipe: the next card snaps to the middle · ${i + 1} of 5`, CARDS[i].label);
      await next();
      await hl(rowOf(i), CARDS[i].label, 1800);
    }
    await b.unhighlight(p);
    await c.beat('noAuto', 'No auto-advance: cards move only when swiped');
    await sleep(3000);
    await c.beat('once', 'Animations play once per visit', 'Swiping back does not replay them');
    for (let i = 0; i < 4; i++) await prev();

    // 3 · taps
    await c.beat('noCta', 'A card without a button does nothing when tapped', 'Outage card');
    await hl(rowOf(0), 'No button', 1200);
    await phone.tap(420, 1330, 2500);
    await b.unhighlight(p);
    await c.beat('cta', 'Tapping anywhere on a card with a button opens its deeplink', 'Announcement → Card perks');
    const ann = await phone.swipeTo(/^New card benefits$/);
    await hl(rowOf(1), 'Deeplink: perks list', 1200);
    await phone.tap(ann.x, ann.y, 4000); // the header text, not the button
    await c.fast(4);
    await phone.back(1800);
    await phone.passcodeIfAsked(USERS.main.code);
    const help = await phone.swipeTo(/^Help is one tap away$/);
    c.normal();
    await c.beat('outside', 'Deeplinks can open screens outside Pay', 'New feature → Help');
    await hl(rowOf(2), 'Deeplink: Help', 1200);
    await phone.tap(help.x, help.y, 4500);
    await c.beat('passcode', 'Back from outside Pay, the passcode is asked again');
    await phone.back(2200);
    await sleep(1500);
    await c.fast(4);
    await phone.passcodeIfAsked(USERS.main.code);
    await phone.swipeTo(/spent this month/);
    c.normal();
    await b.unhighlight(p);

    // 4 · spend tracker
    await c.beat('spend', 'Spend tracker over the EGP 5,000 target: 100%', 'Next month\'s fee is skipped');
    await hl(rowOf(3), 'Spend tracker', 1500);
    await c.beat('manage', 'Same figures as Manage subscription', 'Card menu → Manage subscription');
    await phone.tap(842, 807, 2000);
    await phone.tapText(/^Manage subscription$/);
    await sleep(3000);
    await c.fast(4);
    await phone.back(1500);
    await phone.back(1500);
    await phone.passcodeIfAsked(USERS.main.code);
    c.normal();
    await b.unhighlight(p);

    // 5 · Arabic
    await c.beat('arabic', 'Arabic', 'Settings → Language → العربية');
    await c.fast(4);
    let more = await phone.tab('bottomBar_more_btn');
    await phone.tap(more.x, more.y, 2000);
    await phone.tapText(/^Settings$/);
    await phone.tapText(/^Language$/);
    await phone.tapText(/^العربية$/);
    await phone.tapText(/^Change$/);
    await sleep(8000);
    await phone.openPay({ cold: false, code: USERS.main.code });
    c.normal();
    await c.beat('arabicDone', 'Right to left · Arabic content · mirrored illustrations', 'Same order');
    for (let i = 0; i < 4; i++) await phone.swipe(180, 1370, 900, 1370, 280, 1500);
    await c.voiceDone();
    await c.fast(8); // back to English, off the record
    more = await phone.tab('bottomBar_more_btn');
    await phone.tap(more.x, more.y, 2000);
    await phone.tapText(/^(Settings|الإعدادات)$/);
    await phone.tapText(/^(Language|اللغة)$/);
    await phone.tapText(/^English$/);
    await phone.tapText(/^(Change|تغيير)$/);
    await sleep(8000);
    c.normal();

    // 6 · other users
    c.rec.caption('Other users: a card fee due', '+20 100 100 1048');
    await switchUser(USERS.due);
    await c.beat('due', 'Due-amount warning unchanged, Updates right under it');
    await sleep(2500);
    await c.beat('below', 'Below the target: amount left and the % reached', 'EGP 0 spent · 0%');
    await phone.swipeTo(/spent this month/);
    await sleep(2000);
    c.rec.caption('Fully exempted user', '+20 100 100 1049');
    await switchUser(USERS.exempt);
    await c.beat('exempt', 'Fully exempted: no Spend tracker', '4 cards');
    for (let i = 0; i < 3; i++) await next();
    await sleep(1500);
    c.rec.caption('A user who never applied for the card', '+20 118 108 7149');
    await switchUser(USERS.never);
    await c.beat('never', 'Never applied: no Updates section', 'Only active card holders see it');
    await sleep(2000);
    await c.voiceDone();
    c.rec.clear();
  },

  /** Back to the main user, in English, for later takes. */
  async cleanup(c) {
    const { phone } = c;
    try {
      await phone.logout();
      await phone.login(USERS.main.phone);
      await phone.payGate(USERS.main.phone, USERS.main.code);
      c.note('main user restored', {});
    } catch (e) { c.note('restore failed', { error: String(e) }); }
  },
};
