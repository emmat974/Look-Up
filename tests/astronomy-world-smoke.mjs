import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
globalThis.Astronomy = require("../vendor/astronomy.browser.min.js");

const { buildMoonForecast } = await import("../js/modules/moon-forecast.js");
const {
  buildMilkyWayCalendar,
  buildTonightMilkyWayPlan,
  galacticCorePosition,
} = await import("../js/modules/milky-way.js");

const reference = new Date("2026-08-23T00:00:00Z");
const places = [
  { name: "La Réunion", latitude: -20.8789, longitude: 55.4481, timeZone: "Indian/Reunion", utcOffsetSeconds: 14400 },
  { name: "Paris", latitude: 48.8566, longitude: 2.3522, timeZone: "Europe/Paris", utcOffsetSeconds: 7200 },
  { name: "Tromsø", latitude: 69.6492, longitude: 18.9553, timeZone: "Europe/Oslo", utcOffsetSeconds: 7200 },
  { name: "Tokyo", latitude: 35.6762, longitude: 139.6503, timeZone: "Asia/Tokyo", utcOffsetSeconds: 32400 },
  { name: "Sydney", latitude: -33.8688, longitude: 151.2093, timeZone: "Australia/Sydney", utcOffsetSeconds: 36000 },
];

for (const place of places) {
  const core = galacticCorePosition(reference, place);
  assert(Number.isFinite(core.altitude) && Number.isFinite(core.azimuth), `${place.name}: horizontal core position`);
  const moon = buildMoonForecast(place, reference, {
    days: 30,
    timeZone: place.timeZone,
    utcOffsetSeconds: place.utcOffsetSeconds,
  });
  assert.equal(moon.days.length, 30, `${place.name}: 30 moon days`);
  for (const day of moon.days) {
    assert(day.phaseAngle >= 0 && day.phaseAngle < 360, `${place.name}: phase angle range`);
    assert(day.illumination >= 0 && day.illumination <= 1, `${place.name}: illumination range`);
    if (day.rise) assert(day.rise >= day.date, `${place.name}: moonrise is inside its local day`);
    if (day.set) assert(day.set >= day.date, `${place.name}: moonset is inside its local day`);
  }
}

const reunion = places[0];
const reunionMoon = buildMoonForecast(reunion, reference, {
  days: 1,
  timeZone: reunion.timeZone,
  utcOffsetSeconds: reunion.utcOffsetSeconds,
});
assert.equal(reunionMoon.milestones.fullMoon.toISOString(), "2026-08-28T04:19:06.085Z");
assert.equal(reunionMoon.milestones.newMoon.toISOString(), "2026-09-11T03:27:28.467Z");
assert(reunionMoon.days[0].set < reunionMoon.days[0].rise, "La Réunion: moonset can precede moonrise in a civil day");

const parisDST = buildMoonForecast(places[1], new Date("2026-10-25T12:00:00Z"), {
  days: 2,
  timeZone: "Europe/Paris",
  utcOffsetSeconds: 3600,
});
assert.equal(parisDST.days[1].date.getTime() - parisDST.days[0].date.getTime(), 25 * 60 * 60 * 1000, "Paris: DST day lasts 25 hours");

const reunionPlan = buildTonightMilkyWayPlan(reunion, reference, { utcOffsetSeconds: reunion.utcOffsetSeconds });
assert(reunionPlan.maxAltitude > 80, "La Réunion: galactic core passes high in the sky");
const tromsoPlan = buildTonightMilkyWayPlan(places[2], reference, { utcOffsetSeconds: places[2].utcOffsetSeconds });
assert(tromsoPlan.maxAltitude < 0, "Tromsø: galactic core remains below the horizon");
assert.equal(tromsoPlan.state, "Non visible");

const calendar = await buildMilkyWayCalendar(reunion, 2026, 7, { utcOffsetSeconds: reunion.utcOffsetSeconds });
assert.equal(calendar.length, 42, "Monthly planner contains six complete weeks");
assert(calendar.every((night) => night.astronomicalPotential >= 0 && night.astronomicalPotential <= 100));

console.log(`Astronomical smoke tests passed for ${places.map((place) => place.name).join(", ")}.`);
