'use strict';
/**
 * Voice-over for the demos: synthesizes every narration line BEFORE the take (Kokoro, offline), so speaking costs no
 * time on camera, then times each line against the recording clock.
 *   const vo = await prepare({ key: 'text', ... });   // → { key: { file, dur } }
 * Cache: ~/.local/share/demo-tts/cache/<sha1(voice|speed|text)>.wav
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const HOME = path.join(os.homedir(), '.local/share/demo-tts');
const PY = path.join(HOME, 'venv/bin/python');
const CACHE = path.join(HOME, 'cache');
const SCRIPT = path.join(__dirname, '../tts/kokoro_tts.py');
const VOICE = process.env.DEMO_VOICE || 'af_heart'; // operator pick 2026-12-21
const SPEED = +(process.env.DEMO_VOICE_SPEED || 1.0);

const dur = (f) => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim();

async function prepare(lines, { voice = VOICE, speed = SPEED } = {}) {
  fs.mkdirSync(CACHE, { recursive: true });
  const out = {}, jobs = [];
  for (const [key, text] of Object.entries(lines)) {
    const file = path.join(CACHE, crypto.createHash('sha1').update(`${voice}|${speed}|${text}`).digest('hex') + '.wav');
    out[key] = { file, text };
    if (!fs.existsSync(file)) jobs.push({ text, out: file, voice, speed });
  }
  if (jobs.length) {
    const list = path.join(CACHE, `batch-${process.pid}.json`);
    fs.writeFileSync(list, JSON.stringify(jobs));
    execFileSync(PY, [SCRIPT, '--batch', list], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 30 * 60000 });
    fs.rmSync(list, { force: true });
  }
  for (const v of Object.values(out)) v.dur = dur(v.file);
  return out;
}

module.exports = { prepare, VOICE };
