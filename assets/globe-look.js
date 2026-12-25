// CAP24 globe looks (visual upgrade, preview stage). Plan: docs/GMF-WEB-LAYER-001.md.
//
// A "look" changes how the Earth itself is drawn. It never changes alert data, alert colours or any text.
// Chosen with ?look= in the address; without it the globe is exactly as before.
//   ?look=dark   today's dark map, plus atmosphere glow, stars, shaded relief and the live night side
//   ?look=sat    the same, on NASA Blue Marble imagery (a static picture of the Earth, not live)
//
// Plain script, no build step: sets window.CAP24_LOOK. index.html calls prepareStyle(style) before the map is
// made and onStyleLoad(map) when the style has loaded, before any view adds its own layers.
(() => {
  'use strict';

  const LOOKS = { dark: 'Dark, upgraded', sat: 'Satellite' };
  const asked = new URLSearchParams(location.search).get('look');
  const name = Object.prototype.hasOwnProperty.call(LOOKS, asked) ? asked : '';
  const shown = asked !== null;          // the chooser appears only when the address carries ?look
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = window.matchMedia('(max-width: 720px)').matches;
  // Preview tuning only: ?atm=0..1 sets the strength of the atmosphere glow
  const atmAsked = parseFloat(new URLSearchParams(location.search).get('atm'));
  const ATM = atmAsked >= 0 && atmAsked <= 1 ? atmAsked : 0.3;

  // ---- Sources (all free to use with credit) ------------------------------
  // Elevation: Terrain Tiles on AWS Open Data (Mapzen "terrarium" encoding)
  const DEM = {
    type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 10,
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    attribution: 'Relief: Terrain Tiles (Mapzen, AWS Open Data)'
  };
  // Imagery: NASA Global Imagery Browse Services (GIBS), Blue Marble with shaded relief and bathymetry
  const BLUE_MARBLE = {
    type: 'raster', tileSize: 256, maxzoom: 8,
    tiles: ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg'],
    attribution: 'Imagery: NASA Blue Marble (GIBS), a static picture, not live'
  };

  // ---- Where the sun is ---------------------------------------------------
  // Sub-solar point (the place where the sun is straight overhead) for a moment in time. Accurate to about a
  // degree, which is enough to draw the night side; this is a picture, not an astronomical almanac.
  const RAD = Math.PI / 180;
  function subsolar(date) {
    const d = (date - Date.UTC(2000, 0, 1, 12)) / 86400000;            // days since J2000
    const L = (280.460 + 0.9856474 * d) % 360;                          // mean longitude of the sun
    const g = ((357.528 + 0.9856003 * d) % 360) * RAD;                  // mean anomaly
    const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;   // ecliptic longitude
    const eps = (23.439 - 0.0000004 * d) * RAD;                         // tilt of the Earth's axis
    const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));            // declination = latitude of the point
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / RAD;
    const gmst = (280.46061837 + 360.98564736629 * d) % 360;            // Greenwich sidereal angle
    let lng = ((ra - gmst) % 360 + 540) % 360 - 180;
    return { lat: dec / RAD, lng };
  }

  // The part of the Earth where the sun is lower than `alt` degrees (0 = night, -6 and -12 = deeper twilight),
  // as one polygon that runs along the boundary and closes over the dark pole.
  function darkSide(sun, alt) {
    const dec = sun.lat * RAD, sinH = Math.sin(alt * RAD);
    const A = Math.sin(dec);
    const ring = [];
    for (let lng = -180; lng <= 180; lng += 2) {
      const B = Math.cos(dec) * Math.cos((lng - sun.lng) * RAD);
      const R = Math.hypot(A, B) || 1e-9;
      const s = Math.max(-1, Math.min(1, sinH / R));
      const alpha = Math.atan2(B, A);
      // Two solutions; take the one on the dark pole's side of the day/night line
      let lat = (dec > 0 ? Math.asin(s) - alpha : Math.PI - Math.asin(s) - alpha) / RAD;
      lat = ((lat + 180) % 360 + 360) % 360 - 180;
      if (lat > 90) lat = 180 - lat; else if (lat < -90) lat = -180 - lat;
      ring.push([lng, Math.max(-89.9, Math.min(89.9, lat))]);
    }
    const pole = dec > 0 ? -89.9 : 89.9;
    ring.push([180, pole], [-180, pole], ring[0]);
    return { type: 'Feature', properties: { alt }, geometry: { type: 'Polygon', coordinates: [ring] } };
  }
  const nightData = () => {
    const sun = subsolar(Date.now());
    return { type: 'FeatureCollection', features: [0, -6, -12].map(a => darkSide(sun, a)) };
  };

  // ---- Before the map is made --------------------------------------------
  function prepareStyle(style) {
    if (!name) return style;
    style.sources = style.sources || {};
    style.layers = style.layers || [];

    // Atmosphere: a soft glow at the edge of the globe that fades out as the visitor zooms in
    // Kept low on purpose: a strong glow washes the whole globe and dulls the alert colours
    style.sky = { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, ATM, 4, ATM * 0.8, 7, 0] };

    const firstSymbol = () => { const i = style.layers.findIndex(l => l.type === 'symbol'); return i < 0 ? style.layers.length : i; };

    if (name === 'sat') {
      // Keep borders and place names from the base map; replace land and water fills with the picture
      style.layers = style.layers.filter(l => l.type === 'background' || l.type === 'symbol' || (l.type === 'line' && /boundary|admin|border/i.test(l.id)));
      style.sources.cap24_imagery = BLUE_MARBLE;
      const bg = style.layers.findIndex(l => l.type === 'background');
      style.layers.splice(bg + 1, 0, { id: 'cap24-imagery', type: 'raster', source: 'cap24_imagery',
        // Dimmed and slightly desaturated, so alert colours stay the brightest thing on the globe
        paint: { 'raster-brightness-max': 0.72, 'raster-saturation': -0.25, 'raster-contrast': 0.05, 'raster-fade-duration': 200 } });
      for (const l of style.layers) {
        if (l.type === 'line') l.paint = Object.assign({}, l.paint, { 'line-color': 'rgba(255,255,255,0.35)' });
        if (l.type === 'symbol') l.paint = Object.assign({}, l.paint, { 'text-color': '#f2f5fa', 'text-halo-color': 'rgba(4,8,16,0.85)', 'text-halo-width': 1.2 });
      }
    }

    // Shaded relief. Lighter on phones: lower detail, to save data and battery
    if (name === 'dark') {
      style.sources.cap24_dem = Object.assign({}, DEM, small ? { maxzoom: 7 } : {});
      style.layers.splice(firstSymbol(), 0, { id: 'cap24-relief', type: 'hillshade', source: 'cap24_dem',
        paint: { 'hillshade-exaggeration': 0.55, 'hillshade-shadow-color': '#02060d', 'hillshade-highlight-color': '#5f7fae', 'hillshade-accent-color': '#0a1424' } });
    }

    // The night side, redrawn every few minutes. Three steps (sunset, civil and nautical twilight) give a soft edge
    style.sources.cap24_night = { type: 'geojson', data: nightData() };
    style.layers.splice(firstSymbol(), 0, { id: 'cap24-night', type: 'fill', source: 'cap24_night',
      paint: { 'fill-color': '#01030a', 'fill-opacity': name === 'sat' ? 0.2 : 0.15, 'fill-antialias': false } });
    return style;
  }

  // ---- When the style has loaded -----------------------------------------
  function onStyleLoad(map) {
    document.getElementById('map').classList.toggle('look-on', !!name);
    if (name) {
      // Light the atmosphere from where the sun is now
      const setSun = () => {
        const sun = subsolar(Date.now());
        try { map.setLight({ anchor: 'map', position: [1.5, 90 + sun.lng, 90 - sun.lat] }); } catch (e) { /* older engine: glow stays even */ }
        const src = map.getSource('cap24_night');
        if (src) src.setData(nightData());
      };
      setSun();
      setInterval(setSun, 5 * 60 * 1000);
    }
    if (shown) chooser();
  }

  // The night shade sits under whatever a view adds later; views that tint the base map must leave it alone
  const ownLayer = id => /^cap24-/.test(id);

  // ---- Preview chooser ----------------------------------------------------
  function chooser() {
    if (document.getElementById('lookChooser')) return;
    const box = document.createElement('div');
    box.id = 'lookChooser';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Globe look (preview)');
    const mk = (key, label) => {
      const a = document.createElement('a');
      const u = new URL(location.href); u.searchParams.set('look', key);
      a.href = u.pathname + u.search;
      a.textContent = label;
      if (key === (name || 'now')) a.setAttribute('aria-current', 'true');
      return a;
    };
    const hd = document.createElement('span'); hd.textContent = 'GLOBE LOOK · PREVIEW';
    box.append(hd, mk('now', 'Today'), mk('dark', LOOKS.dark), mk('sat', LOOKS.sat));
    document.getElementById('map').append(box);
  }

  window.CAP24_LOOK = Object.freeze({ name, reduce, prepareStyle, onStyleLoad, ownLayer, subsolar });
})();
