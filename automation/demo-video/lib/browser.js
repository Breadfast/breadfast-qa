'use strict';
/**
 * Headed Chromium on the recording stage, with an on-screen cursor, highlight boxes and human-speed typing,
 * so a Playwright-driven session reads like a person using the app.
 */
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/playwright'));
const { STAGE, sleep } = require('./macos');

const PROFILE = path.resolve(__dirname, '../../../.auth/demo-chrome-profile');
const ACCENT = '#E6007E';

const INIT = `(() => {
  if (window.__demo) return;
  const css = document.createElement('style');
  css.textContent = \`
    #__dc{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;
      transition:transform .55s cubic-bezier(.4,.0,.2,1);transform:translate(-60px,-60px)}
    #__dc svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
    .__dr{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;z-index:2147483646;
      pointer-events:none;border:3px solid ${ACCENT};animation:__dr .6s ease-out forwards}
    @keyframes __dr{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}
    .__dh{position:fixed;z-index:2147483645;pointer-events:none;border:4px solid ${ACCENT};border-radius:10px;
      box-shadow:0 0 0 9999px rgba(15,10,25,.28),0 0 18px rgba(230,0,126,.55);animation:__dh .35s ease-out}
    .__dh b{position:absolute;left:-4px;top:-34px;background:${ACCENT};color:#fff;font:600 15px/1 -apple-system,Helvetica,Arial;
      padding:7px 10px;border-radius:7px;white-space:nowrap}
    .__dh.__below b{top:auto;bottom:-34px}
    @keyframes __dh{from{opacity:0;transform:scale(1.06)}to{opacity:1;transform:scale(1)}}\`;
  const mount = () => {
    if (!document.body) return setTimeout(mount, 50);
    document.head.appendChild(css);
    const c = document.createElement('div'); c.id = '__dc';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 10-7 1.4L15.6 21l-3 1.4L9 14.8 4 19z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
  };
  mount();
  window.__demo = {
    move(x, y) { const c = document.getElementById('__dc'); if (c) c.style.transform = 'translate(' + (x - 3) + 'px,' + (y - 2) + 'px)'; },
    ripple(x, y) { const r = document.createElement('div'); r.className = '__dr'; r.style.left = x + 'px'; r.style.top = y + 'px';
      document.body.appendChild(r); setTimeout(() => r.remove(), 700); },
    highlight(b, label, below) { window.__demo.unhighlight(); const h = document.createElement('div'); h.className = '__dh' + (below ? ' __below' : '');
      const pad = 6; Object.assign(h.style, { left: (b.x - pad) + 'px', top: (b.y - pad) + 'px', width: (b.width + pad * 2) + 'px', height: (b.height + pad * 2) + 'px' });
      if (label) { const t = document.createElement('b'); t.textContent = label; h.appendChild(t); }
      h.id = '__dhl'; document.body.appendChild(h);
      const t = h.querySelector('b'); if (t && t.getBoundingClientRect().right > window.innerWidth - 8) { t.style.left = 'auto'; t.style.right = '-4px'; } },
    unhighlight() { const h = document.getElementById('__dhl'); if (h) h.remove(); },
  };
})();`;

async function launch({ profile = process.env.DEMO_PROFILE || PROFILE, headless = false } = {}) {
  const ctx = await chromium.launchPersistentContext(profile, {
    headless, viewport: headless ? { width: STAGE.w, height: STAGE.h } : null, ...(headless ? { deviceScaleFactor: 2 } : {}), acceptDownloads: true, bypassCSP: true, // pay-banners' CSP blocks the injected overlay styles
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--window-position=${STAGE.x},${STAGE.y}`, `--window-size=${STAGE.w},${STAGE.h}`, '--disable-infobars',
      '--no-first-run', '--disable-features=Translate,DownloadBubble,PasswordManagerOnboarding,PasswordLeakDetection', '--disable-save-password-bubble', '--hide-crash-restore-bubble'],
  });
  await ctx.addInitScript(INIT);
  return ctx;
}

async function ensureDemo(page) {
  if (!(await page.evaluate(() => !!window.__demo).catch(() => false))) await page.evaluate(INIT);
}

/** Moves the on-screen cursor to the element's centre (scrolling it into view first). */
async function pointAt(page, locator, { wait = 650 } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await ensureDemo(page);
  const b = await locator.boundingBox();
  if (!b) throw new Error('pointAt: element has no box');
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.evaluate(([x, y]) => window.__demo.move(x, y), [x, y]);
  await sleep(wait);
  return { x, y };
}

async function click(page, locator, opts = {}) {
  if (!opts.keepHighlight) await unhighlight(page); // a box left over from the last beat would point at stale UI
  const { x, y } = await pointAt(page, locator, opts);
  await page.evaluate(([x, y]) => window.__demo.ripple(x, y), [x, y]);
  await sleep(120);
  await locator.click(opts.force ? { force: true } : {});
  await sleep(opts.after ?? 500);
}

async function type(page, locator, text, { delay = 75 } = {}) {
  await click(page, locator, { after: 200 });
  await locator.fill('');
  await locator.pressSequentially(String(text), { delay });
  await sleep(350);
}

/** Highlights an element with a label; stays until the next highlight or `unhighlight`. */
async function highlight(page, locator, label = '', { hold = 2200, below = false } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await ensureDemo(page);
  const b = await locator.boundingBox();
  if (!b) throw new Error('highlight: element has no box');
  await page.evaluate(([b, l, below]) => window.__demo.highlight(b, l, below), [b, label, below]);
  await sleep(hold);
}


/** Highlights the union of the first `n` elements of `locator` (e.g. table rows), scrolled into view. */
async function highlightFirst(page, locator, n, label = '', { hold = 2200, below = false } = {}) {
  const count = Math.min(n, await locator.count());
  if (!count) throw new Error('highlightFirst: nothing matched');
  await locator.first().scrollIntoViewIfNeeded().catch(() => {});
  await ensureDemo(page);
  const boxes = [];
  for (let i = 0; i < count; i++) { const bx = await locator.nth(i).boundingBox(); if (bx) boxes.push(bx); }
  const x = Math.min(...boxes.map((q) => q.x)), y = Math.min(...boxes.map((q) => q.y));
  const r = Math.max(...boxes.map((q) => q.x + q.width)), btm = Math.max(...boxes.map((q) => q.y + q.height));
  await page.evaluate(([b, l, below]) => window.__demo.highlight(b, l, below), [{ x, y, width: r - x, height: btm - y }, label, below]);
  await sleep(hold);
}

async function unhighlight(page) { await page.evaluate(() => window.__demo && window.__demo.unhighlight()).catch(() => {}); }

module.exports = { launch, pointAt, click, type, highlight, highlightFirst, unhighlight, ensureDemo, PROFILE };
