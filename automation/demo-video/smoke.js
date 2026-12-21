'use strict';
// Pipeline smoke test, read-only: record a user's Subscription tab with captions/highlights and compose it.
const path = require('path');
const fs = require('fs');
const b = require('./lib/browser');
const panel = require('./lib/panel');
const mac = require('./lib/macos');
const { Recorder } = require('./lib/screen');
const { compose } = require('./lib/compose');
const data = require('./lib/data');

const OUT = process.argv[2] || path.join(require('os').homedir(), 'Desktop/subs fees/demos');
const UID = process.argv[3] || 'a5094bb9-e119-4ac4-87e8-548a26722eab';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ctx = await b.launch();
  const page = ctx.pages()[0] || await ctx.newPage();
  await panel.login(page);
  await panel.openUser(page, UID, 'transactions');
  mac.focusChrome(process.env.DEMO_PROFILE || b.PROFILE);
  const rec = await new Recorder(path.join(OUT, 'smoke_raw.mp4')).start();
  rec.caption('Card Details shows the subscription status', 'B10-59507 · below MDP Status');
  await b.highlight(page, panel.field(page, 'Subscription status'), 'Subscription status', { hold: 2500 });
  await b.unhighlight(page);
  rec.caption('Subscription tab: details on the left, fee transactions on the right', 'B10-59514');
  await panel.tab(page, 'Subscription');
  await b.highlight(page, panel.subDetails(page), 'Subscription Details', { hold: 2000 });
  rec.fast(6); await mac.sleep(3000); rec.normal();
  await b.highlight(page, panel.subTx(page), 'No Transaction Yet!', { hold: 2000 });
  await b.unhighlight(page);
  const r = await rec.stop();
  await ctx.close();
  const res = await compose({ raw: r.file, events: r.events, out: path.join(OUT, 'smoke.mp4'),
    meta: { title: 'Card subscription fees · Card panel', scenario: 'Pipeline smoke test', stories: ['B10-59507', 'B10-59514'], summary: 'Read-only check of the recording pipeline.' } });
  console.log('OK', res);
  await data.close();
})().catch(async (e) => { console.error(e); await data.close(); process.exit(1); });
