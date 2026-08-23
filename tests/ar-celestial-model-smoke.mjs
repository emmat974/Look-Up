import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const require = createRequire(import.meta.url);
globalThis.Astronomy = require("../vendor/astronomy.browser.min.js");

const [{ buildCelestialModel, CELESTIAL_RADIUS }, { milkyWayVisibilityAt }] = await Promise.all([
  import("../js/modules/ar/celestial-model.js"),
  import("../js/modules/milky-way.js"),
]);

const [rawStars, constellations] = await Promise.all([
  readFile(new URL("../data/bright-stars.json", import.meta.url), "utf8").then(JSON.parse),
  readFile(new URL("../data/constellations.json", import.meta.url), "utf8").then(JSON.parse),
]);
const stars = rawStars.map((star) => {
  const rightAscension = star.ra * globalThis.Astronomy.HOUR2RAD;
  const declination = star.dec * globalThis.Astronomy.DEG2RAD;
  const cosDeclination = Math.cos(declination);
  return {
    ...star,
    x: cosDeclination * Math.cos(rightAscension),
    y: cosDeclination * Math.sin(rightAscension),
    z: Math.sin(declination),
  };
});

const location = { latitude: -21.135, longitude: 55.472, elevation: 1200, label: "Cilaos" };
const date = new Date("2026-09-11T20:30:00.000Z");
const model = buildCelestialModel({
  date,
  location,
  stars,
  constellations,
  planets: [
    { body: "Jupiter", name: "Jupiter", altitude: 34, geometricAltitude: 33, azimuth: 72, magnitude: -2.1, nakedEye: true },
    { body: "Sun", name: "Soleil", altitude: 12, geometricAltitude: 11.5, azimuth: 280, magnitude: -26, nakedEye: true },
  ],
});

assert.equal(model.stars.length, 70, "the compact local HYG catalogue is reused");
assert.equal(model.constellations.labels.length, constellations.length, "each local constellation receives a label");
assert.equal(model.constellations.segments.length, constellations.reduce((sum, item) => sum + item.lines.length, 0), "all known constellation segments remain connected");
assert.equal(model.milkyWay.particles.length, 1050, "the procedural stellar cloud stays bounded for mobile");
assert.equal(model.milkyWay.dust.length, 220, "the procedural dust lane stays bounded for mobile");
assert.equal(model.milkyWay.guide.length, 90, "the real galactic plane is sampled every four degrees");
assert.equal(model.milkyWay.ribbon.positions.length, 91 * 7, "the diffuse ribbon has a compact closed grid");
assert.equal(model.milkyWay.ribbon.indices.length, 90 * 6 * 6, "the ribbon triangle budget is fixed");
assert.equal(model.planets[0].name, "Jupiter", "naked-eye planets can participate in reticle guidance");
assert.equal(model.planets.length, 1, "the Sun is never offered as an AR pointing target");
const planetLength = Math.hypot(...model.planets[0].position);
const planetAltitude = Math.asin(model.planets[0].position[1] / planetLength) * 180 / Math.PI;
assert.ok(Math.abs(planetAltitude - 33) < 1e-7, "planet overlays use geometric altitude consistently near the horizon");

for (let row = 0; row < 7; row += 1) {
  const firstIndex = row;
  const lastIndex = 90 * 7 + row;
  const seamDistance = Math.hypot(...model.milkyWay.ribbon.positions[firstIndex].map(
    (value, axis) => value - model.milkyWay.ribbon.positions[lastIndex][axis],
  ));
  assert.ok(seamDistance < 1e-6, `the galactic ribbon closes geometrically at row ${row}`);
  assert.ok(
    Math.abs(model.milkyWay.ribbon.opacities[firstIndex] - model.milkyWay.ribbon.opacities[lastIndex]) < 1e-12,
    `the galactic ribbon closes photometrically at row ${row}`,
  );
}

const allPositions = [
  ...model.stars.map((item) => item.position),
  ...model.milkyWay.particles.map((item) => item.position),
  ...model.milkyWay.ribbon.positions,
  model.core.position,
];
assert.ok(allPositions.every((position) => position.length === 3 && position.every(Number.isFinite)), "all Three.js world coordinates are finite");

const coreLength = Math.hypot(...model.core.position);
assert.ok(Math.abs(coreLength - (CELESTIAL_RADIUS - 2.1)) < 1e-7, "the Galactic Core lies on the fixed celestial sphere");
const [coreX, coreY, coreZ] = model.core.position.map((value) => value / coreLength);
const recoveredAltitude = Math.asin(coreY) * 180 / Math.PI;
const recoveredAzimuth = (Math.atan2(coreX, -coreZ) * 180 / Math.PI + 360) % 360;
assert.ok(Math.abs(recoveredAltitude - model.core.altitude) < 1e-7, "world Y preserves astronomical altitude");
assert.ok(Math.abs(recoveredAzimuth - model.core.azimuth) < 1e-7, "world X/-Z preserves astronomical azimuth");

const opacityRange = Math.max(...model.milkyWay.ribbon.opacities) - Math.min(...model.milkyWay.ribbon.opacities);
const brightnessRange = Math.max(...model.milkyWay.particles.map((item) => item.brightness))
  - Math.min(...model.milkyWay.particles.map((item) => item.brightness));
assert.ok(opacityRange > .1, "the Milky Way ribbon is not uniform");
assert.ok(brightnessRange > .7, "the stellar cloud has substantial irregularity");

const sixHoursLater = buildCelestialModel({ date: new Date(date.getTime() + 6 * 3600e3), location, stars, constellations });
const coreDot = model.core.position.reduce((sum, value, index) => sum + value * sixHoursLater.core.position[index], 0)
  / (Math.hypot(...model.core.position) * Math.hypot(...sixHoursLater.core.position));
assert.ok(coreDot < .7, "Time Travel rebuilds the fixed sky for the selected instant");

const daytimeReality = milkyWayVisibilityAt(location, new Date("2026-09-12T08:00:00.000Z"), null);
assert.equal(daytimeReality.state, "Non visible", "real daytime visibility remains separate from the visible simulation");
assert.match(daytimeReality.reason, /Soleil/, "daytime reality explains the limiting factor");

console.log("AR celestial sphere, Milky Way layers and Time Travel smoke tests passed.");
