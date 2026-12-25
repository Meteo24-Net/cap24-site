# Data files

Static files drawn as context on the globe. Each keeps the licence of its source.

| File | Source | Licence | What CAP24 changed |
|---|---|---|---|
| `plate-boundaries.geojson` | Peter Bird (2003), "An updated digital model of plate boundaries", Geochemistry Geophysics Geosystems 4(3), 1027; GIS version by Hugo Ahlenius, Nordpil (github.com/fraxen/tectonicplates) | Open Data Commons Attribution 1.0 | Fewer points per line; only the boundary name kept |
| `active-faults.geojson` | GEM Global Active Faults Database: Styron, Richard, and Marco Pagani. "The GEM Global Active Faults Database." Earthquake Spectra, vol. 36, no. 1_suppl, Oct. 2020, pp. 160-180, doi:10.1177/8755293020944182 (github.com/GEMScienceTools/gem-global-active-faults, harmonized file) | CC BY-SA 4.0 | Fewer points per line; three attributes kept (name `n`, slip type `s`, and a short type code `k`). **This changed file is licensed CC BY-SA 4.0**, as the source requires |

The CAP24 code in this repository is under its own licence; these two files are not.
Made on 25 December 2026 from the sources as they were that day. To refresh, run the preparation again from the source repositories.
