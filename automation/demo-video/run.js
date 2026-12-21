'use strict';
/**
 * Records one demo scenario end to end and composes the final MP4.
 *   node automation/demo-video/run.js <scenario> [--uid <wallet user id>] [--out <dir>] [--no-compose]
 * Scenarios live in ./scenarios/<name>.js and export { meta, users, run(ctx), prepare?(ctx) }.
 * Writes <out>/<NN-name>.mp4, the raw recording, its timeline and a run log of every DB/engine state.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const b = require('./lib/browser');
const panel = require('./lib/panel');
const mac = require('./lib/macos');
const dbv = require('./lib/dbeaver');
const engine = require('./lib/engine');
const sandbox = require('./lib/sandbox');
const data = require('./lib/data');
const { Recorder } = require('./lib/screen');
const { compose } = require('./lib/compose');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const name = process.argv[2];
const OUT = arg('--out', path.join(os.homedir(), 'Desktop/subs fees/demos'));
const USED = path.join(OUT, 'users.json');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function addMonths(d, n) { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; }
const TODAY = new Date(); TODAY.setHours(12, 0, 0, 0);
const D = (months = 0) => ymd(addMonths(TODAY, months));
const pretty = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

(async () => {
  if (!name) throw new Error('usage: run.js <scenario>');
  const sc = require(`./scenarios/${name}`);
  fs.mkdirSync(OUT, { recursive: true });
  const used = fs.existsSync(USED) ? JSON.parse(fs.readFileSync(USED, 'utf8')) : {};
  const taken = Object.values(used).flat();

  let users = [];
  if (arg('--uid')) users = [{ uid: arg('--uid') }];
  else if (sc.users > 0) users = await data.pickCleanUsers(sc.users, taken);
  if (users.length < (sc.users || 0)) throw new Error(`need ${sc.users} clean users, found ${users.length}`);
  for (const u of users) Object.assign(u, (await data.q(`SELECT w.mobile_number m, CONCAT(w.fname,' ',w.lname) name, c.externalId ext, c.cardToken bcid
    FROM wallet_users w LEFT JOIN Cards c ON c.walletUserId=w.id AND c.deletedAt IS NULL WHERE w.id=?`, [u.uid]))[0] || {});
  used[name] = users.map((u) => u.uid);
  fs.writeFileSync(USED, JSON.stringify(used, null, 1));
  console.log('users:', users.map((u) => `${u.uid} ${u.m} card ${u.ext}`).join(' | '));

  const log = { scenario: name, startedAt: new Date().toISOString(), users, steps: [] };
  const snap = async (label, uid = users[0] && users[0].uid) => { if (!uid) return; const s = await data.logState(label, uid); log.steps.push({ label, at: new Date().toISOString(), ...s }); };

  // ---- off-camera setup ----
  const ctx = await b.launch();
  const page = ctx.pages()[0] || await ctx.newPage();
  await panel.login(page);
  const tabs = { panel: page };
  if (sc.needs?.includes('engine')) tabs.engine = await engine.open(ctx);
  if (sc.needs?.includes('sandbox')) tabs.sandbox = await sandbox.open(ctx);
  if (sc.needs?.includes('dbeaver')) await dbv.newScript();
  await page.bringToFront();

  const show = async (where) => {
    if (where === 'dbeaver') { await dbv.bringUp(); return; }
    mac.focusChrome(process.env.DEMO_PROFILE || b.PROFILE);
    await tabs[where].bringToFront();
    await mac.sleep(500);
  };

  const c = { page, tabs, users, data, panel, b, mac, dbv, engine, sandbox, show, snap, D, pretty, TODAY, ymd, log };
  if (sc.prepare) await sc.prepare(c);
  await show('panel');

  const base = `${sc.meta.order ? pad(sc.meta.order) + '-' : ''}${name}`;
  const rec = await new Recorder(path.join(OUT, `${base}_raw.mp4`)).start();
  c.rec = rec;
  let failed;
  try { await sc.run(c); } catch (e) { failed = e; console.error('SCENARIO FAILED:', e); }
  const r = await rec.stop();
  log.finishedAt = new Date().toISOString(); log.failed = failed ? String(failed.stack || failed) : null;
  fs.writeFileSync(path.join(OUT, `${base}_runlog.json`), JSON.stringify(log, null, 1));
  await ctx.close();
  await data.close();
  if (failed) process.exit(1);
  if (process.argv.includes('--no-compose')) return;
  const res = await compose({ raw: r.file, events: r.events, out: path.join(OUT, `${base}.mp4`), meta: sc.meta });
  console.log('DONE', res);
})().catch(async (e) => { console.error(e); await data.close(); process.exit(1); });
