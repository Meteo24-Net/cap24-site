// CAP24 overlay: cloud pictures from space on the weather and cyclone views. Layer contract: docs/GMF-WEB-LAYER-001.md.
// Observed satellite pictures, drawn under the alert areas and storm tracks. They are pictures of what the sky
// looked like at the time shown. They are not CAP, not a forecast and not a warning, and no AI touches them.
//
// Source: NASA Global Imagery Browse Services (GIBS), open, no key, read straight from NASA by the visitor's browser.
//   Infrared (night and day), every 10 minutes, kept here as one picture per hour for the last 24 hours:
//     GOES-East and GOES-West (NOAA) and Himawari (Japan Meteorological Agency), "Clean Infrared" band 13.
//     These three satellites see the Americas, the Pacific, East Asia and Australia.
//     Europe, Africa and West Asia are NOT covered: they belong to Meteosat (EUMETSAT), which GIBS does not carry.
//   Daily picture in natural colour, whole world, one per day, daytime pass: VIIRS on NOAA-20.
// Nothing is stored by CAP24. The daily picture is shown as NASA serves it. The infrared picture is shown in grey and
// partly see-through: NASA colours the coldest cloud tops red, yellow and green, and on this page those colours
// must not be mistaken for alert levels (demo rules 7a).

const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/';
const IR = [   // drawn in this order; where two discs overlap the later one is on top
  ['himawari', 'Himawari_AHI_Band13_Clean_Infrared'],
  ['west', 'GOES-West_ABI_Band13_Clean_Infrared'],
  ['east', 'GOES-East_ABI_Band13_Clean_Infrared']
];
const DAY = 'VIIRS_NOAA20_CorrectedReflectance_TrueColor';
const HOURS = 24, DAYS = 7;
const IR_LAG_MS = 50 * 60 * 1000;   // the newest picture NASA has published is usually 30 to 50 minutes old

let ctx, map, mode = '', step = 0, box, range, label, note;
const buttons = {};

// The times on the slider. Infrared: the newest 10-minute picture, then the 24 clock hours before it.
function irTimes() {
  const newest = Math.floor((Date.now() - IR_LAG_MS) / 600000) * 600000;
  const out = [newest];
  let h = Math.floor(newest / 3600000) * 3600000;
  if (h === newest) h -= 3600000;
  for (let i = 0; i < HOURS; i++) out.push(h - i * 3600000);
  return out;   // newest first
}
// Daily picture: yesterday back to seven days ago. Today's picture is still being filled in as the satellite passes.
function dayTimes() {
  const d0 = Math.floor(Date.now() / 86400000) * 86400000 - 86400000;
  return Array.from({ length: DAYS }, (_, i) => d0 - i * 86400000);
}
const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const tilesIr = (layer, ms) => [`${GIBS}${layer}/default/${iso(ms)}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`];
const tilesDay = ms => [`${GIBS}${DAY}/default/${iso(ms).slice(0, 10)}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpeg`];

function below() {   // under the alert areas and the storm tracks, so the official data stays on top
  for (const id of ['alert-fill', 'cyc-wind', 'cyc-cone']) if (map.getLayer(id)) return id;
  return undefined;
}

function ensure() {
  if (!map.getSource('clouds-day')) {
    map.addSource('clouds-day', { type: 'raster', tiles: tilesDay(dayTimes()[0]), tileSize: 256, maxzoom: 9, attribution: 'Daily picture: NASA GIBS, VIIRS NOAA-20' });
    map.addLayer({ id: 'clouds-day', type: 'raster', source: 'clouds-day', layout: { visibility: 'none' }, paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } }, below());
  }
}

// NASA's 10-minute series has holes: now and then one satellite has no picture for a slot (Himawari most often).
// Asking for a missing slot gives "not found" for every tile. So each satellite is asked first, with one small
// tile, and if the slot is missing it shows its nearest earlier picture, up to 30 minutes back. If it has none,
// that satellite is left out and the legend says so.
const NAMES = { himawari: 'Himawari', west: 'GOES-West', east: 'GOES-East' };
const known = new Map();
function has(layer, ms) {
  const k = layer + ms;
  if (!known.has(k)) known.set(k, fetch(tilesIr(layer, ms)[0].replace('{z}/{y}/{x}', '1/0/0')).then(r => r.ok, () => false));
  return known.get(k);
}
async function pick(layer, t) {
  for (let i = 0; i < 4; i++) if (await has(layer, t - i * 600000)) return t - i * 600000;
  return null;
}
let asked = 0;
async function showIr(t) {
  const mine = ++asked;
  const got = await Promise.all(IR.map(([, layer]) => pick(layer, t)));
  if (mine !== asked || mode !== 'ir') return;   // the visitor has moved on
  const odd = [];
  IR.forEach(([key, layer], i) => {
    const id = 'clouds-ir-' + key;
    if (got[i] == null) { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); odd.push(`${NAMES[key]}: no picture for this time`); return; }
    if (!map.getSource(id)) {   // made only now, with a time the satellite is known to have
      map.addSource(id, { type: 'raster', tiles: tilesIr(layer, got[i]), tileSize: 256, maxzoom: 6, attribution: 'Infrared: NASA GIBS, NOAA GOES, JMA Himawari' });
      const above = IR.slice(i + 1).map(([k]) => 'clouds-ir-' + k).find(l => map.getLayer(l));   // keeps the drawing order of the three discs
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0.75, 'raster-saturation': -1, 'raster-fade-duration': 0 } }, above || below());
    } else {
      map.getSource(id).setTiles(tilesIr(layer, got[i]));
      map.setLayoutProperty(id, 'visibility', 'visible');
    }
    if (got[i] !== t) odd.push(`${NAMES[key]}: picture of ${new Date(got[i]).toISOString().slice(11, 16)} UTC`);
  });
  if (odd.length) label.append(document.createTextNode(' · ' + odd.join(' · ')));
}

function paint() {
  const times = mode === 'ir' ? irTimes() : mode === 'day' ? dayTimes() : [];
  if (mode) ensure();
  const vis = on => on ? 'visible' : 'none';
  if (map.getLayer('clouds-day')) map.setLayoutProperty('clouds-day', 'visibility', vis(mode === 'day'));
  if (mode !== 'ir') for (const [key] of IR) if (map.getLayer('clouds-ir-' + key)) map.setLayoutProperty('clouds-ir-' + key, 'visibility', 'none');
  for (const k of ['ir', 'day']) buttons[k].setAttribute('aria-pressed', String(mode === k));
  box.hidden = !mode;
  if (!mode) return;
  step = Math.min(step, times.length - 1);
  const t = times[step];
  if (mode === 'ir') showIr(t);
  else map.getSource('clouds-day').setTiles(tilesDay(t));
  range.max = String(times.length - 1);
  range.value = String(times.length - 1 - step);   // the newest picture is at the right end
  label.replaceChildren();
  if (mode === 'ir') {
    label.append(document.createTextNode('Infrared picture of '), ctx.el('b', {}, ctx.fmtTime(t)), document.createTextNode(step ? '' : ' (newest)'));
    note.textContent = 'Seen by GOES and Himawari: the Americas, the Pacific, East Asia and Australia. Europe, Africa and West Asia are not covered here; use the daily picture there. Shown in grey, so its colours are not mistaken for alert levels: brighter means colder, higher cloud.';
    range.setAttribute('aria-valuetext', ctx.fmtTime(t));
  } else {
    const day = new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    label.append(document.createTextNode('Daytime picture of '), ctx.el('b', {}, day));
    note.textContent = 'One picture per day, whole world, natural colour. It shows that day, not the sky right now.';
    range.setAttribute('aria-valuetext', day);
  }
}

function legend() {
  const { el } = ctx;
  const host = document.getElementById('legend');
  if (!host || host.querySelector('[data-ctx="clouds-ir"]')) return;
  host.append(el('div', { class: 'hd', style: 'margin-top:8px' }, 'Cloud pictures from space · not a warning'));
  for (const [k, text] of [['ir', 'Infrared, last 24 hours'], ['day', 'Daily picture, last 7 days']]) {
    const b = el('button', { type: 'button', class: 'row', 'data-ctx': 'clouds-' + k, 'aria-pressed': 'false' }, text);
    b.addEventListener('click', () => { mode = mode === k ? '' : k; step = 0; try { paint(); } catch (e) { mode = ''; b.textContent = text + ' · could not be loaded'; } });
    buttons[k] = b;
    host.append(b);
  }
  range = el('input', { type: 'range', min: '0', max: '1', step: '1', value: '1', 'aria-label': 'Time of the cloud picture', style: 'width:100%;accent-color:var(--neon)' });
  range.addEventListener('input', () => { step = Number(range.max) - Number(range.value); paint(); });
  label = el('p', { style: 'margin:4px 6px 0;font-size:12px;color:var(--text)' });
  note = el('p', { style: 'margin:2px 6px 0;font-size:12px;color:var(--text-dim);max-width:230px' });
  box = el('div', { style: 'margin-top:4px' });
  box.hidden = true;
  box.append(range, label, note);
  host.append(box);
}

function credits() {
  const { el } = ctx;
  const dn = document.getElementById('dataNote');
  if (!dn || document.getElementById('cloudNote')) return;
  const p = el('p', { id: 'cloudNote', class: dn.className });
  p.append(el('strong', {}, 'Cloud pictures.'), document.createTextNode(' We acknowledge the use of imagery provided by services from '),
    el('a', { href: 'https://www.earthdata.nasa.gov/gibs', rel: 'noopener' }, 'NASA\'s Global Imagery Browse Services (GIBS)'),
    document.createTextNode(', part of NASA\'s Earth Science Data and Information System (ESDIS). Infrared pictures come from the GOES satellites (NOAA) and Himawari (Japan Meteorological Agency); the daily picture comes from the VIIRS instrument on NOAA-20. They are observed pictures, shown with the time of each picture; the infrared picture is drawn in grey here, so that its colours are not mistaken for alert levels. They are not CAP, not a forecast and not a warning. The infrared pictures do not cover Europe, Africa and West Asia.'));
  dn.after(p);
}

export default {
  id: 'clouds',
  kind: 'overlay',
  hosts: ['weather', 'cyclones'],
  isCap: false,
  sources: [
    { name: 'NASA GIBS: GOES-East, GOES-West (NOAA) and Himawari (JMA), Clean Infrared', url: 'https://www.earthdata.nasa.gov/gibs', licence: 'open, acknowledgement requested', via: GIBS },
    { name: 'NASA GIBS: VIIRS NOAA-20 Corrected Reflectance, true colour', url: 'https://www.earthdata.nasa.gov/gibs', licence: 'open, acknowledgement requested', via: GIBS }
  ],
  refreshMs: 0,
  staleAfterMs: 0,
  // Called once, when the view's own layers are on the globe
  attach(c) {
    ctx = c; map = c.map;
    legend(); credits();
  },
  state() { return { mode, step }; },
  // From a share link: o=clouds-ir or o=clouds-day
  restore(o) {
    if (!Array.isArray(o) || !buttons.ir) return;
    const want = o.includes('clouds-ir') ? 'ir' : o.includes('clouds-day') ? 'day' : '';
    if (want !== mode) { mode = want; step = 0; try { paint(); } catch (e) { mode = ''; } }
  },
  dispose() { mode = ''; if (map) paint(); }
};
