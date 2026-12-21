'use strict';
/**
 * "Billing engine" console tab: shows the real sweep request (URL + headers), the Send click, and the real
 * response. The request itself is made by node at the moment Send is clicked — the page only displays it.
 */
const b = require('./browser');
const data = require('./data');
const { sleep } = require('./macos');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function html(headers) {
  const h = Object.entries(headers).map(([k, v]) => `<div class="h"><span>${esc(k)}</span><code>${esc(v)}</code></div>`).join('');
  return `<!doctype html><html><head><title>Subscription billing engine</title><style>
  body{margin:0;font:16px -apple-system,Helvetica,Arial;background:#f6f4f9;color:#1d1530}
  header{background:#7B1E7A;color:#fff;padding:18px 32px;font-size:22px;font-weight:700}
  header small{display:block;font-size:14px;font-weight:400;opacity:.85;margin-top:4px}
  main{padding:28px 32px}.req{display:flex;gap:12px;align-items:center}
  .m{background:#16a34a;color:#fff;font-weight:700;padding:12px 16px;border-radius:8px}
  .u{flex:1;background:#fff;border:1px solid #d6cfe2;border-radius:8px;padding:12px 14px;font:15px ui-monospace,Menlo,monospace;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  button{background:#E6007E;color:#fff;border:0;border-radius:8px;padding:12px 28px;font-size:16px;font-weight:700}
  h3{margin:26px 0 10px;font-size:15px;text-transform:uppercase;letter-spacing:1px;color:#6b5e80}
  .h{display:flex;gap:16px;background:#fff;border:1px solid #e4dded;border-radius:8px;padding:10px 14px;margin-bottom:8px}
  .h span{width:150px;font-weight:600}.h code{font:13px ui-monospace,Menlo,monospace;word-break:break-all;color:#4a3d63}
  #res{background:#14101f;color:#c8f7c5;border-radius:10px;padding:18px 20px;font:15px ui-monospace,Menlo,monospace;min-height:90px;white-space:pre-wrap}
  .run{color:#ffd166}</style></head><body>
  <header>Subscription billing engine<small>Cron job <b>subscriptionBillingSweep</b> · card-panel-testing · charges every subscription whose billing date is due</small></header>
  <main><div class="req"><div class="m">GET</div><div class="u">${esc(data.SWEEP_URL)}</div><button id="send">Send</button></div>
  <h3>Headers</h3>${h}<h3>Response</h3><div id="res">—</div></main></body></html>`;
}

/** Opens (or reuses) the engine tab in the browser context and returns it. */
async function open(ctx) {
  const page = await ctx.newPage();
  await page.setContent(html(data.cred.cardCron.headers()));
  await b.ensureDemo(page);
  return page;
}

/** Clicks Send on camera, runs the real sweep, shows the response, then waits for the engine to settle. */
async function runSweep(page, rec, n) {
  await page.bringToFront();
  await sleep(500);
  await b.click(page, page.locator('#send'), { after: 200 });
  await page.evaluate((n) => { document.getElementById('res').innerHTML = `<span class="run">Running sweep #${n}…</span>`; }, n);
  const r = await data.sweep();
  await page.evaluate(([s, ms, body, n]) => {
    document.getElementById('res').textContent = `Sweep #${n}  →  HTTP ${s} OK  (${ms} ms)\n\n${body}`;
  }, [r.status, r.ms, r.body.slice(0, 300), n]);
  if (r.status !== 200) throw new Error('sweep failed HTTP ' + r.status);
  await sleep(1800);
  return r;
}

module.exports = { open, runSweep };
