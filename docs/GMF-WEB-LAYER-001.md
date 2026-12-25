# GMF-WEB-LAYER-001 — cap24.org layer contract and two-week globe plan

Draft 0.1 · 25 December 2026 · for review by Teimuraz Tsagareishvili
Applies to: `Meteo24-Net/cap24-site` (main at `ee31dca`, 22 Dec 2026). Parent spec: GMF-WEB-001.

## 1. Why this comes first

`index.html` is 3,348 lines and serves seven views through 41 `MODE ===` branches. Each view already follows the same unwritten pattern (`setupX`, `refreshX`, `xShown`, `renderXList`, `addXLayers`, `highlightX`, `flyX`, `openX`). The level and colour rules are copied into `index.html`, `a.html` and `social.html`. Adding five more layers on top of this will break existing views. This contract writes the pattern down once, so every new layer is one file and one line in a table.

No visible change to the site comes from step 1. That is its acceptance test.

## 2. What we take from God's Eye View, and what we do not

Taken (ideas, data sources, and data-handling logic re-written for MapLibre; MIT, credited in the README):
- one module per layer, with a registry
- cyclone advisories (NOAA NHC, CPHC; JTWC)
- observed cloud imagery on a history timeline
- animated forecast wind (NOAA GFS or ECMWF)
- share links that carry the view state
- stale-feed and "estimate" labelling on every card

Not taken: aircraft, military flights, vessels, satellites, CCTV, licence-plate cameras, street-level photos, traffic, radio, news and conflict feeds, AI voice and AI scene summary, sensor "looks" (FLIR, night vision), Google Photorealistic 3D tiles, the name. Reasons: off mission, surveillance framing with authorities, no AI near alert content, and tile terms limited to personal non-commercial use.

Their rendering code (CesiumJS, Vue, Node server) cannot run on our MapLibre page and is not copied.

## 3. Two kinds of layer

- **View**: has its own address, hero text, list, legend and panel. Today: `all`, `weather`, `seismic`, `internet`, `air`, `space`, `fires` (and `tv`, which has no globe). New: `cyclones`.
- **Overlay**: drawn on top of one or more views, switched from the legend, no list of its own. New: tectonic plates, active faults, ShakeMap contours (seismic view); cloud imagery, wind (weather and cyclones views).

## 4. The contract

Each layer is one native ES module in `layers/<id>.js` (no build step, as today). It exports one object:

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | short name, used in the address and the share link |
| `kind` | yes | `view` or `overlay` |
| `route` | views | address, under `/category/` for CAP data or `/context/` for anything that is not CAP |
| `hosts` | overlays | ids of the views it may appear on |
| `isCap` | yes | `true` only for official CAP alerts; everything else shows the line "data, not CAP" |
| `sources` | yes | list of `{ name, url, licence, via }`; drives the data note and the map credits |
| `refreshMs` | yes | polling interval; `0` for static data |
| `staleAfterMs` | yes | after this the status line and every card say the data is old |
| `text` | views | title, hero heading, hero paragraph, loading text, aria labels |
| `setup(ctx)` | yes | builds legend rows and filters |
| `refresh()` | yes | fetches the data, updates the status line and redraws; on failure keeps the last good data and says so |
| `highlight(key)` / `flyTo(key)` | views | marks one item on the globe; moves the globe to it |
| `addLayers(map)` | yes | adds MapLibre sources and layers; ids prefixed `<id>-` |
| `paint(shown)` | yes | applies the current filter |
| `renderList(shown)` | views | fills the list |
| `open(key, fly)` | views | fills the panel |
| `state()` / `restore(s)` | yes | filter state for the share link |
| `dispose(map)` | overlays | removes its layers when switched off |

`ctx` gives the shared helpers that already exist: `el`, `fmtTime`, `regionName`, the status line, the panel, the legend container, and `fetchJson` with timeout.

Rules:
1. A layer never writes into another layer's DOM or map layers.
2. Third-party keys stay in the Worker. A keyed source gets one `/api/<id>` route with caching, like `/api/fires`.
3. A new view is noindex until it is added to `_headers` and `sitemap.xml` on purpose.
4. Every item keeps its source label. Sources are shown side by side, never merged (as with USGS and EMSC).
5. Model output and estimates are labelled as such on the card and in the legend.
6. No AI creates, classifies, translates or changes any text shown.
7. Colour never carries meaning alone; no green for alert levels (demo rules 7a).

## 5. Shared rules in one place

`assets/levels.js` holds `SEV_ORDER`, `SEV_COLOR`, `SEV_INK`, `sevLabel`, `sevOf` and the level rules. `index.html`, `a.html`, `social.html` and `test/nea-fog/` import it. The README line "change all three together" is removed when this is done.

## 6. Share link

Address form: `<route>?v=1&c=<lon>,<lat>,<zoom>&o=<overlay ids>&f=<layer state>&sel=<item key>`. Unknown parts are ignored. An item that has left the feed opens the view with the line "This item is no longer in the feed". Existing parameters (`?alert=`, `?country=`, `?sec=`) keep working.

## 7. Migration order for step 1

1. `assets/levels.js` and the three pages that copy it.
2. Registry and router (`ROUTES` becomes a table built from the modules).
3. Move `fires` first (newest, smallest), compare against production, then `air`, `space`, `internet`, `seismic`.
4. `all` and `weather` (CAP views) last, with `tv` untouched.

Acceptance: each of the seven addresses and `/tv` shows the same counts, list order, legend, panel content and credits as production for the same moment; old addresses still forward; phone layout unchanged at 720 px.

## 8. Two-week plan (26 Dec 2026 – 8 Jan 2027)

| Days | Work | Output | Cut rule |
|---|---|---|---|
| 1–2 | Layer contract (this document), migration | no visible change | none: must finish |
| 3–5 | Seismic package: plates, faults, ShakeMap contours, 30-day time slider | overlays on `/context/seismic` | faults wait if the licence is not cleared |
| 6–8 | Cyclones view | `/context/cyclones` | JTWC waits if its terms are unclear; NHC and CPHC ship |
| 9–10 | Share link; cloud imagery with timeline | `?v=1…`; overlay on weather and cyclones | imagery limited to regions with a free public source |
| 11–12 | Wind animation | overlay | first item dropped if days 1–10 run late |
| 13–14 | Review: licences, labels, phone, accessibility, merge | main | — |

Checked before day 3, not built as layers: whether NOAA tsunami bulletins and GDACS already arrive through Alert-Hub as CAP. Volcanoes and floods stay in 2027.

Licences to confirm before use: GEM Global Active Faults (share-alike expected), plate boundary dataset, JTWC products, the cloud imagery source for Europe and the Caucasus.

## 9. Planning fields

- Owner and lead organisation: to confirm (proposed: Teimuraz, Smartnet build; GMF owns the open visual layer).
- Capacity: to confirm in hours for the two weeks, beside the Media Dashboard.
- Funding: self-funded.
- Authority gate: none for context layers (not CAP, demonstration site). Source terms are the gate.
- Readiness gate: section 7 acceptance for step 1; per-layer checklist in section 4 rules for each new layer.
- Kill criterion: if step 1 is not at parity with production by the end of day 3, new layers stop and only the seismic overlays are added to the existing page.

## 10. Open questions

1. Who writes the code: Claude on branches with review per file, or Smartnet from this spec?
2. Does the Media Dashboard run in parallel during these two weeks?
3. Does the seismic centre at Ilia State University want its name on the seismic view once the overlays are in?
