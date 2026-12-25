// CAP24 layer: tropical cyclones worldwide (GDACS). Layer contract: docs/GMF-WEB-LAYER-001.md.
// Not CAP and not a warning. GDACS (Global Disaster Alert and Coordination System, United Nations and European
// Commission) relays the positions and forecasts of the forecasting centres and computes wind areas automatically.
// This view shows them as published, names the forecasting centre on every storm, and shows GDACS's own impact level
// as words only: it is an automatic estimate, so it is never drawn in warning colours.
// Official cyclone warnings come from national meteorological services; where they publish in CAP they are on the
// CAP alerts globe. AI is not used anywhere in this view.

let ctx, el, fmtTime;
let storms = [], failed = false, bound = false;
const TINT = '#9ad7ff', ENDED = '#8a97a8';
const key = s => 'cyc-' + s.id;
const byKey = k => storms.find(s => key(s) === k);

function setupCyclones() {
  document.title = 'CAP24 — Tropical cyclones worldwide (GDACS data, demonstration)';
  document.getElementById('demoBanner').innerHTML = '<strong>Demonstration.</strong> Tropical cyclone positions and forecasts as relayed by GDACS. They are produced automatically, may be delayed or wrong, and are not warnings. For official warnings, follow your national meteorological service.';
  document.getElementById('heroH').textContent = 'Tropical cyclones around the world, as the forecasting centres track them.';
  document.getElementById('heroP').textContent = 'The globe shows each current tropical cyclone with its past track, the forecast track and the area of forecast uncertainty, as relayed by GDACS, the disaster alert system of the United Nations and the European Commission. The forecasts come from the centre named on each storm. This is data, not a warning, and not CAP.';
  document.getElementById('liveText').textContent = 'Loading tropical cyclones…';
  document.getElementById('map').setAttribute('aria-label', 'Globe of current tropical cyclones with their tracks. The list next to it carries the same storms.');
  document.getElementById('listAside').setAttribute('aria-label', 'List of current and recently ended tropical cyclones');
  document.getElementById('q').placeholder = 'Search storm or country';
  document.querySelector('label[for="q"]').textContent = 'Search tropical cyclones';
  document.getElementById('listFilters').replaceChildren();
  document.getElementById('listFilters').style.display = 'none';
  const legend = document.getElementById('legend');
  legend.setAttribute('aria-label', 'What the lines and areas mean');
  const row = (swatch, text) => { const r = el('div', { class: 'srow' }); r.append(swatch, document.createTextNode(text)); return r; };
  const line = style => el('span', { style: `display:inline-block;width:22px;height:0;border-top:${style};flex:none;align-self:center` });
  const box = style => el('span', { style: `display:inline-block;width:22px;height:12px;border-radius:2px;flex:none;align-self:center;${style}` });
  legend.replaceChildren(
    el('div', { class: 'hd' }, 'Tropical cyclones · GDACS'),
    row(el('span', { class: 'sw round', style: `background:${TINT};border:2px solid #fff` }), 'Storm, latest reported position'),
    row(line('2px solid #fff'), 'Track so far'),
    row(line('2px dashed #fff'), 'Forecast track'),
    row(box('background:rgba(255,255,255,.14);border:1px dashed rgba(255,255,255,.7)'), 'Forecast uncertainty'),
    row(box(`background:${TINT};opacity:.5`), 'Wind above 60, 90, 120 km/h (calculated)'),
    el('div', { class: 'hd', style: 'margin-top:6px' }, 'Automatic data, not warnings')
  );
  document.getElementById('aboutBody').replaceChildren(
    el('p', {}, 'Each storm is drawn from the data of GDACS, the Global Disaster Alert and Coordination System run by the United Nations and the European Commission. GDACS takes the positions and forecasts issued by the tropical cyclone forecasting centres (for example the Joint Typhoon Warning Center, or a regional specialised centre) and the centre is named on every storm.'),
    el('p', {}, 'The white line is the track so far; the dashed line is the forecast track; the pale area around it shows how uncertain the forecast is. The blue areas are where GDACS calculates winds above 60, 90 and 120 km/h along the track. GDACS says its tropical cyclone information is produced automatically, without review by human experts, and that it does not replace official information.'),
    el('p', {}, 'GDACS also gives each storm its own level (green, orange or red) as an estimate of humanitarian impact. CAP24 shows that level as words only, because it is an automatic estimate and not an official warning. Official cyclone warnings come from national meteorological services; where they are published in CAP they appear on the CAP alerts globe. AI is not used anywhere on this page.')
  );
  const dn = document.getElementById('dataNote');
  dn.replaceChildren();
  dn.append(el('strong', {}, 'Data.'), document.createTextNode(' Tropical cyclones: '),
    el('a', { href: 'https://www.gdacs.org/', rel: 'noopener' }, 'GDACS'),
    document.createTextNode(' (Global Disaster Alert and Coordination System, United Nations and European Commission), with the positions and forecasts of the forecasting centre named on each storm. GDACS information is automatic and provided as is; it does not replace official information ('),
    el('a', { href: 'https://www.gdacs.org/About/termofuse.aspx', rel: 'noopener' }, 'GDACS terms of use'),
    document.createTextNode('). Base map: OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors. Map software: MapLibre GL JS.'));
}

async function refreshCyclones() {
  try {
    const r = await fetch('/api/cyclones', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    storms = (j.storms || []).map(s => ({ ...s, centrePoint: centreOf(s) }));
    failed = false;
    ctx.lastGood = Date.now();
    const cur = storms.filter(s => s.current).length, ended = storms.length - cur;
    document.getElementById('liveDot').classList.remove('err');
    const t = document.getElementById('liveText');
    t.replaceChildren();
    if (!cur) t.append(document.createTextNode('No active tropical cyclone in the GDACS data right now' + (ended ? ` · ${ended} ended in the last ${j.recentHours || 72} hours` : '')));
    else t.append(el('span', { class: 'val' }, String(cur)), document.createTextNode(cur === 1 ? ' active tropical cyclone' : ' active tropical cyclones'),
      document.createTextNode(ended ? ` · ${ended} ended in the last ${j.recentHours || 72} hours` : ''));
    document.getElementById('liveTime').textContent = 'Updated ' + fmtTime(ctx.lastGood) + ' · GDACS data fetched ' + fmtTime(Date.parse(j.fetched));
    renderCycloneList();
    if (ctx.selectedKey && !byKey(ctx.selectedKey)) document.getElementById('pClose').click();
  } catch (e) {
    failed = true;
    document.getElementById('liveDot').classList.add('err');
    document.getElementById('liveText').textContent = ctx.lastGood
      ? `The tropical cyclone data could not be reached. Showing storms from ${fmtTime(ctx.lastGood)}. Retrying in 15 minutes.`
      : 'The tropical cyclone data could not be reached. Retrying in 15 minutes.';
    if (!ctx.lastGood) document.getElementById('mapStatus').textContent = 'Tropical cyclone data unavailable';
  }
}

// The latest reported position: the position stamped with the time of the latest advisory; otherwise the end of the track so far
function centreOf(s) {
  const f = (s.shapes && s.shapes.features) || [];
  const pos = f.filter(x => x.properties.kind === 'pos');
  if (s.to) {
    const d = new Date(s.to), p2 = n => String(n).padStart(2, '0');
    const k = p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes());
    const hit = pos.find(x => x.properties.key === k);
    if (hit) return hit.geometry.coordinates;
  }
  const past = f.filter(x => x.properties.kind === 'track' && !x.properties.fc);
  if (past.length) { const c = past[past.length - 1].geometry.coordinates; return c[c.length - 1]; }
  return pos.length ? pos[0].geometry.coordinates : null;
}

function shown() {
  const q = document.getElementById('q').value.trim().toLowerCase();
  return storms.filter(s => !q || `${s.name} ${s.title} ${s.country}`.toLowerCase().includes(q));
}

function statusText(s) {
  return s.current ? `Active · latest report ${s.to ? fmtTime(s.to) : 'time not stated'}` : `Ended · last report ${s.to ? fmtTime(s.to) : 'time not stated'}`;
}

function renderCycloneList() {
  const list = shown();
  const ul = document.getElementById('alertList');
  ul.replaceChildren();
  for (const s of list) {
    const c = s.current ? TINT : ENDED;
    const li = el('li');
    const btn = el('button', { type: 'button', 'data-key': key(s) });
    if (key(s) === ctx.selectedKey) btn.setAttribute('aria-current', 'true');
    const body = el('span');
    body.append(
      el('div', { class: 'a-sev', style: `color:${c};text-transform:none` }, s.windText || 'Wind not stated'),
      el('div', { class: 'a-event' }, s.title || s.name || 'Tropical cyclone'),
      el('div', { class: 'a-meta' }, `${statusText(s)} · source ${s.centre || 'not stated'}${s.country ? ' · ' + s.country : ''}`)
    );
    btn.append(el('span', { class: 'bar', style: `background:${c}`, 'aria-hidden': 'true' }), body);
    btn.addEventListener('click', () => openCyclone(key(s), true));
    li.append(btn);
    ul.append(li);
  }
  document.getElementById('listCount').textContent = storms.length
    ? `${list.length === storms.length ? storms.length : list.length + ' of ' + storms.length} tropical cyclone${storms.length === 1 ? '' : 's'}, active or ended in the last 72 hours. Automatic data from GDACS, not warnings.`
    : (failed ? '' : 'No tropical cyclone, active or ended in the last 72 hours, in the GDACS data.');
  paintCyclones(list);
}

function paintCyclones(list) {
  if (!ctx.mapReady) return;
  const use = list || shown();
  const feats = [], centres = [];
  for (const s of use) {
    for (const f of (s.shapes && s.shapes.features) || []) feats.push({ type: 'Feature', properties: { ...f.properties, s: key(s), cur: s.current ? 1 : 0 }, geometry: f.geometry });
    if (s.centrePoint) centres.push({ type: 'Feature', properties: { s: key(s), cur: s.current ? 1 : 0, name: s.name }, geometry: { type: 'Point', coordinates: s.centrePoint } });
  }
  ctx.map.getSource('cyc').setData({ type: 'FeatureCollection', features: feats });
  ctx.map.getSource('cyc-centres').setData({ type: 'FeatureCollection', features: centres });
}

function addCycloneLayers(map) {
  ctx.tintBase();
  map.addSource('cyc', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Tropical cyclones: GDACS and the forecasting centres' });
  map.addSource('cyc-centres', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const kind = k => ['==', ['get', 'kind'], k];
  const dim = (a, b) => ['case', ['==', ['get', 'cur'], 1], a, b];   // ended storms are drawn fainter
  map.addLayer({ id: 'cyc-wind', type: 'fill', source: 'cyc', filter: kind('wind'), layout: { 'fill-sort-key': ['get', 'kmh'] },
    paint: { 'fill-color': TINT, 'fill-opacity': dim(['interpolate', ['linear'], ['get', 'kmh'], 60, 0.13, 90, 0.2, 120, 0.3], 0.06) } });
  map.addLayer({ id: 'cyc-cone', type: 'fill', source: 'cyc', filter: kind('cone'), paint: { 'fill-color': '#ffffff', 'fill-opacity': dim(0.1, 0.04) } });
  map.addLayer({ id: 'cyc-cone-line', type: 'line', source: 'cyc', filter: kind('cone'), paint: { 'line-color': '#ffffff', 'line-opacity': dim(0.7, 0.3), 'line-width': 1, 'line-dasharray': [3, 3] } });
  map.addLayer({ id: 'cyc-track', type: 'line', source: 'cyc', filter: ['all', kind('track'), ['==', ['get', 'fc'], 0]], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-opacity': dim(0.95, 0.45), 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 6, 3] } });
  map.addLayer({ id: 'cyc-track-fc', type: 'line', source: 'cyc', filter: ['all', kind('track'), ['==', ['get', 'fc'], 1]],
    paint: { 'line-color': '#ffffff', 'line-opacity': 0.95, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 6, 3], 'line-dasharray': [1.5, 1.5] } });
  map.addLayer({ id: 'cyc-pos', type: 'circle', source: 'cyc', filter: kind('pos'), minzoom: 2.5,
    // Reported positions are filled white; forecast positions are hollow
    paint: { 'circle-radius': 3, 'circle-color': ['case', ['==', ['get', 'fc'], 1], '#0a0f18', '#ffffff'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-opacity': dim(1, 0.5), 'circle-stroke-opacity': dim(1, 0.5) } });
  map.addLayer({ id: 'cyc-now', type: 'circle', source: 'cyc-centres',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 7, 6, 11], 'circle-color': dim(TINT, ENDED), 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2, 'circle-opacity': dim(0.95, 0.6) } });
  map.addLayer({ id: 'cyc-sel', type: 'circle', source: 'cyc-centres', filter: ['==', ['get', 's'], ''],
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 13, 6, 18], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });
  if (bound) return;
  bound = true;
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
  const tip = (layer, text) => {
    map.on('mousemove', layer, e => { map.getCanvas().style.cursor = 'pointer'; popup.setLngLat(e.lngLat).setText(text(e.features[0].properties)).addTo(map); });
    map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = ''; popup.remove(); });
    map.on('click', layer, e => openCyclone(e.features[0].properties.s, false));
  };
  tip('cyc-now', p => { const s = byKey(p.s); return s ? `${s.title || s.name} · ${statusText(s)} · source ${s.centre || 'not stated'}` : 'Tropical cyclone'; });
  tip('cyc-pos', p => `${p.fc ? 'Forecast position' : 'Reported position'} ${p.label || ''} · as relayed by GDACS`);
}

function highlightCyclone(k) { if (ctx.mapReady) ctx.map.setFilter('cyc-sel', ['==', ['get', 's'], k || '']); }

function flyCyclone(k) {
  const s = byKey(k);
  if (!s || !ctx.mapReady) return;
  let w = 180, so = 90, e = -180, n = -90;
  const walk = c => { if (typeof c[0] === 'number') { if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < so) so = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(walk); };
  for (const f of (s.shapes && s.shapes.features) || []) walk(f.geometry.coordinates);
  ctx.map.stop();
  if (e > w && n > so && e - w < 170) ctx.map.fitBounds([[w, so], [e, n]], { padding: 70, maxZoom: 6, duration: 1200 });
  else if (s.centrePoint) ctx.map.flyTo({ center: s.centrePoint, zoom: Math.max(ctx.map.getZoom(), 4), duration: 1200 });
}

function openCyclone(k, fly) {
  const s = byKey(k);
  if (!s) return;
  ctx.selectedKey = k;
  highlightCyclone(k);
  document.querySelectorAll('ul.alerts button[aria-current]').forEach(x => x.removeAttribute('aria-current'));
  const btn = document.querySelector(`ul.alerts button[data-key="${k}"]`);
  if (btn) btn.setAttribute('aria-current', 'true');
  ctx.stopSpin();
  if (fly) { if (ctx.mapReady) flyCyclone(k); else ctx.pendingFly = k; }
  ctx.returnFocus = document.activeElement;
  const c = s.current ? TINT : ENDED;
  document.getElementById('pSev').replaceChildren(el('span', { class: 'sev-chip', style: `background:${c};color:#0a0d14;text-transform:none` }, s.current ? 'Active' : 'Ended'));
  document.getElementById('pTitle').textContent = s.title || s.name || 'Tropical cyclone';
  document.getElementById('pSub').textContent = `Tropical cyclone · GDACS, source ${s.centre || 'not stated'}`;
  const body = document.getElementById('pBody');
  body.replaceChildren(el('div', { class: 'quake-note' }, 'Automatic data relayed by GDACS, not a warning and not a CAP alert. For official cyclone warnings and what to do, follow your national meteorological service and authorities.'));
  const facts = el('dl', { class: 'facts' });
  const add = (label, value, note) => { if (value == null || value === '') return; const dd = el('dd', {}, String(value)); if (note) dd.append(el('small', {}, note)); facts.append(el('dt', {}, label), dd); };
  add('Status', s.current ? 'Active' : 'Ended', s.current ? 'GDACS lists this storm as current.' : 'GDACS no longer lists this storm as current. It stays here for 72 hours after its last report.');
  add('Strength', s.windText, 'Category and highest wind speed, as GDACS publishes them.');
  add('Forecasting centre', s.centre, 'The centre GDACS names as the source of the positions and forecast.');
  add('First report', s.from ? fmtTime(s.from) : null);
  add('Latest report', s.to ? fmtTime(s.to) : null, 'The time of the latest position. The dashed line and the pale area are the forecast from that report.');
  add('Countries named by GDACS', s.country);
  add('GDACS impact level', s.gdacsLevel, 'GDACS\'s own automatic estimate of humanitarian impact, as published. It is not an official warning level.');
  add('GDACS data updated', s.modified ? fmtTime(s.modified) : null);
  add('GDACS event', `${s.id}, report ${s.episode}`);
  body.append(facts);
  if (!s.shapes) body.append(el('p', { class: 'src-note' }, 'The track and forecast of this storm could not be loaded from GDACS just now.'));
  body.append(el('p', { class: 'src-note' }, 'Source: GDACS (United Nations and European Commission), with the forecasting centre named above. Shown as published; nothing is changed. GDACS states that this information is automatic and does not replace official information.'));
  if (s.report) { const links = el('div', { class: 'links' }); links.append(el('a', { href: s.report, target: '_blank', rel: 'noopener' }, 'This storm on GDACS (full report)')); body.append(links); }
  ctx.panel.classList.add('open'); ctx.panel.setAttribute('aria-hidden', 'false');
  ctx.scrim.classList.add('open');
  document.getElementById('pClose').focus();
}

export default {
  id: 'cyclones',
  kind: 'view',
  route: '/context/cyclones',
  isCap: false,
  sources: [{ name: 'GDACS tropical cyclone events and geometry (positions and forecasts of JTWC and the regional centres)', url: 'https://www.gdacs.org/', licence: 'GDACS terms of use; reuse terms to be confirmed with GDACS', via: '/api/cyclones' }],
  refreshMs: 15 * 60 * 1000,
  staleAfterMs: 60 * 60 * 1000,
  setup(c) { ctx = c; ({ el, fmtTime } = c); setupCyclones(); },
  refresh: refreshCyclones,
  addLayers: addCycloneLayers,
  paint: paintCyclones,
  renderList: renderCycloneList,
  highlight: highlightCyclone,
  flyTo: flyCyclone,
  open: openCyclone,
  state() { return { sel: ctx && ctx.selectedKey }; },
  restore(s) { if (s && s.sel && byKey(s.sel)) openCyclone(s.sel, true); }
};
