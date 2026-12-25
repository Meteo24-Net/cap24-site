// Share link for the globe views of cap24.org (layer contract GMF-WEB-LAYER-001, section 6).
// Address form: <route>?v=1&c=<lon>,<lat>,<zoom>&o=<overlay ids>&sel=<item key>
//   v    format version; only 1 exists. Another value: c, o and sel are ignored and the view opens as usual.
//   c    centre of the globe and zoom, for example c=44.80,41.70,4.5
//   o    overlays switched on, by id (earthquake view: plates, faults). An empty o= means none.
//   sel  the item whose panel is open (earthquake, internet outage, cyclone). If it has left the feed, the view
//        opens with the line "This item is no longer in the feed".
// Parameters that already existed keep working and stay in the link: alert, country, sec, feed, look.
// Unknown or malformed parts are ignored. Nothing is stored and nothing is sent anywhere: the link is only text.
// Plain script, no build step: sets window.CAP24_SHARE. index.html reads the link before the globe is created
// and calls mount(map, …) once the globe is on screen.
(() => {
  'use strict';

  function read() {
    const out = { c: null, o: null, sel: null };
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return out; }
    const v = q.get('v');
    if (v !== null && v !== '1') return out;
    const c = (q.get('c') || '').split(',').map(Number);
    if (c.length === 3 && c.every(Number.isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 85 && c[2] >= 0 && c[2] <= 18) out.c = c;
    if (q.has('o')) out.o = q.get('o').split(',').filter(s => /^[a-z0-9-]{1,40}$/.test(s));
    const sel = q.get('sel');
    if (sel && sel.length <= 160) out.sel = sel;
    return out;
  }

  // The address of the view as it is on screen now
  function link(map, opts) {
    const u = new URL(location.href);
    ['v', 'c', 'o', 'sel', 'look'].forEach(k => u.searchParams.delete(k));
    u.hash = '';
    u.searchParams.set('v', '1');
    const ctr = map.getCenter();
    const lon = ((ctr.lng + 540) % 360 + 360) % 360 - 180;   // the slow rotation adds whole turns; bring it back to -180…180
    u.searchParams.set('c', `${lon.toFixed(2)},${ctr.lat.toFixed(2)},${map.getZoom().toFixed(1)}`);
    const o = opts.overlays ? opts.overlays() : null;
    if (o) u.searchParams.set('o', o.join(','));
    const sel = opts.sel ? opts.sel() : null;
    if (sel) u.searchParams.set('sel', sel);
    const look = window.CAP24_LOOK && window.CAP24_LOOK.name;
    if (look) u.searchParams.set('look', look);
    return u.origin + u.pathname + u.search.replace(/%2C/gi, ',');
  }

  // A short line over the globe, for example when the linked item has left the feed
  function note(text) {
    const host = document.getElementById('map');
    if (!host) return;
    const p = document.createElement('p');
    p.className = 'share-note';
    p.setAttribute('role', 'status');
    p.textContent = text;
    host.append(p);
    setTimeout(() => p.remove(), 9000);
  }

  function mount(map, opts) {
    const host = document.getElementById('map');
    if (!host || document.getElementById('shareLink')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'shareLink';
    b.title = 'Copy a link that opens the globe on this view';
    const label = 'Copy link to this view';
    b.textContent = label;
    const say = document.createElement('span');
    say.className = 'sr-only';
    say.setAttribute('role', 'status');
    let timer = 0;
    const done = text => {
      b.textContent = text; say.textContent = text;
      clearTimeout(timer);
      timer = setTimeout(() => { b.textContent = label; say.textContent = ''; }, 3000);
    };
    b.addEventListener('click', () => {
      const url = link(map, opts || {});
      const inBar = () => { try { history.replaceState(null, '', url); done('Link is in the address bar'); } catch (e) { done('Link could not be made'); } };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => done('Link copied'), inBar);
      else inBar();
    });
    host.append(b, say);
    // On a wide screen the button sits beside the look switch, so it does not take room from the legend below
    const place = () => {
      const ch = document.getElementById('lookChooser');
      if (!ch || window.matchMedia('(max-width: 720px)').matches) { b.style.left = ''; b.style.top = ''; return; }
      b.style.left = (ch.offsetLeft + ch.offsetWidth + 8) + 'px';
      b.style.top = ch.offsetTop + 'px';
    };
    place();
    window.addEventListener('resize', place);
  }

  window.CAP24_SHARE = Object.freeze({ read, link, note, mount });
})();
