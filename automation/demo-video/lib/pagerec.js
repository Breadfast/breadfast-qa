'use strict';
/**
 * Records a Playwright PAGE (not the screen) through the Chrome DevTools screencast, so a take is immune to whatever
 * else happens on the Mac: other windows, notifications, display sleep. Works headless.
 * Same timeline API as screen.js's Recorder (caption / clear / fast / normal / now / stop), plus follow(page) to move
 * the recording to another tab. Frames arrive only when the page changes; stop() turns them into a 30 fps MP4.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

class PageRecorder {
  constructor(outFile, page) {
    this.outFile = outFile;
    this.page = page;
    this.events = [];
    this.frames = []; // { file, ts } — ts in ms, wall clock
    this.dir = outFile.replace(/\.\w+$/, '_frames');
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.t0 = null;
    this.n = 0;
  }

  async _attach(page) {
    this.page = page;
    this.cdp = await page.context().newCDPSession(page);
    this.cdp.on('Page.screencastFrame', async (f) => {
      const file = path.join(this.dir, `f${String(++this.n).padStart(6, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
      this.frames.push({ file, ts: f.metadata.timestamp * 1000 });
      try { await this.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch { /* detached */ }
    });
    const vp = page.viewportSize() || { width: 1352, height: 760 };
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: vp.width * 2, maxHeight: vp.height * 2, everyNthFrame: 1 });
  }

  async _detach() {
    if (!this.cdp) return;
    try { await this.cdp.send('Page.stopScreencast'); } catch { /* page closed */ }
    try { await this.cdp.detach(); } catch { /* already */ }
    this.cdp = null;
  }

  async start() {
    await this._attach(this.page);
    // nudge a repaint so the first frame arrives at once
    await this.page.evaluate(() => { document.body.style.outline = '0 solid transparent'; requestAnimationFrame(() => { document.body.style.outline = ''; }); }).catch(() => {});
    for (let i = 0; i < 50 && !this.frames.length; i++) await new Promise((r) => setTimeout(r, 100));
    this.t0 = this.frames.length ? this.frames[0].ts : Date.now();
    return this;
  }

  /** Continue the recording on another page (e.g. a new tab). */
  async follow(page) {
    await this._detach();
    await this._attach(page);
  }

  now() { return (Date.now() - this.t0) / 1000; }
  caption(text, sub = '') { this.events.push({ t: this.now(), type: 'caption', text, sub }); }
  clear() { this.events.push({ t: this.now(), type: 'caption', text: '' }); }
  /** A narration line that starts now (the audio is mixed in at compose time). */
  voice(file, dur, key) { this.events.push({ t: this.now(), type: 'voice', file, dur, key }); }
  fast(factor = 6) { this.events.push({ t: this.now(), type: 'speed', factor }); }
  normal() { this.events.push({ t: this.now(), type: 'speed', factor: 1 }); }

  async stop() {
    await new Promise((r) => setTimeout(r, 600)); // hold the last state a moment
    const end = this.now();
    await this._detach();
    this.events.push({ t: end, type: 'end' });
    // concat list: each frame lasts until the next one (or the end)
    const fr = this.frames.filter((f) => f.ts >= this.t0 - 1);
    const lines = [];
    for (let i = 0; i < fr.length; i++) {
      const next = i + 1 < fr.length ? fr[i + 1].ts : this.t0 + end * 1000;
      const dur = Math.max(0.001, (next - fr[i].ts) / 1000);
      lines.push(`file '${fr[i].file}'`, `duration ${dur.toFixed(4)}`);
    }
    lines.push(`file '${fr[fr.length - 1].file}'`); // concat demuxer needs the last file twice
    const list = path.join(this.dir, 'list.txt');
    fs.writeFileSync(list, lines.join('\n'));
    execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
      '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', this.outFile]);
    fs.writeFileSync(this.outFile.replace(/\.\w+$/, '.timeline.json'), JSON.stringify(this.events, null, 1));
    fs.rmSync(this.dir, { recursive: true, force: true });
    return { file: this.outFile, events: this.events, duration: end };
  }
}

module.exports = { PageRecorder };
