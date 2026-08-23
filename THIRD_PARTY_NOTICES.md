# Third-party notices

## Astronomy Engine 2.1.19

`vendor/astronomy.browser.min.js` is distributed by the [Astronomy Engine project](https://github.com/cosinekitty/astronomy), Copyright © 2019–2025 Don Cross, under the MIT License. The complete upstream license is included in `vendor/ASTRONOMY-ENGINE-LICENSE.txt`.

## Three.js r185

`vendor/three.module.min.js` and `vendor/three.core.min.js` are distributed by the [Three.js project](https://github.com/mrdoob/three.js/releases/tag/r185), Copyright © 2010–2026 Three.js authors, under the MIT License. The complete upstream license is included in `vendor/THREE-LICENSE.txt`. Three.js is loaded locally and only powers the Milky Way AR viewer; it performs no astronomical calculations.

## HYG Stellar Database 4.1

`data/bright-stars.json` is a filtered, rounded derivative of the [HYG Stellar Database 4.1](https://codeberg.org/astronexus/hyg) by David Nash / Astronexus. It retains only the fields used by Look Up and is shared under the [Creative Commons Attribution-ShareAlike 4.0 International License](https://creativecommons.org/licenses/by-sa/4.0/).

## Constellation lines

`data/constellations.json` contains a compact project-local selection of modern asterism connections keyed by Hipparcos identifiers. It is distributed under CC BY-SA 4.0 alongside the HYG-derived catalogue. Common modern line conventions and the [Stellarium modern skyculture](https://github.com/Stellarium/stellarium/tree/master/skycultures/modern) informed the selection.

## Live services

- Map rendering: [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js), BSD-3-Clause.
- Basemap: [OpenFreeMap](https://openfreemap.org/).
- Map and place data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL; queried through the public Overpass API.
- Place search and reverse geocoding: [Nominatim](https://nominatim.org/), using OpenStreetMap contributor data and the public usage policy.
- Weather forecasts: [Open-Meteo](https://open-meteo.com/), subject to its published terms and attribution requirements.

Look Up does not redistribute live map tiles, Overpass responses, or Open-Meteo forecasts. Short-lived responses may be cached in the user’s browser.
