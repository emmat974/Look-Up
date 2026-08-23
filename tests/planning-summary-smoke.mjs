import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { instantFromZonedKeys } from "../js/utils/zoned-time.js";

const require = createRequire(import.meta.url);
globalThis.Astronomy = require("../vendor/astronomy.browser.min.js");

const {
  OBSERVATION_THRESHOLDS,
  deriveLunarPlanning,
  findNextObservationWindow,
  isQuietMoonDay,
  localDayDistance,
} = await import("../js/modules/planning-summary.js");

const reunion = { latitude: -20.8789, longitude: 55.4481, elevation: 40 };

assert.deepEqual(OBSERVATION_THRESHOLDS, {
  weather: 68,
  astronomy: 65,
  lunarInterference: 0.16,
});
assert(isQuietMoonDay({ maxInterference: 0.159, leastInterference: { isQuiet: true } }));
assert(!isQuietMoonDay({ maxInterference: 0.16, leastInterference: { isQuiet: true } }), "the lunar threshold is strict");
assert(!isQuietMoonDay({ maxInterference: 0.1, leastInterference: { isQuiet: false } }));
assert.equal(localDayDistance("2026-03-28", "2026-03-30"), 2, "civil dates remain two days apart across DST");

function moonDay(dateKey, maxInterference, isQuiet = true) {
  return {
    date: instantFromZonedKeys(dateKey, "00:00", "Europe/Paris", 3600),
    maxInterference,
    leastInterference: { isQuiet },
  };
}

const lunar = deriveLunarPlanning({
  milestones: {
    fullMoon: instantFromZonedKeys("2026-10-24", "22:00", "Europe/Paris", 7200),
    newMoon: instantFromZonedKeys("2026-10-26", "06:00", "Europe/Paris", 3600),
  },
  days: [
    moonDay("2026-10-20", 0.1),
    moonDay("2026-10-21", 0.1),
    moonDay("2026-10-22", 0.1),
    moonDay("2026-10-23", 0.1),
    moonDay("2026-10-24", 0.4),
    moonDay("2026-10-25", 0.12),
    moonDay("2026-10-26", 0.08),
    moonDay("2026-10-27", 0.14),
    moonDay("2026-10-28", 0.16),
  ],
}, { timeZone: "Europe/Paris", utcOffsetSeconds: 3600 });

assert.equal(lunar.nextPhase.type, "fullMoon", "the chronologically next milestone wins");
assert.equal(lunar.nextPhase.dateKey, "2026-10-24");
assert.deepEqual({
  startDateKey: lunar.idealPeriod.startDateKey,
  endDateKey: lunar.idealPeriod.endDateKey,
  dayCount: lunar.idealPeriod.dayCount,
  containsNewMoon: lunar.idealPeriod.containsNewMoon,
  distanceToNewMoonDays: lunar.idealPeriod.distanceToNewMoonDays,
}, {
  startDateKey: "2026-10-25",
  endDateKey: "2026-10-27",
  dayCount: 3,
  containsNewMoon: true,
  distanceToNewMoonDays: 0,
}, "the contiguous run around new moon beats a longer distant run, including across DST");

const quarterFirst = deriveLunarPlanning({
  milestones: {
    firstQuarter: instantFromZonedKeys("2026-10-22", "18:00", "Europe/Paris", 7200),
    fullMoon: instantFromZonedKeys("2026-10-24", "22:00", "Europe/Paris", 7200),
    newMoon: instantFromZonedKeys("2026-10-26", "06:00", "Europe/Paris", 3600),
  },
  days: [],
}, { timeZone: "Europe/Paris", utcOffsetSeconds: 7200 });
assert.equal(quarterFirst.nextPhase.type, "firstQuarter", "quarter phases count as important milestones");

const emptyLunar = deriveLunarPlanning({
  milestones: { newMoon: null, firstQuarter: null, fullMoon: null, lastQuarter: null },
  days: [moonDay("2026-10-25", 0.3)],
}, { timeZone: "Europe/Paris" });
assert.equal(emptyLunar.nextPhase, null);
assert.equal(emptyLunar.idealPeriod, null);

const astronomy = findNextObservationWindow({
  location: reunion,
  startDateKey: "2026-09-11",
  timeZone: "Indian/Reunion",
  utcOffsetSeconds: 14400,
  weather: null,
  days: 3,
});
assert.equal(astronomy.basis, "astronomy");
assert(astronomy.bestWindow.score >= 65);

function clearWeather(fromIso, hourCount) {
  const start = new Date(fromIso).getTime();
  return {
    hours: Array.from({ length: hourCount }, (_, index) => ({
      date: new Date(start + index * 60 * 60 * 1000).toISOString(),
      cloudCover: 0,
      visibility: 20000,
      precipitation: 0,
      humidity: 30,
    })),
  };
}

const laterWeather = findNextObservationWindow({
  location: reunion,
  startDateKey: "2026-09-11",
  timeZone: "Indian/Reunion",
  utcOffsetSeconds: 14400,
  weather: clearWeather("2026-09-12T10:00:00.000Z", 20),
  days: 3,
});
assert.equal(laterWeather.basis, "weather", "a later good real forecast outranks an earlier astronomy fallback");
assert.equal(laterWeather.dateKey, "2026-09-12");
assert(laterWeather.bestWindow.score >= 68);

const skipsFinishedWindow = findNextObservationWindow({
  location: reunion,
  startDateKey: "2026-09-11",
  timeZone: "Indian/Reunion",
  utcOffsetSeconds: 14400,
  weather: null,
  days: 3,
  nowInstant: instantFromZonedKeys("2026-09-12", "12:00", "Indian/Reunion", 14400),
});
assert.notEqual(skipsFinishedWindow.dateKey, "2026-09-11", "an already-ended first night is ignored");

const none = findNextObservationWindow({
  location: reunion,
  startDateKey: "2026-09-11",
  timeZone: "Indian/Reunion",
  days: 0,
});
assert.deepEqual(none, {
  basis: "none",
  dateKey: null,
  dayOffset: null,
  bestWindow: null,
  plan: null,
});

console.log("Planning summary smoke tests passed.");
