'use strict';
/**
 * Turns a raw stage recording + its timeline into the final 1080p demo:
 *   title card → content (framed 1728×972, waits sped up) with a caption band → end card.
 * Captions, title and end cards are HTML rendered to PNG by headless Chromium (this ffmpeg has no drawtext).
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/playwright'));

const W = 1920, H = 1080, CW = 1728, CH = 972, BAND = H - CH;
const FONT = `-apple-system, 'SF Pro Display', 'Helvetica Neue', Helvetica, Arial, sans-serif`; // single quotes: it goes inside style="…"
const BG = '#14101f', ACCENT = '#E6007E', PURPLE = '#7B1E7A';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function titleHtml({ title, scenario, stories, summary, footer = 'Breadfast Pay · Card Panel (testing)', notes = [] }) {
  return `<html><body style="margin:0;width:${W}px;height:${H}px;background:radial-gradient(1200px 700px at 20% 10%,#3a1450 0%,${BG} 60%);
  font-family:${FONT};color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 140px;box-sizing:border-box">
  <div style="font-size:30px;letter-spacing:4px;text-transform:uppercase;color:#ff7cc2;font-weight:600">${esc(title)}</div>
  <div style="font-size:96px;font-weight:800;margin:22px 0 26px;line-height:1.05">${esc(scenario)}</div>
  <div style="font-size:36px;color:#d9d1e6;max-width:1500px;line-height:1.4">${esc(summary)}</div>
  ${notes.length ? `<div style="margin-top:34px;font-size:26px;color:#c9bedb;line-height:1.5">${notes.map((n) => `<div>· ${esc(n)}</div>`).join('')}</div>` : ''}
  <div style="margin-top:56px;display:flex;gap:18px;flex-wrap:wrap">${stories.map((s) =>
    `<span style="background:rgba(255,255,255,.08);border:2px solid ${ACCENT};border-radius:40px;padding:12px 26px;font-size:28px;font-weight:600">${esc(s)}</span>`).join('')}</div>
  <div style="position:absolute;bottom:60px;left:140px;font-size:24px;color:#9b8fb0">${esc(footer)} · ${new Date().toISOString().slice(0, 10)}</div>
  </body></html>`;
}

function frameHtml({ tag }) {
  return `<html><body style="margin:0;width:${W}px;height:${H}px;background:${BG};font-family:${FONT}">
  <div style="position:absolute;left:0;top:${CH}px;width:${W}px;height:${BAND}px;background:linear-gradient(90deg,${PURPLE},#4a1458)"></div>
  <div style="position:absolute;right:28px;top:${CH + 36}px;font-size:22px;color:#f3d9ef;font-weight:600;letter-spacing:1px">${esc(tag)}</div>
  </body></html>`;
}

function captionHtml(text, sub, step) {
  return `<html><body style="margin:0;width:${W - 360}px;height:${BAND}px;background:transparent;font-family:${FONT};
  display:flex;align-items:center;gap:22px;padding-left:40px;box-sizing:border-box">
  ${step ? `<div style="flex:none;width:58px;height:58px;border-radius:50%;background:#fff;color:${PURPLE};font-size:30px;font-weight:800;display:flex;align-items:center;justify-content:center">${step}</div>` : ''}
  <div><div style="color:#fff;font-size:36px;font-weight:700;line-height:1.15">${esc(text)}</div>
  ${sub ? `<div style="color:#f6d3ee;font-size:24px;margin-top:6px">${esc(sub)}</div>` : ''}</div></body></html>`;
}

async function shoot(page, html, out, w, h, transparent = false) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html);
  await page.screenshot({ path: out, omitBackground: transparent });
}

/** Maps the timeline's speed events to [start, end, factor] segments over the raw recording. */
function segments(events, duration) {
  const speeds = events.filter((e) => e.type === 'speed');
  const segs = []; let t = 0, f = 1;
  for (const s of speeds) { if (s.t > t) segs.push([t, s.t, f]); t = Math.max(t, s.t); f = s.factor; }
  if (duration > t) segs.push([t, duration, f]);
  return segs.filter(([a, b]) => b - a > 0.05);
}
function mapTime(t, segs) {
  let out = 0;
  for (const [a, b, f] of segs) { if (t >= b) out += (b - a) / f; else if (t > a) { out += (t - a) / f; break; } else break; }
  return out;
}

async function compose({ raw, events, out, meta, titleSecs = 4.5, endSecs = 3, voice = {} }) {
  // the title / end cards stay up as long as their narration
  if (voice.intro) titleSecs = Math.max(titleSecs, voice.intro.dur + 1.4);
  if (voice.outro) endSecs = Math.max(endSecs, voice.outro.dur + 1.4);
  const dir = path.join(path.dirname(out), path.basename(out, '.mp4') + '_parts');
  fs.mkdirSync(dir, { recursive: true });
  const duration = events.find((e) => e.type === 'end').t;
  const segs = segments(events, duration);
  const caps = events.filter((e) => e.type === 'caption');

  const br = await chromium.launch(); const page = await br.newPage();
  await shoot(page, titleHtml(meta), path.join(dir, 'title.png'), W, H);
  await shoot(page, titleHtml({ ...meta, scenario: meta.endTitle || 'End of demo', summary: meta.endSummary || meta.summary, notes: meta.endNotes || [] }), path.join(dir, 'end.png'), W, H);
  await shoot(page, frameHtml({ tag: meta.tag || meta.stories.join(' · ') }), path.join(dir, 'frame.png'), W, H);
  const capFiles = [];
  let step = 0;
  for (let i = 0; i < caps.length; i++) {
    if (!caps[i].text) continue;
    step += 1;
    const f = path.join(dir, `cap_${i}.png`);
    await shoot(page, captionHtml(caps[i].text, caps[i].sub, step), f, W - 360, BAND, true);
    const s = mapTime(caps[i].t, segs), e = mapTime(i + 1 < caps.length ? caps[i + 1].t : duration, segs);
    capFiles.push({ f, s, e });
  }
  await br.close();

  // content: trim + speed per segment, concat
  const split = `[0:v]split=${segs.length}${segs.map((_, i) => `[r${i}]`).join('')}`;
  const parts = segs.map(([a, b, f], i) => `[r${i}]trim=${a.toFixed(3)}:${b.toFixed(3)},setpts=(PTS-STARTPTS)/${f}[s${i}]`);
  let fc = split + ';' + parts.join(';') + ';' + segs.map((_, i) => `[s${i}]`).join('') + `concat=n=${segs.length}:v=1:a=0,scale=${CW}:${CH}:flags=lanczos,fps=30[content];`;
  fc += `[1:v][content]overlay=${(W - CW) / 2}:0[v0];`;
  capFiles.forEach((c, i) => { fc += `[v${i}][${i + 2}:v]overlay=0:${CH}:enable='between(t,${c.s.toFixed(2)},${c.e.toFixed(2)})'[v${i + 1}];`; });
  fc = fc.replace(/;$/, '');
  const last = `[v${capFiles.length}]`;
  const body = path.join(dir, 'body.mp4');
  const fcFile = path.join(dir, 'filter.txt'); fs.writeFileSync(fcFile, fc);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-loop', '1', '-i', path.join(dir, 'frame.png')];
  capFiles.forEach((c) => args.push('-loop', '1', '-i', c.f));
  const bodyDur = mapTime(duration, segs);
  args.push('-/filter_complex', fcFile, '-map', last, '-t', bodyDur.toFixed(2), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', body);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });

  const card = (png, secs, name) => {
    const f = path.join(dir, name);
    execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-loop', '1', '-i', png, '-t', String(secs),
      '-vf', `fps=30,format=yuv420p,fade=t=in:st=0:d=0.5,fade=t=out:st=${secs - 0.5}:d=0.5`, '-c:v', 'libx264', '-crf', '18', f]);
    return f;
  };
  const t = card(path.join(dir, 'title.png'), titleSecs, 'title.mp4');
  const e = card(path.join(dir, 'end.png'), endSecs, 'end.mp4');
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, [t, body, e].map((f) => `file '${f}'`).join('\n'));
  const lines = [];
  if (voice.intro) lines.push({ file: voice.intro.file, at: 0.6 });
  for (const v of events.filter((x) => x.type === 'voice')) lines.push({ file: v.file, at: titleSecs + mapTime(v.t, segs) });
  if (voice.outro) lines.push({ file: voice.outro.file, at: titleSecs + bodyDur + 0.6 });
  const silent = lines.length ? path.join(dir, 'video.mp4') : out;
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
    '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent]);
  const total = titleSecs + bodyDur + endSecs;
  if (lines.length) {
    // one narration track: every line delayed to its moment, mixed without level changes
    const fcA = lines.map((l, i) => `[${i + 1}:a]aresample=48000,adelay=${Math.round(l.at * 1000)}:all=1[a${i}]`).join(';') +
      `;${lines.map((_, i) => `[a${i}]`).join('')}amix=inputs=${lines.length}:normalize=0:dropout_transition=0,apad[aout]`;
    const fcFile = path.join(dir, 'audio_filter.txt'); fs.writeFileSync(fcFile, fcA);
    execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', silent, ...lines.flatMap((l) => ['-i', l.file]),
      '-/filter_complex', fcFile, '-map', '0:v', '-map', '[aout]', '-t', total.toFixed(2), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
  }
  return { out, seconds: total, lines: lines.length };
}


/**
 * Puts the dashboard recording (left) and the phone recording (right) on one 2704×1520 canvas, synced by wall clock.
 * pageT0 / phoneT0: ms timestamps of each recording's t=0. Output runs for the page recording's length.
 */
async function sideBySide({ page, pageT0, phone, phoneT0, out, phoneLabel = 'Breadfast app · Android', pageLabel = 'Notification cards dashboard' }) {
  const CW2 = 2704, CH2 = 1520;
  const PH = 1360, PW = Math.round(PH * 1080 / 2400), PX = CW2 - PW - 70, PY = 120;
  const DW = PX - 40 - 60, DH = Math.round(DW * 1520 / 2704), DX = 40, DY = Math.round((CH2 - DH) / 2) + 30;
  const dir = out.replace(/\.\w+$/, '_sbs');
  fs.mkdirSync(dir, { recursive: true });
  const labels = path.join(dir, 'labels.png');
  const br = await chromium.launch(); const pg = await br.newPage();
  await shoot(pg, `<html><body style="margin:0;width:${CW2}px;height:${CH2}px;background:transparent;font-family:${FONT};color:#d9cfe8;font-weight:600;font-size:34px;letter-spacing:1px">
    <div style="position:absolute;left:${DX}px;top:${DY - 62}px">${esc(pageLabel)}</div>
    <div style="position:absolute;left:${PX}px;width:${PW}px;top:${PY - 62}px;text-align:center">${esc(phoneLabel)}</div>
    <div style="position:absolute;left:${PX - 8}px;top:${PY - 8}px;width:${PW + 16}px;height:${PH + 16}px;border-radius:34px;border:6px solid #3b2d52;box-sizing:border-box"></div>
    </body></html>`, labels, CW2, CH2, true);
  await br.close();
  const dur = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', page], { encoding: 'utf8' })).format.duration;
  const d = (phoneT0 - pageT0) / 1000; // >0: phone started later
  const sync = d >= 0 ? `tpad=start_duration=${d.toFixed(3)}:start_mode=clone` : `trim=start=${(-d).toFixed(3)},setpts=PTS-STARTPTS`;
  const fc = `color=c=${BG}:s=${CW2}x${CH2}:r=30[bg];[0:v]scale=${DW}:${DH}:flags=lanczos[dash];` +
    `[1:v]fps=30,${sync},scale=${PW}:${PH}:flags=lanczos,tpad=stop_mode=clone:stop_duration=3600[ph];` +
    `[bg][dash]overlay=${DX}:${DY}[a];[a][ph]overlay=${PX}:${PY}:shortest=0[b];[b][2:v]overlay=0:0[v]`;
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', page, '-i', phone, '-loop', '1', '-i', labels,
    '-filter_complex', fc, '-map', '[v]', '-t', String(dur), '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '30', out]);
  return out;
}

module.exports = { compose, sideBySide, segments, mapTime };
