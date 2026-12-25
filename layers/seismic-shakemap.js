// CAP24 overlay: USGS ShakeMap intensity contours for one earthquake. Layer contract: docs/GMF-WEB-LAYER-001.md.
// When the visitor opens a USGS earthquake that has a ShakeMap, a button in the panel draws USGS's own lines of
// equal estimated shaking intensity (Modified Mercalli Intensity, MMI) around it. The lines, their values and their
// colours are USGS's, shown as published. They are an estimate from instruments and models, not a measurement at
// each place, not CAP and not a warning. Data: U.S. Geological Survey, ShakeMap (public domain).

const SRC = 'shake', LINE = 'shake-line', TEXT = 'shake-text';
// Wording of the USGS intensity scale (perceived shaking)
const SHAKING = { 1: 'not felt', 2: 'weak', 3: 'weak', 4: 'light', 5: 'moderate', 6: 'strong', 7: 'very strong', 8: 'severe', 9: 'violent', 10: 'extreme' };
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const usgs = u => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)usgs\.gov$/.test(x.hostname) ? x.href : null; } catch (e) { return null; } };
let ctx, map, shownFor = null, shownName = '', job = 0, popup = null, bound = false, onChange = null;

function clear() {
  job++;
  shownFor = null; shownName = '';
  if (popup) popup.remove();
  chip();
  if (onChange) onChange();
  if (!map) return;
  for (const id of [TEXT, LINE]) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(SRC)) map.removeSource(SRC);
}

// While contours are on the globe, a small label on the globe says whose they are and lets the visitor hide them.
// The contours stay when the earthquake's panel is closed, so the whole pattern can be seen.
function chip() {
  let c = document.getElementById('shakeChip');
  if (!shownFor) { if (c) c.remove(); return; }
  if (!c) {
    c = ctx.el('div', { id: 'shakeChip', class: 'shake-chip', role: 'status' });
    document.getElementById('map').append(c);
  }
  const hide = ctx.el('button', { type: 'button' }, 'Hide');
  hide.addEventListener('click', clear);
  c.replaceChildren(ctx.el('span', {}, `Estimated shaking (USGS ShakeMap): ${shownName}`), hide);
}

async function load(k) {
  const detailUrl = usgs(k.p.detail);
  if (!detailUrl) throw new Error('no detail address');
  const detail = await fetch(detailUrl).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)));
  const product = ((detail.properties || {}).products || {}).shakemap;
  const item = product && product[0];
  const file = item && item.contents && item.contents['download/cont_mmi.json'];
  const url = file && usgs(file.url);
  if (!url) throw new Error('no contour file');
  const geo = await fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)));
  if (!geo || !Array.isArray(geo.features) || !geo.features.length) throw new Error('empty');
  return { geo, version: item.properties && item.properties.version, updated: item.updateTime, max: Math.max(...geo.features.map(f => Number(f.properties && f.properties.value) || 0)) };
}

function draw(geo) {
  map.addSource(SRC, { type: 'geojson', data: geo, attribution: 'Intensity contours: USGS ShakeMap' });
  const under = map.getLayer('quake-recent') ? 'quake-recent' : undefined;
  map.addLayer({ id: LINE, type: 'line', source: SRC, layout: { 'line-cap': 'round', 'line-join': 'round' },
    // Colour and weight as USGS publishes them in the file; a plain white line if a contour carries none
    paint: { 'line-color': ['coalesce', ['get', 'color'], '#ffffff'], 'line-width': ['coalesce', ['get', 'weight'], 2], 'line-opacity': 0.95 } }, under);
  // Labels need the base map's fonts; without them the lines are still drawn and the hover text names the value
  const style = map.getStyle();
  const fontLayer = (style.layers || []).find(l => l.type === 'symbol' && l.layout && l.layout['text-font']);
  if (style.glyphs && fontLayer) {
    map.addLayer({ id: TEXT, type: 'symbol', source: SRC,
      layout: { 'symbol-placement': 'line', 'text-field': ['concat', 'MMI ', ['to-string', ['get', 'value']]], 'text-font': fontLayer.layout['text-font'], 'text-size': 11, 'symbol-spacing': 260 },
      paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(4,8,16,0.9)', 'text-halo-width': 1.4 } });
  }
  popup = popup || new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
  if (!bound) { bound = true; hoverText(); }
  fit(geo);
}

function hoverText() {
  map.on('mousemove', LINE, e => {
    if (map.queryRenderedFeatures(e.point, { layers: ['quake-circle'] }).length) { popup.remove(); return; }
    const v = Number(e.features[0].properties.value), w = Math.min(10, Math.max(1, Math.floor(v)));
    popup.setLngLat(e.lngLat).setText(`Estimated shaking: intensity ${v} (${ROMAN[w]}, ${SHAKING[w]}) · USGS ShakeMap, an estimate`).addTo(map);
  });
  map.on('mouseleave', LINE, () => popup && popup.remove());
}

// Bring the whole pattern into view
function fit(geo) {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = c => { if (typeof c[0] === 'number') { if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(walk); };
  geo.features.forEach(f => f.geometry && walk(f.geometry.coordinates));
  if (e - w < 170 && n > s) { map.stop(); map.fitBounds([[w, s], [e, n]], { padding: 60, maxZoom: 8, duration: 1200 }); }
}

function panelBlock(k, after) {
  const { el } = ctx;
  if (k.src !== 'usgs' || !/(^|,)shakemap(,|$)/.test(String(k.p.types || '')) || !usgs(k.p.detail)) return;
  const box = el('div', { class: 'links', style: 'margin-top:10px' });
  const SHOW = 'Show estimated shaking on the globe (USGS ShakeMap)', HIDE = 'Hide estimated shaking';
  const on = shownFor === k.id;   // this earthquake's contours are already on the globe
  const btn = el('button', { type: 'button', class: 'row', 'aria-pressed': String(on), style: 'border:1px solid var(--border-hi);border-radius:6px;padding:8px 10px;width:auto;cursor:pointer;background:none;color:inherit;font:inherit' }, on ? HIDE : SHOW);
  onChange = () => { if (btn.isConnected && shownFor !== k.id && !btn.disabled) { btn.setAttribute('aria-pressed', 'false'); btn.textContent = SHOW; } };
  const note = el('p', { class: 'src-note', style: 'margin-top:6px' }, 'Lines of equal estimated shaking intensity (Modified Mercalli scale), computed by USGS from instruments and models. An estimate, not a measurement at each place, and not a warning.');
  btn.addEventListener('click', async () => {
    if (shownFor === k.id) { clear(); return; }
    clear();
    const mine = job;
    btn.disabled = true; btn.textContent = 'Loading the USGS ShakeMap…';
    try {
      const r = await load(k);
      if (mine !== job) return;                       // another earthquake was opened meanwhile
      draw(r.geo);
      shownFor = k.id;
      shownName = `M ${typeof k.p.mag === 'number' ? k.p.mag.toFixed(1) : '?'} ${k.p.place || ''}`.trim();
      chip();
      btn.setAttribute('aria-pressed', 'true');
      btn.textContent = HIDE;
      const w = Math.min(10, Math.max(1, Math.floor(r.max)));
      note.textContent = `USGS ShakeMap${r.version ? ' version ' + r.version : ''}${r.updated ? ', updated ' + ctx.fmtTime(r.updated) : ''}. Highest contour: intensity ${r.max} (${ROMAN[w]}, ${SHAKING[w]} shaking). Lines of equal estimated intensity (Modified Mercalli scale), computed by USGS from instruments and models. An estimate that USGS may revise, not a measurement at each place, and not a warning.`;
    } catch (e) {
      if (mine !== job) return;
      btn.textContent = 'The USGS ShakeMap could not be loaded. Try again';
    }
    btn.disabled = false;
  });
  box.append(btn);
  after.after(box, note);
}

export default {
  id: 'seismic-shakemap',
  kind: 'overlay',
  hosts: ['seismic'],
  isCap: false,
  sources: [{ name: 'USGS ShakeMap (intensity contours, cont_mmi.json)', url: 'https://earthquake.usgs.gov/data/shakemap/', licence: 'public domain (U.S. Geological Survey)', via: 'earthquake.usgs.gov' }],
  refreshMs: 0,
  staleAfterMs: 0,
  attach(c) {
    ctx = c; map = c.map;
    // Contours stay on the globe when the panel is closed or another earthquake is opened; they go when the
    // visitor hides them (the label on the globe, or the button in the panel) or shows another earthquake's contours
    ctx.quake.hooks.onOpen = (k, after) => panelBlock(k, after);
  },
  state() { return { id: shownFor }; },
  restore() { /* contours are opened from an earthquake's panel, not from a link */ },
  dispose: clear
};
