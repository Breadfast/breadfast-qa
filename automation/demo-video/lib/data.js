'use strict';
/**
 * Back-end levers and oracles for the subscription demos: the card DB, the billing sweep, the panel API.
 * Every write is logged with its target so the run log shows exactly what the demo changed on testing.
 */
const path = require('path');
const R = path.resolve(__dirname, '../..') + '/';
const cred = require(R + 'config/credentials.js');
const DbHelper = require(R + 'helpers/DbHelper.js');
const { load } = require(R + 'helpers/PropertiesReader');
const fw = require(R + 'config/framework.js');

const k = load(fw.environmentsFile('cardServiceConfigs_testing.properties'));
const PANEL = k.cardServicesAdminPanelBaseURL.replace(/\/+$/, '');
const API = k.cardServicesBaseURL.replace(/\/+$/, '') + '/api/v1/web';
const SWEEP_URL = `${API}/test?cronJobType=subscriptionBillingSweep`;

let db; let token;
async function DB() { if (!db) { db = new DbHelper(cred.cardDb.config()); await db.connect(); } return db; }
const q = async (s, p) => (await DB()).query(s, p);
const day = (d) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : null);

/** One panel login per process (the login endpoint throttles bursts). */
async function panelToken() {
  if (token) return token;
  const r = await fetch(API + '/user/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: k.adminUserName, password: k.adminPassword }) });
  const j = await r.json();
  if (!j.token) throw new Error('panel login failed: ' + JSON.stringify(j).slice(0, 200));
  token = j.token; return token;
}

/** Runs the real billing sweep (it processes EVERY eligible subscription on testing). */
async function sweep() {
  const headers = cred.cardCron.headers();
  const t = Date.now();
  const r = await fetch(SWEEP_URL, { headers });
  const body = await r.text();
  console.log(`[sweep] HTTP ${r.status} in ${Date.now() - t}ms — ${body.slice(0, 80)}`);
  return { status: r.status, body, ms: Date.now() - t, url: SWEEP_URL, headers };
}

async function state(uid) {
  const s = (await q('SELECT id, current_billing_status st, next_billing_date nb, last_billing_date lb, is_active FROM subscriptions WHERE user_id = ?', [uid]))[0];
  const w = (await q('SELECT status, current_balance bal, mobile_number m, fname, lname FROM wallet_users WHERE id = ?', [uid]))[0];
  const cycles = await q('SELECT id, status, cycle_date, status_reason FROM subscription_cycles WHERE user_id = ? ORDER BY cycle_date, id', [uid]);
  const card = (await q('SELECT externalId ext, cardToken bcid, deletedAt, closing_reason_id FROM Cards WHERE walletUserId = ? ORDER BY createdAt DESC LIMIT 1', [uid]))[0];
  return { sub: s && { ...s, nb: day(s.nb), lb: day(s.lb) }, wallet: w, cycles: cycles.map((c) => ({ ...c, cycle_date: day(c.cycle_date) })), card };
}

async function logState(label, uid) {
  const s = await state(uid);
  console.log(`[${label}] status=${s.sub.st} next=${s.sub.nb} last=${s.sub.lb} wallet=${s.wallet.status} bal=${s.wallet.bal}`
    + ` cycles=${s.cycles.map((c) => c.cycle_date + ':' + c.status).join(',') || '-'} cardDeleted=${!!(s.card && s.card.deletedAt)}`);
  return s;
}

/** Waits until `pred(state)` is true (sweep and advice processing are asynchronous). */
async function waitFor(uid, pred, { timeout = 60000, label = 'state' } = {}) {
  const end = Date.now() + timeout; let s;
  while (Date.now() < end) { s = await state(uid); if (pred(s)) return s; await new Promise((r) => setTimeout(r, 2000)); }
  throw new Error(`timeout waiting for ${label}; last: ${JSON.stringify(s.sub)} cycles=${s.cycles.length}`);
}

/** A clean demo user: Active wallet, live card on the real-MDP pool, free trial, low balance, no cycles, no entitlement. */
async function pickCleanUsers(n, exclude = []) {
  const rows = await q(`SELECT s.user_id uid, w.mobile_number m, c.externalId ext, c.cardToken bcid, CONCAT(w.fname,' ',w.lname) name
    FROM subscriptions s JOIN wallet_users w ON w.id=s.user_id JOIN Cards c ON c.walletUserId=s.user_id AND c.deletedAt IS NULL
    WHERE w.status='Active' AND s.is_active=1 AND s.current_billing_status='free-trial' AND w.current_balance<50
      AND c.externalId LIKE '1000021716%'
      AND NOT EXISTS (SELECT 1 FROM subscription_cycles x WHERE x.user_id=s.user_id)
      AND NOT EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id=s.user_id)
    ORDER BY s.createdAt DESC LIMIT 20`);
  return rows.filter((r) => !exclude.includes(r.uid)).slice(0, n);
}

async function close() { if (db) await db.close(); db = null; }

module.exports = { k, PANEL, API, SWEEP_URL, q, day, panelToken, sweep, state, logState, waitFor, pickCleanUsers, close, cred };
