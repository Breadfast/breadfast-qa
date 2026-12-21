'use strict';
/**
 * macOS desktop helpers for demo recording: window placement, focus, clipboard, keystrokes.
 * Needs Accessibility permission for the app that runs node (System Settings → Privacy & Security).
 */
const { execFileSync } = require('child_process');

/** The 16:9 stage every recorded window is placed in, in screen POINTS (top-left origin). */
const STAGE = { x: 0, y: 30, w: 1352, h: 760 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function osa(script) {
  return execFileSync('osascript', ['-e', script], { encoding: 'utf8', timeout: 30000 }).trim();
}

/** Bring a process (matched by name substring) to the front and place its front window on the stage. */
function focus(procMatch, { place = true } = {}) {
  const r = STAGE;
  return osa(`tell application "System Events"
    set p to first process whose name contains "${procMatch}"
    set frontmost of p to true
    delay 0.3
    ${place ? `tell p to set position of window 1 to {${r.x}, ${r.y}}
    tell p to set size of window 1 to {${r.w}, ${r.h}}` : ''}
  end tell`);
}

/** Same as focus(), for the Chromium whose --user-data-dir is `profile` (several may be running). */
function focusChrome(profile, { place = true } = {}) {
  const ps = execFileSync('ps', ['-axo', 'pid=,args='], { encoding: 'utf8' }).split('\n');
  const line = ps.find((l) => l.includes(`--user-data-dir=${profile}`) && !l.includes('--type='));
  if (!line) throw new Error('no Chromium running with profile ' + profile);
  const pid = parseInt(line.trim(), 10);
  const r = STAGE;
  return osa(`tell application "System Events"
    set p to first process whose unix id is ${pid}
    set frontmost of p to true
    delay 0.3
    ${place ? `tell p to set position of window 1 to {${r.x}, ${r.y}}
    tell p to set size of window 1 to {${r.w}, ${r.h}}` : ''}
  end tell`);
}

function setClipboard(text) {
  execFileSync('pbcopy', { input: text });
}

/** keystroke "k" using {command down,...}; mods: ['command','shift','option','control'] */
function key(k, mods = []) {
  const using = mods.length ? ` using {${mods.map((m) => m + ' down').join(', ')}}` : '';
  osa(`tell application "System Events" to keystroke "${k}"${using}`);
}

/** key code (e.g. 36 = return, 53 = escape, 51 = delete, 125 = down arrow) */
function keyCode(code, mods = []) {
  const using = mods.length ? ` using {${mods.map((m) => m + ' down').join(', ')}}` : '';
  osa(`tell application "System Events" to key code ${code}${using}`);
}

/** Type text with a human cadence (ASCII only). */
async function typeText(text, cps = 22) {
  for (const ch of text) {
    const esc = ch === '"' ? '\\"' : ch === '\\' ? '\\\\' : ch;
    osa(`tell application "System Events" to keystroke "${esc}"`);
    await sleep(1000 / cps);
  }
}

module.exports = { STAGE, osa, focus, focusChrome, setClipboard, key, keyCode, typeText, sleep };
