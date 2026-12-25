// CAP24 layer: active fires (NASA FIRMS). Layer contract: docs/GMF-WEB-LAYER-001.md.
// Satellite measurements, not CAP and not warnings. Shown as FIRMS publishes them: each detection with
// FIRMS's own confidence class (low, nominal, high) and its fire radiative power.
// No CAP24 thresholds, no smoke forecasts, no risk ratings. AI is not used anywhere in this view.
//
// The page (index.html) loads this file only on /context/fires and hands it `ctx`: the shared helpers and
// the shared page state (map, selected item, panel). This file never touches another layer's map layers.

let ctx, el, fmtTime, regionName, ageText, tintBase, stopSpin, countryOf;

const FIRE_CONF = [
  { key: 'h', label: 'High confidence', color: '#ff3d00' },
  { key: 'n', label: 'Nominal confidence', color: '#ff9100' },
  { key: 'l', label: 'Low confidence', color: '#ffd180' }
];
const FIRE_BY = Object.fromEntries(FIRE_CONF.map(c => [c.key, c]));
const fireConf = k => FIRE_BY[k] || { key: '', label: 'Confidence not stated', color: '#bdbdbd' };
let fireRows = [], fConf = '', fireSats = [], fireFailed = [], fireCcDone = false, fireCcFailed = false, fireCcJob = 0;

function setupFires() {
  document.title = 'CAP24 — Active fires worldwide (NASA FIRMS data, demonstration)';
  document.getElementById('demoBanner').innerHTML = '<strong>Demonstration.</strong> Heat sources detected by satellite in the last 24 hours, through NASA FIRMS. They are measurements, not warnings, and may be delayed or wrong. For official fire warnings, follow your national authority.';
  document.getElementById('heroH').textContent = 'Active fires, as satellites detect them.';
  document.getElementById('liveText').textContent = 'Loading fire detections…';
  document.getElementById('heroP').textContent = 'The globe shows heat sources that the VIIRS instruments on the NOAA-20 and NOAA-21 satellites detected in the last 24 hours, as NASA FIRMS publishes them. A detection is not a confirmed wildfire: it can be a farm burn, a gas flare or a hot industrial site. Official fire warnings, where an authority issues them in CAP, appear on the CAP alerts globe.';
  document.getElementById('map').setAttribute('aria-label', 'Globe of satellite fire detections from the last 24 hours. The list next to it carries the most intense detections.');
  document.getElementById('listAside').setAttribute('aria-label', 'List of the most intense fire detections');
  document.getElementById('q').placeholder = 'Search country';
  document.querySelector('label[for="q"]').textContent = 'Search detections by country';
  document.getElementById('listFilters').replaceChildren();
  document.getElementById('listFilters').style.display = 'none';
  const legend = document.getElementById('legend');
  legend.setAttribute('aria-label', 'Show detections of one confidence class on the globe and in the list');
  legend.replaceChildren(el('div', { class: 'hd' }, 'FIRMS DETECTION CONFIDENCE'));
  for (const c of FIRE_CONF) {
    const btn = el('button', { type: 'button', class: 'row', 'data-conf': c.key, 'aria-pressed': 'false' });
    btn.append(el('span', { class: 'sw round', style: `background:${c.color}` }), document.createTextNode(c.label));
    btn.addEventListener('click', () => { fConf = fConf === c.key ? '' : c.key; renderFireList(); });
    legend.append(btn);
  }
  legend.append(el('div', { class: 'hd', style: 'margin-top:6px' }, 'HEAT SOURCES SEEN FROM SPACE, NOT WARNINGS'));
  document.getElementById('aboutBody').replaceChildren(
    el('p', {}, 'Each dot is one detection by the VIIRS instrument (375 m resolution) on the NOAA-20 or NOAA-21 satellite in the last 24 hours, as published by NASA\'s Fire Information for Resource Management System (FIRMS). A detection means the satellite saw a pixel much hotter than its surroundings.'),
    el('p', {}, 'Not every detection is a wildfire. Agricultural burning, gas flares, volcanoes and hot industrial sites are also detected, and clouds or smoke can hide real fires. The colours are FIRMS\'s own confidence classes; the list is ordered by fire radiative power, a measure of the heat released, as FIRMS reports it. CAP24 adds no thresholds, ratings or forecasts.'),
    el('p', {}, 'Satellites pass over each place a few times a day, so a fire can be missing between passes. This is measurement data, not CAP, and AI is not used anywhere on this page. Official fire warnings, where an authority issues them in CAP, appear on the CAP alerts globe.')
  );
  const dn = document.getElementById('dataNote');
  dn.replaceChildren();
  dn.append(el('strong', {}, 'Data.'), document.createTextNode(' Active fires: '),
    el('a', { href: 'https://firms.modaps.eosdis.nasa.gov/', rel: 'noopener' }, 'NASA FIRMS'),
    document.createTextNode(' (Fire Information for Resource Management System), part of NASA\'s Earth Science Data and Information System (ESDIS); VIIRS 375 m near-real-time active fire product. Country names: Natural Earth (public domain). Base map: OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors. Map software: MapLibre GL JS.'));
}

async function refreshFires() {
  // The first load can take a while when fresh data is being fetched from NASA: say so instead of sitting silent
  const slow = ctx.lastGood ? 0 : setTimeout(() => { document.getElementById('liveText').textContent = 'Fetching the latest satellite data from NASA FIRMS. This can take up to a minute…'; }, 6000);
  try {
    const r = await fetch('/api/fires', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    clearTimeout(slow);
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    fireRows = (j.detections || []).map((d, i) => ({ lon: d[0], lat: d[1], frp: d[2], conf: d[3], t: d[4], dn: d[5], sat: d[6], i, cc: '' }));
    fireSats = j.satellites || []; fireFailed = j.failed || [];
    fireCcDone = false;
    ctx.lastGood = Date.now();
    document.getElementById('liveDot').classList.toggle('err', fireFailed.length > 0);
    const t = document.getElementById('liveText');
    t.replaceChildren();
    const high = fireRows.filter(x => x.conf === 'h').length;
    t.append(el('span', { class: 'val' }, fireRows.length.toLocaleString('en')), document.createTextNode(' detections in the last 24 hours · '),
      el('span', { class: 'val' }, high.toLocaleString('en')), document.createTextNode(' with high confidence (FIRMS)'));
    document.getElementById('liveTime').textContent = 'Updated ' + fmtTime(ctx.lastGood) + ` · VIIRS on ${fireSats.join(' and ')}` + (fireFailed.length ? ` · ${fireFailed.join(' and ')} could not be loaded` : '');
    renderFireList();
    fillFireCountries();
  } catch (e) {
    clearTimeout(slow);
    document.getElementById('liveDot').classList.add('err');
    const why = /not-configured/.test(String(e.message)) ? 'The fire data feed is not connected yet.' : 'The fire data feed could not be reached.';
    document.getElementById('liveText').textContent = ctx.lastGood ? `${why} Showing detections from ${fmtTime(ctx.lastGood)}. Retrying in 30 minutes.` : `${why} Retrying in 30 minutes.`;
    if (!ctx.lastGood) document.getElementById('mapStatus').textContent = 'Fire data unavailable';
  }
}

// Countries for search, worked out in small batches so the page stays responsive
async function fillFireCountries() {
  const job = ++fireCcJob;
  try {
    await ctx.ensureCountryIndex();
  } catch (e) { if (job === fireCcJob) { fireCcDone = true; fireCcFailed = true; renderFireList(); } return; }
  fireCcFailed = false;
  for (let k = 0; k < fireRows.length; k += 4000) {
    if (job !== fireCcJob) return;
    for (const r of fireRows.slice(k, k + 4000)) r.cc = countryOf(r.lon, r.lat);
    await new Promise(res => setTimeout(res, 0));
  }
  if (job !== fireCcJob) return;
  fireCcDone = true;
  renderFireList();
}

function fireShown() {
  const q = document.getElementById('q').value.trim().toLowerCase();
  return fireRows.filter(r => (!fConf || r.conf === fConf) && (!q || (r.cc && regionName(r.cc).toLowerCase().includes(q))));
}

function renderFireList() {
  const shown = fireShown();
  const top = [...shown].sort((a, b) => (b.frp ?? -1) - (a.frp ?? -1)).slice(0, 300);
  const ul = document.getElementById('alertList');
  ul.replaceChildren();
  const frag = document.createDocumentFragment();
  for (const r of top) {
    const c = fireConf(r.conf);
    const li = el('li');
    const btn = el('button', { type: 'button', 'data-key': `fire-${r.i}` });
    if (`fire-${r.i}` === ctx.selectedKey) btn.setAttribute('aria-current', 'true');
    const body = el('span');
    body.append(
      el('div', { class: 'a-sev', style: `color:${c.color};text-transform:none` }, `${r.frp != null ? r.frp + ' MW' : 'Power not stated'} · ${c.label}`),
      el('div', { class: 'a-event' }, r.cc ? regionName(r.cc) : fireCcFailed ? 'Country not identified' : fireCcDone ? 'Outside country outlines (sea or coast)' : 'Locating country…'),
      el('div', { class: 'a-meta' }, `${ageText(r.t)} · VIIRS ${r.sat} · ${r.dn === 'N' ? 'night' : 'day'} pass`)
    );
    btn.append(el('span', { class: 'bar', style: `background:${c.color}`, 'aria-hidden': 'true' }), body);
    btn.addEventListener('click', () => openFire(r.i, true));
    li.append(btn);
    frag.append(li);
  }
  ul.append(frag);
  const q = document.getElementById('q').value.trim();
  document.getElementById('listCount').textContent = `${shown.length.toLocaleString('en')} detections` + (shown.length > top.length ? ` · the ${top.length} most intense listed, all on the globe` : '') + (q && !fireCcDone ? ' · countries still being located' : '') + '. A detection is a heat source, not a confirmed wildfire.';
  const legend = document.getElementById('legend');
  legend.classList.toggle('filtered', !!fConf);
  legend.querySelectorAll('button[data-conf]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.conf === fConf)));
  paintFires(shown);
}

function paintFires(shown) {
  if (!ctx.mapReady) return;
  ctx.map.getSource('fires').setData({ type: 'FeatureCollection', features: (shown || fireShown()).map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { i: r.i, c: r.conf || '', f: r.frp ?? 0 } })) });
}

function addFireLayers() {
  tintBase();
  ctx.map.addSource('fires', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Active fires: NASA FIRMS' });
  const color = ['match', ['get', 'c'], 'h', FIRE_BY.h.color, 'n', FIRE_BY.n.color, 'l', FIRE_BY.l.color, '#bdbdbd'];
  ctx.map.addLayer({ id: 'fire-dots', type: 'circle', source: 'fires',
    layout: { 'circle-sort-key': ['get', 'f'] },   // the most intense on top
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.8, 5, 3.2, 9, 6], 'circle-color': color, 'circle-opacity': 0.85, 'circle-stroke-width': 0 } });
  ctx.map.addLayer({ id: 'fire-sel', type: 'circle', source: 'fires', filter: ['==', ['get', 'i'], -1],
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 7, 5, 9, 9, 12], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
  ctx.map.on('mousemove', 'fire-dots', e => {
    ctx.map.getCanvas().style.cursor = 'pointer';
    const r = fireRows[e.features[0].properties.i];
    if (r) popup.setLngLat(e.lngLat).setText(`Fire detection · ${fireConf(r.conf).label}${r.frp != null ? ` · ${r.frp} MW` : ''} · ${ageText(r.t)}`).addTo(ctx.map);
  });
  ctx.map.on('mouseleave', 'fire-dots', () => { ctx.map.getCanvas().style.cursor = ''; popup.remove(); });
  ctx.map.on('click', 'fire-dots', e => {
    const f = [...e.features].sort((a, b) => b.properties.f - a.properties.f)[0];
    if (f) openFire(f.properties.i, false);
  });
}
function highlightFire(key) {
  if (!ctx.mapReady) return;
  const i = key && key.startsWith('fire-') ? Number(key.slice(5)) : -1;
  ctx.map.setFilter('fire-sel', ['==', ['get', 'i'], i]);
}
function flyFire(key) {
  const r = fireRows[Number(String(key).slice(5))];
  if (!r || !ctx.mapReady) return;
  ctx.map.stop();
  ctx.map.flyTo({ center: [r.lon, r.lat], zoom: Math.max(ctx.map.getZoom(), 7), duration: 1200 });
}

function openFire(i, fly) {
  const r = fireRows[i];
  if (!r) return;
  const key = `fire-${i}`, c = fireConf(r.conf);
  ctx.selectedKey = key;
  highlightFire(key);
  document.querySelectorAll('ul.alerts button[aria-current]').forEach(x => x.removeAttribute('aria-current'));
  const btn = document.querySelector(`ul.alerts button[data-key="${key}"]`);
  if (btn) btn.setAttribute('aria-current', 'true');
  stopSpin();
  if (fly) { if (ctx.mapReady) flyFire(key); else ctx.pendingFly = key; }
  ctx.returnFocus = document.activeElement;
  document.getElementById('pSev').replaceChildren(el('span', { class: 'sev-chip', style: `background:${c.color};color:#0a0d14;text-transform:none` }, c.label));
  document.getElementById('pTitle').textContent = r.cc ? `Fire detection · ${regionName(r.cc)}` : 'Fire detection';
  document.getElementById('pSub').textContent = `Satellite detection · NASA FIRMS · VIIRS ${r.sat}`;
  const body = document.getElementById('pBody');
  body.replaceChildren(el('div', { class: 'quake-note' }, 'A satellite detection of a heat source, not a confirmed wildfire and not a warning. For official fire warnings, follow your national authority.'));
  const facts = el('dl', { class: 'facts' });
  const add = (label, value, note) => { if (value == null || value === '') return; const dd = el('dd', {}, String(value)); if (note) dd.append(el('small', {}, note)); facts.append(el('dt', {}, label), dd); };
  add('Detected', `${fmtTime(r.t * 1000)} (${ageText(r.t)})`, `${r.dn === 'N' ? 'Night' : 'Day'} pass of the ${r.sat} satellite.`);
  add('Confidence', c.label, 'FIRMS\'s own classification of this detection.');
  add('Fire radiative power', r.frp != null ? `${r.frp} MW` : 'Not stated', 'Heat released, as FIRMS reports it. One pixel is about 375 m across.');
  add('Location', `${Math.abs(r.lat).toFixed(3)}° ${r.lat < 0 ? 'S' : 'N'}, ${Math.abs(r.lon).toFixed(3)}° ${r.lon < 0 ? 'W' : 'E'}`);
  add('Country', r.cc ? regionName(r.cc) : (fireCcDone && !fireCcFailed ? 'Outside country outlines' : null));
  body.append(facts);
  body.append(el('p', { class: 'src-note' }, 'Source: NASA FIRMS, VIIRS 375 m near-real-time active fire product. Shown as published; nothing is changed.'));
  const links = el('div', { class: 'links' });
  links.append(el('a', { href: `https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${r.lon.toFixed(3)},${r.lat.toFixed(3)},10.0z`, target: '_blank', rel: 'noopener' }, 'This place on the NASA FIRMS fire map'));
  body.append(links);
  ctx.panel.classList.add('open'); ctx.panel.setAttribute('aria-hidden', 'false');
  ctx.scrim.classList.add('open');
  document.getElementById('pClose').focus();
}

export default {
  id: 'fires',
  kind: 'view',
  route: '/context/fires',
  isCap: false,
  sources: [
    { name: 'NASA FIRMS, VIIRS 375 m near-real-time active fire product (NOAA-20, NOAA-21)', url: 'https://firms.modaps.eosdis.nasa.gov/', licence: 'NASA open data, credit required', via: '/api/fires' },
    { name: 'Natural Earth (country names)', url: 'https://www.naturalearthdata.com/', licence: 'public domain', via: 'world-atlas' }
  ],
  refreshMs: 30 * 60 * 1000,
  staleAfterMs: 90 * 60 * 1000,
  setup(c) {
    ctx = c;
    ({ el, fmtTime, regionName, ageText, tintBase, stopSpin, countryOf } = c);
    setupFires();
  },
  refresh: refreshFires,
  addLayers: addFireLayers,
  paint: paintFires,
  renderList: renderFireList,
  highlight: highlightFire,
  flyTo: flyFire,
  open(key, fly) { openFire(Number(String(key).slice(5)), fly); },
  state() { return { conf: fConf }; },
  restore(s) { if (s && typeof s.conf === 'string' && (s.conf === '' || FIRE_BY[s.conf])) { fConf = s.conf; renderFireList(); } }
};
