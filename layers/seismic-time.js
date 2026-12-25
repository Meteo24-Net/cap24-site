// CAP24 overlay: time slider on the earthquake view. Layer contract: docs/GMF-WEB-LAYER-001.md.
// Lets the visitor move through the time window chosen above it (for example "Past 30 days, M4.5+") and play it
// from start to now. It only hides and shows earthquakes the two centres have already published; it adds no data,
// changes no magnitude or place, and is not a forecast. The data stays USGS and EMSC, each labelled as before.

const STEPS = 1000;
const PLAY_MS = 16000;     // one run from the start of the window to now
let ctx, range, playBtn, liveBtn, label;
let t0 = 0, t1 = 0, playing = 0, started = 0, from = 0;

const fmt = ms => ctx.fmtTime(ms);
const atLive = () => ctx.quake.time == null;

function bounds() {
  const all = ctx.quake.all;
  t1 = Date.now();
  t0 = all.length ? Math.min(...all.map(k => k.p.time || t1)) : t1 - 864e5;
  if (t1 - t0 < 60e3) t0 = t1 - 60e3;
}
const toTime = v => t0 + (t1 - t0) * (v / STEPS);

function describe() {
  const n = ctx.quake.shown().length, total = ctx.quake.all.length;
  label.replaceChildren();
  if (atLive()) {
    label.append(document.createTextNode('Showing the whole window: '), ctx.el('b', {}, `${fmt(t0)} to now`), document.createTextNode('. Drag the slider or press Play to move through it.'));
  } else {
    label.append(document.createTextNode('Showing earthquakes up to '), ctx.el('b', {}, fmt(ctx.quake.time)), document.createTextNode(` · ${n} of ${total} in this window. Earlier data as published by USGS and EMSC; nothing is predicted.`));
  }
  liveBtn.disabled = atLive();
  range.setAttribute('aria-valuetext', atLive() ? 'now' : fmt(ctx.quake.time));
}

function set(v, quick) {
  const live = v >= STEPS;
  ctx.quake.setTime(live ? null : toTime(v), quick);
  range.value = String(v);
  describe();
}

function stop(finish) {
  if (!playing) return;
  cancelAnimationFrame(playing); playing = 0;
  playBtn.textContent = '▶ Play';
  playBtn.setAttribute('aria-pressed', 'false');
  if (finish) set(STEPS, false); else set(Number(range.value), false);   // the list catches up when the movement ends
}

function frame(now) {
  const v = Math.min(STEPS, from + (STEPS - from) * ((now - started) / (PLAY_MS * (1 - from / STEPS) || 1)));
  if (v >= STEPS) { stop(true); return; }
  set(Math.round(v), true);
  playing = requestAnimationFrame(frame);
}

function play() {
  if (playing) { stop(false); return; }
  from = Number(range.value) >= STEPS ? 0 : Number(range.value);
  started = performance.now();
  playBtn.textContent = '❚❚ Pause';
  playBtn.setAttribute('aria-pressed', 'true');
  playing = requestAnimationFrame(frame);
}

export default {
  id: 'seismic-time',
  kind: 'overlay',
  hosts: ['seismic'],
  isCap: false,
  sources: [],          // no data of its own: it filters what the earthquake view already shows
  refreshMs: 0,
  staleAfterMs: 0,
  attach(c) {
    ctx = c;
    const { el } = ctx;
    const filters = document.getElementById('listFilters');
    if (!filters || document.getElementById('qTime')) return;
    const box = el('div', { class: 'qtime', id: 'qTime', role: 'group', 'aria-label': 'Move through time' });
    playBtn = el('button', { type: 'button', 'aria-pressed': 'false' }, '▶ Play');
    range = el('input', { type: 'range', min: '0', max: String(STEPS), step: '1', value: String(STEPS), 'aria-label': 'Show earthquakes up to this moment' });
    liveBtn = el('button', { type: 'button' }, 'Now');
    label = el('p', { class: 'qtime-label', 'aria-live': 'off' });
    box.append(playBtn, range, liveBtn, label);
    filters.append(box);
    playBtn.addEventListener('click', play);
    liveBtn.addEventListener('click', () => { stop(false); set(STEPS, false); });
    range.addEventListener('input', () => { if (playing) { cancelAnimationFrame(playing); playing = 0; playBtn.textContent = '▶ Play'; playBtn.setAttribute('aria-pressed', 'false'); } set(Number(range.value), true); });
    range.addEventListener('change', () => set(Number(range.value), false));
    // New data (every five minutes, or another window chosen above): keep the chosen moment if it is still inside
    ctx.quake.hooks.onData = () => {
      const keep = ctx.quake.time;
      bounds();
      if (keep == null || keep < t0 || keep >= t1) { stop(false); range.value = String(STEPS); if (keep != null) ctx.quake.setTime(null, false); }
      else range.value = String(Math.round((keep - t0) / (t1 - t0) * STEPS));
      describe();
    };
    bounds(); describe();
  },
  state() { return { t: ctx && ctx.quake.time }; },
  restore(s) { if (s && typeof s.t === 'number' && s.t > t0 && s.t < t1) set(Math.round((s.t - t0) / (t1 - t0) * STEPS), false); },
  dispose() { stop(false); if (ctx) ctx.quake.setTime(null, false); }
};
