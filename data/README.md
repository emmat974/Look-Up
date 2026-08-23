# Embedded sky data

## `bright-stars.json`

A 70-star, display-oriented derivative of HYG Stellar Database 4.1 by David Nash / Astronexus. Values are rounded for a lightweight browser payload.

Fields:

- `id`: Hipparcos identifier used by constellation lines;
- `name`: common proper name;
- `designation`: Bayer/Flamsteed-style designation;
- `ra`: right ascension in sidereal hours, J2000;
- `dec`: declination in degrees, J2000;
- `mag`: apparent visual magnitude;
- `distance`: distance in light-years;
- `constellation`: source constellation name;
- `spectral`: spectral class used for Canvas colour.

Source: <https://codeberg.org/astronexus/hyg>  
Archived source documentation: <https://github.com/astronexus/HYG-Database>  
License: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

## `constellations.json`

Eleven compact asterism traces designed for the included star subset. Each `lines` entry connects two Hipparcos identifiers found in `bright-stars.json`.

The data is shared under CC BY-SA 4.0. Common modern line conventions and Stellarium’s openly distributed modern skyculture informed the curated selection.
