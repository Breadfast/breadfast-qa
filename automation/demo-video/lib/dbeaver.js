'use strict';
/**
 * Drives the running DBeaver app on camera: one SQL editor, each step pasted and executed so the viewer
 * sees the statement and its result grid. DBeaver must already have the card_hades_testing connection
 * selected (toolbar shows card_hades_testing / cards_hades_testing) with Auto-commit on.
 */
const mac = require('./macos');

const PROC = 'dbeaver';

async function bringUp() {
  mac.focus(PROC);
  await mac.sleep(600);
}

function windowTitle() {
  return mac.osa(`tell application "System Events" to get name of window 1 of (first process whose name contains "${PROC}")`);
}

/**
 * SAFETY: every paste/execute is refused unless DBeaver's active editor is an SQL script. A paste into a
 * focused data grid writes pending edits into every selected cell (seen 2026-11-25 on `entitlements`).
 */
function assertScriptFocused() {
  const t = windowTitle();
  if (!/Script/i.test(t)) throw new Error(`DBeaver active editor is "${t}", not an SQL script — refusing to type into it`);
  return t;
}

function menu(item) {
  mac.osa(`tell application "System Events" to tell (first process whose name contains "${PROC}")
    click menu item "${item}" of menu 1 of menu bar item "SQL Editor" of menu bar 1
  end tell`);
}

/** Opens a fresh SQL script bound to the active connection (menu SQL Editor → New SQL script). */
async function newScript() {
  await bringUp();
  mac.osa(`tell application "System Events" to tell (first process whose name contains "${PROC}")
    click menu item "New SQL script" of menu 1 of menu bar item "SQL Editor" of menu bar 1
  end tell`);
  await mac.sleep(2500);
  const t = assertScriptFocused();
  await run('USE cards_hades_testing;', { settle: 1500 }); // a new script opens with no default schema
  return t;
}

/**
 * Replaces the editor text with `sql` and executes the statement under the cursor (⌘↵).
 * Put a `-- comment` header in the sql: it is the on-screen narration inside DBeaver.
 */
async function run(sql, { settle = 2500 } = {}) {
  await bringUp();
  assertScriptFocused();
  mac.key('a', ['command']);
  await mac.sleep(150);
  mac.setClipboard(sql.trim() + '\n');
  mac.key('v', ['command']);
  await mac.sleep(700);
  // cursor sits after the trailing newline; move up into the statement before executing
  mac.keyCode(126); // up arrow
  await mac.sleep(200);
  menu('Execute SQL query'); // ⌘↵ sent via System Events does not reach DBeaver's editor
  await mac.sleep(settle);
}

module.exports = { bringUp, newScript, run, windowTitle, assertScriptFocused, PROC };
