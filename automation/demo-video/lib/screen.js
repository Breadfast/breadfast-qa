'use strict';
/**
 * Screen recorder (ffmpeg avfoundation) cropped to the 16:9 stage, plus a timeline of captions and
 * speed-ups logged against the recording clock. Needs Screen Recording permission for the host app.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const { STAGE } = require('./macos');

const SCALE = 2; // retina

class Recorder {
  constructor(outFile) {
    this.outFile = outFile;
    this.events = [];
    this.t0 = null;
    this.proc = null;
  }

  async start() {
    // an untouched Mac dims and sleeps the display mid-take (seen 2026-12-17): keep it awake while recording
    this.awake = spawn('caffeinate', ['-d', '-i', '-u'], { stdio: 'ignore' });
    const crop = `crop=${STAGE.w * SCALE}:${STAGE.h * SCALE}:${STAGE.x * SCALE}:${STAGE.y * SCALE}`;
    this.proc = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-stats',
      '-f', 'avfoundation', '-pixel_format', 'nv12', '-capture_cursor', '0', '-framerate', '30', '-i', '1:none',
      '-vf', crop, '-c:v', 'h264_videotoolbox', '-b:v', '16M', '-pix_fmt', 'yuv420p', this.outFile],
    { stdio: ['pipe', 'ignore', 'pipe'] });
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('ffmpeg produced no frames in 15s (Screen Recording permission?)')), 15000);
      this.proc.stderr.on('data', (d) => {
        if (!this.t0 && /frame=\s*\d+/.test(String(d))) { this.t0 = Date.now() - 400; clearTimeout(to); resolve(); }
      });
      this.proc.on('exit', (c) => { if (!this.t0) { clearTimeout(to); reject(new Error('ffmpeg exited ' + c)); } });
    });
    return this;
  }

  now() { return (Date.now() - this.t0) / 1000; }

  /** Caption shown from now until the next caption (or `clear()`). */
  caption(text, sub = '') { this.events.push({ t: this.now(), type: 'caption', text, sub }); }
  clear() { this.events.push({ t: this.now(), type: 'caption', text: '' }); }
  /** A narration line that starts now (the audio is mixed in at compose time). */
  voice(file, dur, key) { this.events.push({ t: this.now(), type: 'voice', file, dur, key }); }
  /** Everything from now until `normal()` plays `factor`× faster (waits, page loads). */
  fast(factor = 6) { this.events.push({ t: this.now(), type: 'speed', factor }); }
  normal() { this.events.push({ t: this.now(), type: 'speed', factor: 1 }); }

  async stop() {
    const end = this.now();
    this.events.push({ t: end, type: 'end' });
    await new Promise((r) => { this.proc.on('exit', r); this.proc.stdin.write('q'); });
    if (this.awake) this.awake.kill();
    fs.writeFileSync(this.outFile.replace(/\.\w+$/, '.timeline.json'), JSON.stringify(this.events, null, 1));
    return { file: this.outFile, events: this.events, duration: end };
  }
}

module.exports = { Recorder };
