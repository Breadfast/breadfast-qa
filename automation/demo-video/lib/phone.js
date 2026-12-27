'use strict';
/**
 * Android emulator for the demos: adb input + a scrcpy recording that runs with no window (nothing on the user's screen).
 * Serial from DEMO_ADB_SERIAL (default emulator-5580: a read-only, -no-window instance of AVD b10qa33 started for the demos).
 * Coordinates are device pixels (1080 × 2400).
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ADB = path.join(os.homedir(), 'Library/Android/sdk/platform-tools/adb');
const SERIAL = process.env.DEMO_ADB_SERIAL || 'emulator-5580';
const PKG = 'com.breadfast.testing';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toDigit = (t) => { if (/^[0-9]$/.test(t)) return +t; const i = '٠١٢٣٤٥٦٧٨٩'.indexOf(t); if (i >= 0) return i; const j = '۰۱۲۳۴۵۶۷۸۹'.indexOf(t); return j >= 0 ? j : null; };

const adb = (...args) => execFileSync(ADB, ['-s', SERIAL, ...args], { encoding: 'utf8', timeout: 60000 });
const sh = (cmd) => adb('shell', cmd);

const phone = {
  tap: async (x, y, after = 700) => { sh(`input tap ${x} ${y}`); await sleep(after); },
  swipe: async (x1, y1, x2, y2, ms = 350, after = 900) => { sh(`input swipe ${x1} ${y1} ${x2} ${y2} ${ms}`); await sleep(after); },
  back: async (after = 900) => { sh('input keyevent 4'); await sleep(after); },
  text: async (t, after = 500) => { sh(`input text ${t}`); await sleep(after); },
  screenshot(file) { fs.writeFileSync(file, execFileSync(ADB, ['-s', SERIAL, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 })); return file; },
  showTouches(on = true) { sh(`settings put system show_touches ${on ? 1 : 0}`); },
  /** UI dump → nodes [{text, desc, x, y, b:[x1,y1,x2,y2]}]; retries the "null root node" race. */
  async nodes() {
    for (let i = 0; i < 6; i++) {
      try {
        const xml = sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml');
        if (!xml.includes('<hierarchy')) throw new Error('no dump');
        return [...xml.matchAll(/<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)]
          .map((m) => ({ text: m[1], desc: m[2], b: [+m[3], +m[4], +m[5], +m[6]], x: (+m[3] + +m[5]) >> 1, y: (+m[4] + +m[6]) >> 1 }));
      } catch { await sleep(700); }
    }
    return [];
  },
  async find(re, { timeout = 10000 } = {}) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const n = (await phone.nodes()).find((x) => re.test(x.text) || re.test(x.desc));
      if (n) return n;
      await sleep(600);
    }
    return null;
  },
  async tapText(re, opts) { const n = await phone.find(re, opts); if (!n) throw new Error('phone: not found ' + re); await phone.tap(n.x, n.y); return n; },
  /** Types the Pay passcode, finding each key on screen (Latin or Arabic-Indic digits; the Arabic keypad is mirrored). */
  async passcode(code = '123321') {
    const keys = {};
    for (const n of await phone.nodes()) { const d = toDigit(n.text); if (d !== null && n.text.length === 1 && !(d in keys)) keys[d] = n; }
    for (const ch of code) { const k = keys[+ch]; if (!k) throw new Error('passcode key not found: ' + ch); sh(`input tap ${k.x} ${k.y}`); await sleep(260); }
    await sleep(1500);
  },
  /** Cold start → Home → Pay tab (+ passcode when asked). */
  async openPay({ cold = true, code = '123321' } = {}) {
    if (cold) { sh(`am force-stop ${PKG}`); await sleep(600); sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`); await sleep(9000); }
    // the bottom bar starts with 5 tabs and drops to 3 once location detection ends: tap Pay only when it stops moving
    let last = null, pay = null;
    for (let i = 0; i < 30; i++) {
      const n = await phone.nodes();
      const busy = n.some((x) => /Detecting your location/.test(x.text));
      pay = n.find((x) => x.desc === 'bottomBar_pay_btn');
      if (pay && !busy && last && last.x === pay.x) break;
      last = pay; await sleep(1000);
    }
    if (!pay) throw new Error('phone: Pay tab not found');
    await phone.tap(pay.x, pay.y);
    await sleep(2500);
    if (await phone.onPasscode()) await phone.passcode(code);
    await sleep(2500);
  },
  /** True when the Pay passcode keypad is up (language-neutral: nine single-digit keys on screen). */
  async onPasscode() { const n = await phone.nodes(); return new Set(n.map((x) => (x.text.length === 1 ? toDigit(x.text) : null)).filter((d) => d !== null)).size >= 10 && !n.some((x) => x.desc === 'bottomBar_pay_btn'); },
  async passcodeIfAsked(code = '123321') { await sleep(1500); if (await phone.onPasscode()) { await phone.passcode(code); await sleep(2000); return true; } return false; },
  /** A bottom-bar tab (by its content-desc) once the bar has stopped moving (it shifts 5 → 3 tabs after location detection). */
  async tab(desc, { timeout = 40 } = {}) {
    let last = null;
    for (let i = 0; i < timeout; i++) {
      const n = await phone.nodes();
      const t = n.find((x) => x.desc === desc);
      if (t && !n.some((x) => /Detecting your location/.test(x.text)) && last && last.x === t.x) return t;
      last = t; await sleep(1000);
    }
    throw new Error('phone: tab not found ' + desc);
  },
  /** Hides the soft keyboard if it is up (Back closes only the keyboard). */
  async hideKeyboard() { if (/mInputShown=true/.test(sh('dumpsys input_method'))) await phone.back(600); },
  /** Logs the current user out (More → Settings → Logout) and lands on the guest Home. */
  async logout(code = '123321') {
    // back out of whatever covers the bottom bar (Pay passcode, Pay SMS code, a deeplinked screen)
    for (let i = 0; i < 5; i++) {
      const n = await phone.nodes();
      if (n.some((x) => x.desc === 'bottomBar_more_btn')) break;
      if (!n.some((x) => x.text || x.desc)) { sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`); await sleep(6000); continue; }
      sh('input keyevent 4'); await sleep(1500);
    }
    if (await phone.onPasscode()) await phone.passcode(code);
    const more = await phone.tab('bottomBar_more_btn');
    await phone.tap(more.x, more.y, 2000);
    await phone.tapText(/^(Settings|الإعدادات)$/);
    await phone.tapText(/^(Logout|تسجيل الخروج)$/);
    const ok = await phone.find(/^(Logout|Log out|Yes|تسجيل الخروج)$/, { timeout: 2500 });
    if (ok) await phone.tap(ok.x, ok.y, 3000);
    await sleep(4000);
  },
  /** Guest Home → More → Continue → phone → login code (Google Chat) → Home. phoneLocal like '1001001048'. */
  async login(phoneLocal) {
    const otp = require('../../mobile/otp_google_chat.js');
    if (!(await phone.find(/Log in or sign up/, { timeout: 2500 }))) { // logout sometimes lands here directly
      const more = await phone.tab('bottomBar_more_btn');
      await phone.tap(more.x, more.y, 2000);
      await phone.tapText(/^Continue$/);
      await sleep(1500);
    }
    const t0 = Date.now();
    await phone.text(phoneLocal);
    await phone.tapText(/^Next$/);
    await phone.find(/Verify your mobile number/, { timeout: 15000 });
    const c = await otp.fetchOtp('+20' + phoneLocal, { timeoutMs: 90000, notBefore: t0 - 3000 });
    await phone.text(c.otp);
    await sleep(9000);
  },
  /** Pay tab → passcode → Pay code (first Pay visit after a login) → Pay home. */
  async payGate(phoneLocal, code) {
    const otp = require('../../mobile/otp_google_chat.js');
    let pay = null, last = null;
    for (let i = 0; i < 30; i++) {
      const n = await phone.nodes();
      pay = n.find((x) => x.desc === 'bottomBar_pay_btn');
      if (pay && !n.some((x) => /Detecting your location/.test(x.text)) && last && last.x === pay.x) break;
      last = pay; await sleep(1000);
    }
    const t0 = Date.now();
    await phone.tap(pay.x, pay.y, 2500);
    if (await phone.onPasscode()) await phone.passcode(code);
    // After the passcode the app may ask for the Pay SMS code (first Pay visit after a login). The UI dump can stay STALE on
    // that screen (it kept listing the passcode keys), so decide by Google Chat instead: a NEW "BPay" code for this number
    // means the app is waiting for it.
    for (let attempt = 0; attempt < 3; attempt++) {
      const c = await otp.fetchOtp('+20' + phoneLocal, { timeoutMs: attempt ? 60000 : 30000, notBefore: t0 - 3000 });
      if (!c || !/BPay/i.test(c.text)) break;                       // no new Pay code: no code screen
      await sleep(1500);
      await phone.tap(150, 650, 700);                                // focus the first code box
      sh(`input text ${c.otp}`);
      if (await phone.find(/^Card balance$|^رصيد البطاقة$|^Wallet balance$|^Updates$/, { timeout: 15000 })) break;
      sh('input keyevent 67 67 67 67');
      const rs = await phone.find(/^Resend code$|^إعادة إرسال/, { timeout: 3000 });
      if (rs) await phone.tap(rs.x, rs.y, 1500);
    }
    await phone.hideKeyboard();
    await sleep(1500);
    if (!(await phone.find(/^Card balance$|^رصيد البطاقة$|^Wallet balance$|^Updates$/, { timeout: 8000 }))) throw new Error('phone: Pay home did not open for ' + phoneLocal);
  },
  /** Swipes the Updates carousel until a card whose text matches `re` sits in the middle (cards are ~900 px wide). */
  async swipeTo(re, { max = 6 } = {}) {
    for (let i = 0; i < max; i++) {
      const n = (await phone.nodes()).filter((x) => x.y > 1200 && x.y < 1550 && re.test(x.text || x.desc));
      const hit = n.sort((a, b) => Math.abs(a.x - 540) - Math.abs(b.x - 540))[0];
      if (hit && hit.x > 150 && hit.x < 930) return hit;
      const ltr = !(await phone.nodes()).some((x) => /التحديثات/.test(x.text));
      const goNext = !hit || (ltr ? hit.x >= 930 : hit.x <= 150);
      if (goNext === ltr) await phone.swipe(900, 1370, 180, 1370, 280, 1300); else await phone.swipe(180, 1370, 900, 1370, 280, 1300);
    }
    return null;
  },
  /** Pull-to-refresh on Pay home. */
  async refresh() { await phone.swipe(540, 700, 540, 1700, 500, 3500); },
};

/** Records the emulator screen with scrcpy, no window, no audio. start() resolves once recording runs. */
class PhoneRecorder {
  constructor(outFile) { this.outFile = outFile; }
  async start() {
    fs.rmSync(this.outFile, { force: true });
    this.proc = spawn('scrcpy', ['-s', SERIAL, '--no-playback', '--no-window', '--no-audio', '--max-fps=30', '--video-bit-rate=12M', '--record', this.outFile],
      { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ADB } });
    let log = '';
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('scrcpy did not start recording: ' + log.slice(-400))), 20000);
      const on = (d) => { log += d; if (!this.tDev && /Recording started|Device:/i.test(log)) { this.tDev = Date.now(); clearTimeout(to); setTimeout(resolve, 1500); } }; // frames only flow on change: don't wait for one
      this.proc.stdout.on('data', on); this.proc.stderr.on('data', on);
      this.proc.on('exit', (c) => { clearTimeout(to); reject(new Error('scrcpy exited ' + c + ': ' + log.slice(-400))); });
    });
    this.t0 = this.tDev + 300; // video t=0 ≈ the first frame, sent right after the device handshake
    return this;
  }
  async stop() {
    await new Promise((r) => { this.proc.removeAllListeners('exit'); this.proc.on('exit', r); this.proc.kill('SIGINT'); setTimeout(r, 8000); });
    return { file: this.outFile, t0: this.t0 };
  }
}

module.exports = { phone, PhoneRecorder, adb, sh, SERIAL, PKG };
