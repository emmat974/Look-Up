import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  addLocalDays,
  addLocalMinutes,
  instantFromZonedKeys,
  isValidDateKey,
  isValidTimeKey,
  zonedKeys,
} from "../js/utils/zoned-time.js";
import { normalizeWeather, weatherAt } from "../js/modules/weather.js";

assert(isValidDateKey("2028-02-29"), "a real leap day is accepted");
assert(!isValidDateKey("2027-02-29"), "a false leap day is rejected");
assert(!isValidDateKey("2026-04-31"), "an impossible day is rejected");
assert(!isValidDateKey("2026-13-01"), "an impossible month is rejected");
assert(isValidTimeKey("23:45"));
assert(!isValidTimeKey("24:00"));
assert(!isValidTimeKey("7:30"));
assert.equal(addLocalDays("2028-02-28", 1), "2028-02-29");
assert.equal(addLocalDays("2028-02-29", 1), "2028-03-01");
assert.deepEqual(addLocalMinutes("2026-12-31", "23:55", 15), { dateKey: "2027-01-01", timeKey: "00:10" });

const reunion = instantFromZonedKeys("2026-12-15", "23:45", "Indian/Reunion");
assert.equal(reunion.toISOString(), "2026-12-15T19:45:00.000Z");
const tokyo = instantFromZonedKeys("2026-12-15", "23:45", "Asia/Tokyo");
assert.equal(tokyo.toISOString(), "2026-12-15T14:45:00.000Z");

const parisGap = instantFromZonedKeys("2026-03-29", "02:30", "Europe/Paris");
assert.deepEqual(zonedKeys(parisGap, "Europe/Paris"), { dateKey: "2026-03-29", timeKey: "03:00" });
const parisRepeated = instantFromZonedKeys("2026-10-25", "02:30", "Europe/Paris");
assert.equal(parisRepeated.toISOString(), "2026-10-25T00:30:00.000Z", "the first repeated Paris wall time wins");

const parisSpringStart = instantFromZonedKeys("2026-03-29", "00:00", "Europe/Paris");
const parisSpringEnd = instantFromZonedKeys("2026-03-30", "00:00", "Europe/Paris");
assert.equal(parisSpringEnd - parisSpringStart, 23 * 60 * 60 * 1000, "Paris spring day lasts 23 hours");
const parisAutumnStart = instantFromZonedKeys("2026-10-25", "00:00", "Europe/Paris");
const parisAutumnEnd = instantFromZonedKeys("2026-10-26", "00:00", "Europe/Paris");
assert.equal(parisAutumnEnd - parisAutumnStart, 25 * 60 * 60 * 1000, "Paris autumn day lasts 25 hours");

const sydneyGap = instantFromZonedKeys("2026-10-04", "02:30", "Australia/Sydney");
assert.deepEqual(zonedKeys(sydneyGap, "Australia/Sydney"), { dateKey: "2026-10-04", timeKey: "03:00" });
const sydneyRepeated = instantFromZonedKeys("2026-04-05", "02:30", "Australia/Sydney");
assert.equal(sydneyRepeated.toISOString(), "2026-04-04T15:30:00.000Z", "the first repeated Sydney wall time wins");

for (const timeZone of ["Indian/Reunion", "Europe/Paris", "Europe/Oslo", "Asia/Tokyo", "Australia/Sydney"]) {
  const instant = instantFromZonedKeys("2028-08-23", "21:15", timeZone);
  assert.deepEqual(zonedKeys(instant, timeZone), { dateKey: "2028-08-23", timeKey: "21:15" }, `${timeZone}: future round trip`);
}

const syntheticWeather = {
  hours: [{ date: "2026-08-23T20:00:00.000Z", cloudCover: 10 }],
};
assert(weatherAt(syntheticWeather, new Date("2026-08-23T20:40:00.000Z")), "nearby real forecast is used");
assert.equal(weatherAt(syntheticWeather, new Date("2028-08-23T20:00:00.000Z")), null, "far-future weather is never invented");

const dstWeather = normalizeWeather({
  latitude: 48.8,
  longitude: 2.3,
  timezone: "Europe/Paris",
  timezone_abbreviation: "CEST",
  utc_offset_seconds: 7200,
  hourly: {
    time: ["2026-03-29T01:00", "2026-03-29T03:00"],
    cloud_cover: [10, 20],
  },
});
assert.deepEqual(dstWeather.hours.map((hour) => hour.date), [
  "2026-03-29T00:00:00.000Z",
  "2026-03-29T01:00:00.000Z",
], "weather hours use the IANA offset at each timestamp");

const require = createRequire(import.meta.url);
globalThis.Astronomy = require("../vendor/astronomy.browser.min.js");
const { buildNightPlan } = await import("../js/modules/timeline.js");
const { buildTonightMilkyWayPlan } = await import("../js/modules/milky-way.js");
const { buildMoonForecast } = await import("../js/modules/moon-forecast.js");

const tromso = { latitude: 69.6492, longitude: 18.9553, elevation: 0 };
const summerNoon = instantFromZonedKeys("2026-06-21", "12:00", "Europe/Oslo");
const summerPlan = buildNightPlan(tromso, summerNoon, null);
assert(summerPlan.points.length > 0, "polar summer still produces a deterministic timeline");
assert.equal(summerPlan.bestWindow, null, "midnight sun has no dark observing window");
const winterNoon = instantFromZonedKeys("2026-12-21", "12:00", "Europe/Oslo");
const winterPlan = buildNightPlan(tromso, winterNoon, null);
assert(winterPlan.points.some((point) => point.astronomicalPotential > 0), "polar winter retains astronomy-only potential");
const polarMoon = buildMoonForecast(tromso, new Date("2026-01-15T12:00:00Z"), {
  days: 7,
  timeZone: "Europe/Oslo",
});
assert(polarMoon.days.some((day) => day.rise === null && day.set === null), "a polar civil day may legitimately have no moonrise or moonset");

const reunionLocation = { latitude: -20.8789, longitude: 55.4481, elevation: 40 };
const futureMilky = buildTonightMilkyWayPlan(reunionLocation, reunion, {
  dateKey: "2028-02-29",
  timeZone: "Indian/Reunion",
  weather: syntheticWeather,
});
assert.equal(zonedKeys(futureMilky.start, "Indian/Reunion").dateKey, "2028-02-29");
assert.equal(futureMilky.weatherAvailable, false, "future Milky Way plan remains astronomy-only outside weather coverage");

console.log("Global time, timezone, DST, polar and future-weather smoke tests passed.");
