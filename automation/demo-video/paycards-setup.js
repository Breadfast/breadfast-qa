'use strict';
/**
 * Live-slot setup for the Pay notification-cards demos (testing env).
 *   node automation/demo-video/paycards-setup.js snapshot   # save every Live card (full JSON) to <out>/shared-live-snapshot.json
 *   node automation/demo-video/paycards-setup.js end-shared # end the snapshotted cards (frees the 5 slots)
 *   node automation/demo-video/paycards-setup.js demo-live  # publish the 5 "Demo ·" live cards, one per type, starting in 2 min
 *   node automation/demo-video/paycards-setup.js restore    # republish the snapshotted cards (same content, start in 2 min, original end)
 *   node automation/demo-video/paycards-setup.js status
 * The operator allowed ending/publishing shared cards for the demos (2026-12-17); restore puts them back afterwards.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const pc = require('./lib/paycards');

const OUT = path.join(os.homedir(), 'Desktop/Pay Home Notification Cards/demos');
const SNAP = path.join(OUT, 'shared-live-snapshot.json');
const LOG = path.join(OUT, 'setup-log.jsonl');
const log = (o) => { fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n'); console.log(JSON.stringify(o)); };

// whole minutes only: the dashboard edit form keeps HH:MM, so a start with seconds reads as a changed start on a Live card (409)
const inMin = (m) => { const d = new Date(Date.now() + m * 60000); d.setUTCSeconds(0, 0); d.setUTCMinutes(d.getUTCMinutes() + 1); return d.toISOString().replace(/\.\d+Z$/, 'Z'); };
const PERKS = 'breadfast://screen?name=bcard-perks';
const HELP = 'breadfast://screen?name=help';

async function uploadPromo() {
  const en = await pc.api.upload(path.join(__dirname, 'assets/promo-en.png'));
  const ar = await pc.api.upload(path.join(__dirname, 'assets/promo-ar.png'));
  if (en.status >= 300 || ar.status >= 300) throw new Error(`upload ${en.status}/${ar.status}`);
  return { en: en.json.url, ar: ar.json.url };
}

const cmds = {
  async status() {
    const live = (await pc.api.list({ tab: 'live' })).json.items;
    console.log((await pc.api.slots()).txt);
    for (const c of live) console.log(c.id, c.status, c.type, c.name, c.starts_at, '→', c.ends_at);
    const sch = (await pc.api.list({ tab: 'scheduled' })).json.items;
    for (const c of sch) console.log('sched', c.id, c.type, c.name, c.starts_at, '→', c.ends_at);
  },
  async snapshot() {
    // live AND scheduled non-demo cards in the next hour (a just-restored set is still scheduled for a minute)
    const soon = Date.now() + 3600000;
    const live = [...(await pc.api.list({ tab: 'live' })).json.items, ...(await pc.api.list({ tab: 'scheduled' })).json.items
      .filter((x) => new Date(x.starts_at).getTime() < soon)].filter((x) => !x.name.startsWith('Demo ·'));
    if (!live.length) throw new Error('snapshot: no shared live/starting cards found — refusing to overwrite ' + SNAP);
    const full = [];
    for (const c of live) full.push((await pc.api.get(c.id)).json);
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(SNAP, JSON.stringify(full, null, 1));
    log({ step: 'snapshot', ids: full.map((c) => c.id), file: SNAP });
  },
  async 'end-shared'() {
    const snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
    for (const c of snap) { const r = await pc.api.end(c.id); log({ step: 'end', id: c.id, name: c.name, status: r.status }); }
  },
  async 'demo-live'() {
    const img = await uploadPromo();
    const s = inMin(2), e = pc.cairo(pc.day(10), '23:00');
    const cards = [
      { name: `Demo · Card payments delayed`, type: 'outage', button: { enabled: false, name_en: null, name_ar: null, deeplink: null } },
      { name: `Demo · New card benefits`, type: 'announcement', button: { enabled: true, name_en: 'See perks', name_ar: 'شوف المزايا', deeplink: PERKS } },
      { name: `Demo · Help centre`, type: 'new_feature', content: { header_en: 'Help is one tap away', header_ar: 'المساعدة على بعد ضغطة', subheader_en: 'Chat with us any time from the Help centre', subheader_ar: 'كلمنا في أي وقت من مركز المساعدة' }, button: { enabled: true, name_en: 'Get help', name_ar: 'اطلب المساعدة', deeplink: HELP } },
      { name: `Demo · Spend tracker`, type: 'spend_tracker' },
      { name: `Demo · Coffee offer`, type: 'commercial', image: { illustration_id: null, image_en_url: img.en, image_ar_url: img.ar }, button: { enabled: true, name_en: 'See perks', name_ar: 'شوف المزايا', deeplink: PERKS } },
    ];
    for (const c of cards) {
      const r = await pc.api.create(pc.cardBody({ ...c, start: s, end: e }));
      log({ step: 'demo-live', status: r.status, id: r.json?.id, name: c.name, card_status: r.json?.status, err: r.status >= 300 ? r.txt.slice(0, 300) : undefined });
    }
  },
  async 'end-demo'() {
    for (const c of (await pc.api.list({ tab: 'live' })).json.items.filter((x) => x.name.startsWith('Demo ·'))) { const r = await pc.api.end(c.id); log({ step: 'end-demo', id: c.id, name: c.name, status: r.status }); }
  },
  async restore() {
    const snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
    const s = inMin(2);
    for (const c of snap) {
      const body = { name: c.name, type: c.type, starts_at: s, ends_at: c.ends_at, content: c.content ?? null, button: c.button ?? null, image: c.image ?? null, action: 'publish' };
      const r = await pc.api.create(body);
      log({ step: 'restore', from: c.id, status: r.status, id: r.json?.id, name: c.name, err: r.status >= 300 ? r.txt.slice(0, 300) : undefined });
    }
  },
};

(async () => {
  const cmd = process.argv[2];
  if (!cmds[cmd]) throw new Error('usage: paycards-setup.js ' + Object.keys(cmds).join('|'));
  await cmds[cmd]();
})().catch((e) => { console.error(e); process.exit(1); });
