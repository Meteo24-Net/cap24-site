// CAP24 overlay: plate boundaries and active faults on the earthquake view. Layer contract: docs/GMF-WEB-LAYER-001.md.
// Mapped geological context, drawn under the earthquake dots. It is not live data, not CAP and not a forecast:
// a fault line says where geologists have mapped a fault, not where or when an earthquake will happen.
//
// Data (files under /data/, see data/README.md):
//   plate-boundaries.geojson  Peter Bird (2003), PB2002, as prepared by Hugo Ahlenius (Nordpil); Open Data Commons Attribution 1.0
//   active-faults.geojson     GEM Global Active Faults Database (Styron and Pagani, 2020); CC BY-SA 4.0. Simplified by CAP24
//                             (fewer points per line, three attributes kept); this changed file is itself CC BY-SA 4.0
// The fault file is large, so it is fetched only when the visitor switches faults on.

const PLATE = '#7fe3ff', FAULT = '#ffe08a';
const KIND = { r: 'reverse or thrust fault', n: 'normal fault', s: 'strike-slip fault', u: 'fault, type not classified' };
const ITEMS = [
  { key: 'plates', label: 'Plate boundaries', color: PLATE, file: '/data/plate-boundaries.geojson', on: true },
  { key: 'faults', label: 'Active faults (mapped)', color: FAULT, file: '/data/active-faults.geojson', on: false }
];
let ctx, map;
const state = { plates: true, faults: false };
const loaded = {};

function below() {   // under the earthquake dots, so the live data stays on top
  for (const id of ['quake-recent', 'quake-circle']) if (map.getLayer(id)) return id;
  return undefined;
}

async function show(item) {
  const id = 'ctx-' + item.key;
  if (!map.getSource(id)) {
    if (!loaded[item.key]) loaded[item.key] = fetch(item.file).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    let data;
    try { data = await loaded[item.key]; } catch (e) { loaded[item.key] = null; throw e; }
    if (map.getSource(id)) return;
    map.addSource(id, { type: 'geojson', data, attribution: item.key === 'plates' ? 'Plate boundaries: P. Bird (2003), Nordpil' : 'Faults: GEM Global Active Faults (CC BY-SA 4.0)' });
    if (item.key === 'plates') {
      map.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': PLATE, 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.2, 5, 2.2, 9, 3] } }, below());
    } else {
      map.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': FAULT, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.45, 4, 0.75], 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 5, 1, 9, 2] } }, below());
    }
    hover(id, item.key);
  }
  map.setLayoutProperty(id, 'visibility', 'visible');
}
function hide(item) { const id = 'ctx-' + item.key; if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); }

function hover(id, key) {
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
  // The earthquake dots have their own pop-up; this one shows only where no dot is under the pointer
  map.on('mousemove', id, e => {
    if (map.queryRenderedFeatures(e.point, { layers: ['quake-circle'].filter(l => map.getLayer(l)) }).length) { popup.remove(); return; }
    const p = e.features[0].properties;
    const text = key === 'plates'
      ? `Plate boundary${p.name ? ' ' + p.name : ''} · mapped context, not live data`
      : `${p.n ? p.n + ' · ' : ''}${KIND[p.k] || KIND.u} · mapped by GEM, not a forecast`;
    popup.setLngLat(e.lngLat).setText(text).addTo(map);
  });
  map.on('mouseleave', id, () => popup.remove());
}

function legend() {
  const { el } = ctx;
  const box = document.getElementById('legend');
  box.append(el('div', { class: 'hd', style: 'margin-top:8px' }, 'Mapped context · not live data'));
  for (const item of ITEMS) {
    const b = el('button', { type: 'button', class: 'row', 'data-ctx': item.key, 'aria-pressed': String(state[item.key]) });
    b.append(el('span', { class: 'sw', style: `background:${item.color};height:3px;border-radius:2px` }), document.createTextNode(item.label));
    b.addEventListener('click', async () => {
      state[item.key] = !state[item.key];
      b.setAttribute('aria-pressed', String(state[item.key]));
      if (!state[item.key]) { hide(item); return; }
      b.setAttribute('aria-busy', 'true');
      try { await show(item); }
      catch (e) { state[item.key] = false; b.setAttribute('aria-pressed', 'false'); b.lastChild.textContent = item.label + ' · could not be loaded'; }
      b.removeAttribute('aria-busy');
    });
    box.append(b);
  }
}

function credits() {
  const { el } = ctx;
  const dn = document.getElementById('dataNote');
  if (!dn || document.getElementById('ctxNote')) return;
  const p = el('p', { id: 'ctxNote', class: dn.className });
  p.append(el('strong', {}, 'Mapped context.'), document.createTextNode(' Plate boundaries: Peter Bird (2003), "An updated digital model of plate boundaries", as prepared by Hugo Ahlenius (Nordpil), '),
    el('a', { href: 'https://opendatacommons.org/licenses/by/1-0/', rel: 'noopener' }, 'Open Data Commons Attribution'),
    document.createTextNode('. Active faults: '),
    el('a', { href: 'https://github.com/GEMScienceTools/gem-global-active-faults', rel: 'noopener' }, 'GEM Global Active Faults Database'),
    document.createTextNode(' (Styron and Pagani, 2020, Earthquake Spectra 36), '),
    el('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', rel: 'noopener' }, 'CC BY-SA 4.0'),
    document.createTextNode('; lines simplified by CAP24, and the simplified file carries the same licence. The fault map is incomplete (for example Canada and parts of South-East Asia). These lines show where faults and plate edges have been mapped. They are not live data and not a forecast.'));
  dn.after(p);
}

export default {
  id: 'seismic-context',
  kind: 'overlay',
  hosts: ['seismic'],
  isCap: false,
  sources: [
    { name: 'Plate boundaries, PB2002 (P. Bird 2003; H. Ahlenius, Nordpil)', url: 'https://github.com/fraxen/tectonicplates', licence: 'ODC Attribution 1.0', via: '/data/plate-boundaries.geojson' },
    { name: 'GEM Global Active Faults Database (Styron and Pagani 2020)', url: 'https://github.com/GEMScienceTools/gem-global-active-faults', licence: 'CC BY-SA 4.0', via: '/data/active-faults.geojson' }
  ],
  refreshMs: 0,
  staleAfterMs: 0,
  // Called once, when the earthquake layers are on the globe
  attach(c) {
    ctx = c; map = c.map;
    legend(); credits();
    for (const item of ITEMS) if (state[item.key]) show(item).catch(() => {});
  },
  state() { return { ...state }; },
  restore(s) { /* used by the share link step */ for (const item of ITEMS) if (s && typeof s[item.key] === 'boolean' && s[item.key] !== state[item.key]) document.querySelector(`#legend button[data-ctx="${item.key}"]`)?.click(); },
  dispose() { for (const item of ITEMS) hide(item); }
};
