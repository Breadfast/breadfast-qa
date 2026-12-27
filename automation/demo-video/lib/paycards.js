'use strict';
/**
 * Pay notification-cards dashboard (PRD B10-61975, pay-banners-testing) for the demo videos:
 * on-camera UI helpers + an off-camera API client for setting up cards.
 * The UI sits behind Google IAP: the demo profile (.auth/demo-chrome-profile) must hold a Google session.
 * Dashboard tokens live ~15 min, so the API client logs in again on any 401.
 */
const fs = require('fs');
const path = require('path');
const b = require('./browser');
const { sleep } = require('./macos');
const L = require('../../config/credentials.local.js');

const URL = (L.payBannersUrl || 'https://pay-banners-testing.breadfast.tech').replace(/\/$/, '');
const API = URL + '/api';
const ACCOUNTS = {
  a: { user: L.payBannersAutoAUsername, pass: L.payBannersAutoAPassword },
  b: { user: L.payBannersAutoBUsername, pass: L.payBannersAutoBPassword },
};

// ---------------------------------------------------------------- UI

async function gotoLogin(page) {
  await page.goto(URL + '/login');
  await page.locator('#username').waitFor({ timeout: 30000 });
  await sleep(600);
  await b.ensureDemo(page);
}

/** Logs in through the form with on-screen typing. */
async function login(page, who = 'a', { typed = true } = {}) {
  const acc = ACCOUNTS[who];
  if (!/\/login/.test(page.url())) await gotoLogin(page);
  if (typed) {
    await b.type(page, page.locator('#username'), acc.user);
    await b.type(page, page.locator('input[type=password]'), acc.pass, { delay: 55 });
    await b.click(page, page.getByRole('button', { name: /^\s*Login\s*$/ }));
  } else {
    await page.locator('#username').fill(acc.user);
    await page.locator('input[type=password]').fill(acc.pass);
    await page.getByRole('button', { name: /^\s*Login\s*$/ }).click();
  }
  await page.waitForURL(/\/cards/, { timeout: 30000 });
  page.__loginAt = Date.now();
  await page.waitForLoadState('networkidle').catch(() => {});
  await sleep(1200);
  await b.ensureDemo(page);
}

async function logout(page) {
  await b.click(page, page.locator('app-user-menu button.profile'), { after: 700 });
  await b.click(page, page.getByRole('menuitem', { name: /Log ?out/i }), { after: 400 });
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await sleep(900);
  await b.ensureDemo(page);
}

/** Opens the cards list (optionally a tab) with a fresh fetch. */
/** Goes to a dashboard URL; if the ~15 min token has lapsed and it lands on /login, signs in again and retries. */
async function goAuthed(page, url, who = 'a') {
  if (page.__loginAt && Date.now() - page.__loginAt > 11 * 60e3) { // token lives ~15 min: renew before it lapses mid-step
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await gotoLogin(page);
    await login(page, who, { typed: false });
  }
  await page.goto(url);
  await page.waitForLoadState('networkidle').catch(() => {});
  // the expired-token redirect lands after the page's first API call 401s, so wait for content OR the login form
  const ready = page.locator('[role=tab], #card-name, table, app-empty-state, #username').first();
  await ready.waitFor({ timeout: 20000 }).catch(() => {});
  await sleep(300);
  if (/\/login/.test(page.url()) || await page.locator('#username').isVisible().catch(() => false)) {
    await page.locator('#username').waitFor({ timeout: 30000 });
    await login(page, who, { typed: false });
    await page.goto(url);
    await page.waitForLoadState('networkidle').catch(() => {});
  }
}

async function openList(page, tabName) {
  await goAuthed(page, URL + '/cards');
  await page.locator('table, .empty, app-empty-state').first().waitFor({ timeout: 30000 }).catch(() => {});
  await sleep(900);
  await b.ensureDemo(page);
  if (tabName) await listTab(page, tabName);
}

async function listTab(page, name) {
  await b.click(page, page.getByRole('tab', { name: new RegExp(`^\\s*${name}\\s*$`) }).first(), { after: 300 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await sleep(1200);
}

/** The list row for a card id. */
const row = (page, id) => page.locator('tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^\\s*${id}\\s*$`) }) }).first();

// ---------------------------------------------------------------- card editor (Create / Edit / Duplicate)

const ed = {
  /** The editor's action button ('Publish' | 'Save as draft' | 'Save' | 'Cancel edit'); the top bar copy by default. */
  btn: (page, name, which = 'first') => {
    const l = page.locator('app-card-editor-page button', { hasText: new RegExp(`^\\s*${name}\\s*$`) });
    return which === 'last' ? l.last() : l.first();
  },
  tile: (page, type) => page.locator('label.tile').filter({ has: page.locator(`.tile-title:text-is("${type}")`) }).first(),
  preview: (page, lang) => page.locator(`app-card-preview[lang=${lang}]`),
  previewPanel: (page) => page.locator('app-card-preview-panel'),
  section: (page, titleId) => page.locator(`#${titleId}`).locator('xpath=..'),
  imageField: (page, idx) => page.locator('app-card-image-field').nth(idx),
  ff: (page, id) => page.locator(`#${id}`).locator('xpath=ancestor::mat-form-field[1]'),
  /** The whole labelled field block (label + input + hints) around an input id. */
  field: (page, id) => page.locator(`#${id}`).locator('xpath=ancestor::*[contains(@class,"bf-field")][1]'),
};

const uiDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${m}/${dd}/${y}`; };

/** Sets a schedule date + time the way a person's entry commits (one input event + blur); cursor moves to each field. */
async function setDate(page, which, d, t) {
  for (const [id, v] of [[`${which}-date`, uiDate(d)], [`${which}-time`, t]]) {
    const el = page.locator('#' + id);
    await b.pointAt(page, el, { wait: 450 }); // no click: a click opens the time-picker list over the form
    await el.fill(v);
    await el.blur();
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(450);
  }
}

/** Adds an image to Image EN (0) / AR (1) through the dialog: 'upload' (file chooser) or 'drop' (drag and drop). */
async function addImage(page, idx, file, how = 'upload', { keepOpen = false } = {}) {
  const dlg = page.locator('[role=dialog]');
  if (!(await dlg.count())) {
    await b.click(page, ed.imageField(page, idx).locator('button', { hasText: 'Add Image' }), { after: 700 });
  }
  if (how === 'upload') {
    const btn = dlg.locator('button', { hasText: 'Upload image' });
    await b.pointAt(page, btn);
    await page.evaluate(() => { const c = document.getElementById('__dc'); if (c) { const r = c.getBoundingClientRect(); window.__demo.ripple(r.x + 3, r.y + 2); } });
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), btn.click()]);
    await fc.setFiles(file);
  } else {
    const buf = fs.readFileSync(file).toString('base64');
    const name = path.basename(file);
    const type = name.endsWith('.png') ? 'image/png' : name.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';
    const dt = await page.evaluateHandle(([b64, n, t]) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const d = new DataTransfer(); d.items.add(new File([u], n, { type: t })); return d; }, [buf, name, type]);
    const dz = dlg.locator('.drop-zone');
    await b.pointAt(page, dz);
    await dz.dispatchEvent('dragenter', { dataTransfer: dt });
    await dz.dispatchEvent('dragover', { dataTransfer: dt });
    await sleep(900);
    await dz.dispatchEvent('drop', { dataTransfer: dt });
  }
  if (keepOpen) { await sleep(1800); return; }
  await dlg.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await sleep(900);
}

async function toast(page) {
  const t = page.locator('mat-snack-bar-container, .mat-mdc-snack-bar-container').first();
  await t.waitFor({ timeout: 10000 });
  return t;
}

// ---------------------------------------------------------------- API (off camera)

const tok = {};
async function apiLogin(who = 'a') {
  const r = await fetch(`${API}/v1/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: ACCOUNTS[who].user, password: ACCOUNTS[who].pass }),
  });
  if (r.status !== 200) throw new Error(`dashboard login ${who}: ${r.status} ${await r.text()}`);
  tok[who] = (await r.json()).access_token;
  return tok[who];
}
async function call(method, p, body, who = 'a') {
  if (!tok[who]) await apiLogin(who);
  const isForm = body instanceof FormData;
  const go = () => fetch(API + p, {
    method,
    headers: { authorization: 'Bearer ' + tok[who], ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  let r = await go();
  if (r.status === 401) { await apiLogin(who); r = await go(); }
  const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch { /* not json */ }
  return { status: r.status, json, txt };
}
const api = {
  get: (id) => call('GET', `/admin/v1/cards/${id}`),
  list: (q = {}) => call('GET', '/admin/v1/cards?' + new URLSearchParams(q)),
  create: (body) => call('POST', '/admin/v1/cards', body),
  patch: (id, body) => call('PATCH', `/admin/v1/cards/${id}`, body),
  del: (id) => call('DELETE', `/admin/v1/cards/${id}`),
  end: (id) => call('POST', `/admin/v1/cards/${id}/end`),
  slots: () => call('GET', '/admin/v1/cards/slots'),
  async upload(file) {
    const fd = new FormData(); const name = path.basename(file);
    fd.append('file', new Blob([fs.readFileSync(file)], { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' }), name);
    return call('POST', '/admin/v1/uploads/card-images', fd);
  },
  /** Every card (all statuses) whose name contains `needle`. */
  async findAll(needle = '', tab = 'all') {
    const out = [];
    for (let p = 1; p < 60; p++) {
      const r = await api.list({ tab, ...(needle ? { name: needle } : {}), page: p });
      const items = r.json?.items || r.json?.data || [];
      out.push(...items);
      if (items.length < 15) break;
    }
    return out;
  },
};

/** Cairo wall-clock 'YYYY-MM-DD' + 'HH:MM' → ISO with Cairo's offset on that date. */
function cairo(d, hm) {
  const guess = new Date(`${d}T${hm}:00Z`);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', timeZoneName: 'shortOffset' }).formatToParts(guess);
  const off = (parts.find((x) => x.type === 'timeZoneName').value.match(/GMT([+-]\d+)/) || [0, '+2'])[1];
  const h = String(Math.abs(+off)).padStart(2, '0');
  return `${d}T${hm}:00${+off < 0 ? '-' : '+'}${h}:00`;
}


// ---------------------------------------------------------------- seeding (off camera)

const ILL = { outage: 1, announcement: 2, new_feature: 3 };
const CONTENT = {
  outage: { header_en: 'Card payments delayed', header_ar: 'تأخير في مدفوعات الكارت', subheader_en: 'We are fixing it, back to normal within 2 hours', subheader_ar: 'بنصلح المشكلة وهترجع طبيعية خلال ساعتين' },
  announcement: { header_en: 'New card benefits', header_ar: 'مزايا جديدة للكارت', subheader_en: 'Enjoy more cashback on every purchase this month', subheader_ar: 'استمتع بكاش باك أكتر على كل عملية الشهر ده' },
  new_feature: { header_en: 'Split bills is here', header_ar: 'تقسيم الفاتورة وصل', subheader_en: 'Share any card payment with friends in two taps', subheader_ar: 'قسّم أي دفعة بالكارت مع صحابك في خطوتين' },
  commercial: { header_en: '30% off coffee', header_ar: 'خصم 30% على القهوة', subheader_en: 'Pay with your Breadfast card at partner cafes', subheader_ar: 'ادفع بكارت بريدفاست في الكافيهات المشاركة' },
};
const BUTTON = { enabled: true, name_en: 'See perks', name_ar: 'شوف المزايا', deeplink: 'breadfast://pay/perks' };

/** A CreateCard body. `start`/`end` are ISO strings; action 'publish' | 'draft'. */
function cardBody({ name, type = 'announcement', start, end, action = 'publish', content, button, image }) {
  if (type === 'spend_tracker') return { name, type, starts_at: start, ends_at: end, content: null, button: null, image: null, action };
  return {
    name, type, starts_at: start, ends_at: end, action,
    content: content || CONTENT[type],
    button: button === undefined ? BUTTON : button,
    image: image || (type === 'commercial' ? { illustration_id: null, image_en_url: null, image_ar_url: null } : { illustration_id: ILL[type], image_en_url: null, image_ar_url: null }),
  };
}
async function seed(opts) {
  const r = await api.create(cardBody(opts));
  if (r.status >= 300) throw new Error(`seed ${opts.name}: ${r.status} ${r.txt.slice(0, 300)}`);
  return r.json;
}
/** Cairo date 'YYYY-MM-DD' n days from today. */
function day(n = 0) {
  const d = new Date(Date.now() + n * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
}

module.exports = { ed, setDate, addImage, toast, uiDate, ILL, CONTENT, BUTTON, cardBody, seed, day, URL, API, ACCOUNTS, gotoLogin, goAuthed, login, logout, openList, listTab, row, api, apiLogin, cairo };
