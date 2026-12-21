'use strict';
/**
 * Records one Pay notification-cards demo (PRD B10-61975) end to end and composes the final MP4.
 *   node automation/demo-video/run-paycards.js <scenario> [--out <dir>] [--rehearse] [--no-compose]
 * Scenarios live in ./scenarios/paycards/<name>.js and export { meta, run(c), prepare?(c), cleanup?(c) }.
 * --rehearse runs the scenario on the stage WITHOUT recording (selector + timing check).
 * Writes <out>/<NN-name>.mp4, the raw recording, its timeline and a run log (cards created/changed).
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const b = require('./lib/browser');
const mac = require('./lib/macos');
const pc = require('./lib/paycards');
const { Recorder } = require('./lib/screen');
const { PageRecorder } = require('./lib/pagerec');
const { compose, sideBySide } = require('./lib/compose');
const { phone, PhoneRecorder } = require('./lib/phone');
const voice = require('./lib/voice');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const name = process.argv[2];
const OUT = arg('--out', path.join(os.homedir(), 'Desktop/Pay Home Notification Cards/demos'));
const REHEARSE = process.argv.includes('--rehearse');
// Default: headless + page screencast — nothing on the user's screen, immune to other windows and display sleep.
// --screen records the desktop stage instead (headed), --headed shows a rehearsal.
const SCREEN = process.argv.includes('--screen');
const HEADLESS = !SCREEN && !process.argv.includes('--headed');

/** A recorder stand-in for rehearsals: same API, records nothing. */
class Dry {
  constructor() { this.t0 = Date.now(); this.events = []; }
  now() { return (Date.now() - this.t0) / 1000; }
  caption(text, sub = '') { console.log(`  [${this.now().toFixed(1)}s] ${text}${sub ? ' — ' + sub : ''}`); }
  clear() {} fast() {} normal() {} async follow() {}
  voice() {}
}

(async () => {
  if (!name) throw new Error('usage: run-paycards.js <scenario>');
  const sc = require(`./scenarios/paycards/${name}`);
  fs.mkdirSync(OUT, { recursive: true });
  const log = { scenario: name, rehearsal: REHEARSE, startedAt: new Date().toISOString(), steps: [] };
  const note = (label, data = {}) => { log.steps.push({ label, at: new Date().toISOString(), ...data }); console.log('·', label, Object.keys(data).length ? JSON.stringify(data) : ''); };

  const ctx = await b.launch({ headless: HEADLESS });
  const page = ctx.pages()[0] || await ctx.newPage();
  const show = async (p = page) => {
    if (!HEADLESS) mac.focusChrome(process.env.DEMO_PROFILE || b.PROFILE);
    await p.bringToFront();
    await mac.sleep(500);
  };
  const bb = REHEARSE ? { ...b, highlight: async (pg, loc, label, o) => { console.log('      ▢', label); return b.highlight(pg, loc, label, o); }, highlightFirst: async (pg, loc, n, label, o) => { console.log('      ▤', label); return b.highlightFirst(pg, loc, n, label, o); } } : b;
  const c = { ctx, page, b: bb, mac, pc, phone, api: pc.api, show, note, log, rehearse: REHEARSE };
  // narration: every line is synthesized before the take (cached), so speaking costs no time on camera
  const lines = { ...(sc.narration || {}) };
  if (sc.meta.intro) lines.__intro = sc.meta.intro;
  if (sc.meta.outro) lines.__outro = sc.meta.outro;
  const vo = Object.keys(lines).length ? await voice.prepare(lines) : {};
  if (Object.keys(vo).length) console.log(`voice: ${Object.keys(vo).length} lines, ${Object.values(vo).reduce((a, v) => a + v.dur, 0).toFixed(0)} s (${voice.VOICE})`);
  let pending = Promise.resolve();
  /** Starts a narration line (after the previous one ends); returns at once unless wait. */
  c.say = async (key, { wait = false } = {}) => {
    const v = vo[key]; if (!v) throw new Error('no narration line ' + key);
    await pending;
    if (REHEARSE) console.log(`      🔊 ${v.text.slice(0, 90)}${v.text.length > 90 ? '…' : ''} (${v.dur.toFixed(1)}s)`);
    c.rec.voice(v.file, v.dur, key);
    pending = mac.sleep(v.dur * 1000 + 200);
    if (wait) await pending;
  };
  /** A beat: waits for the narration so far, sets the caption and starts the beat's line. */
  c.beat = async (key, caption, sub = '') => { await pending; c.rec.caption(caption, sub); if (key) await c.say(key); };
  c.voiceDone = () => pending;
  /** Fast-forward never runs under narration (the audio would drift from the picture). */
  c.fast = async (f = 6) => { await pending; c.rec.fast(f); };
  c.normal = () => c.rec.normal();
  if (sc.phone) { // the AVD still carries the old mitmproxy setting: the app hangs on its splash until it is cleared
    const { sh } = require('./lib/phone');
    sh('settings put global http_proxy :0'); sh('settings delete global global_http_proxy_host'); sh('settings delete global global_http_proxy_port');
    sh('settings put system show_touches 1');
  }
  if (sc.prepare) await sc.prepare(c);
  await show();
  await mac.sleep(800);

  const base = `${sc.meta.order ? String(sc.meta.order).padStart(2, '0') + '-' : ''}${name}`;
  const phRec = (!REHEARSE && sc.phone) ? await new PhoneRecorder(path.join(OUT, `${base}_phone.mp4`)).start() : null;
  const rec = REHEARSE ? new Dry() : SCREEN ? await new Recorder(path.join(OUT, `${base}_raw.mp4`)).start() : await new PageRecorder(path.join(OUT, `${base}_raw.mp4`), page).start();
  c.rec = rec;
  let failed;
  try { await sc.run(c); await pending; await mac.sleep(600); } catch (e) { failed = e; console.error('SCENARIO FAILED:', e); await page.screenshot({ path: path.join(OUT, `${base}_FAILED.png`) }).catch(() => {}); }
  const r = REHEARSE ? null : await rec.stop();
  const ph = phRec ? await phRec.stop() : null;
  if (sc.cleanup) await sc.cleanup(c).catch((e) => note('cleanup failed', { error: String(e) }));
  log.finishedAt = new Date().toISOString(); log.failed = failed ? String(failed.stack || failed) : null;
  fs.writeFileSync(path.join(OUT, `${base}${REHEARSE ? '_rehearsal' : ''}_runlog.json`), JSON.stringify(log, null, 1));
  await ctx.close();
  if (failed) process.exit(1);
  if (REHEARSE || process.argv.includes('--no-compose')) { console.log('REHEARSAL OK'); return; }
  if (ph) r.file = await sideBySide({ page: r.file, pageT0: rec.t0, phone: ph.file, phoneT0: ph.t0, out: path.join(OUT, `${base}_sbs.mp4`) });
  const res = await compose({ raw: r.file, events: r.events, out: path.join(OUT, `${base}.mp4`), meta: sc.meta, voice: { intro: vo.__intro, outro: vo.__outro } });
  console.log('DONE', res);
})().catch((e) => { console.error(e); process.exit(1); });
