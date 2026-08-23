import { buildNightPlan } from "./timeline.js";
import {
  addLocalDays,
  calendarPartsFromDateKey,
  instantFromZonedKeys,
  zonedKeys,
} from "../utils/zoned-time.js";

export const OBSERVATION_THRESHOLDS = Object.freeze({
  weather: 68,
  astronomy: 65,
  lunarInterference: 0.16,
});

function validDate(value) {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function noObservationWindow() {
  return {
    basis: "none",
    dateKey: null,
    dayOffset: null,
    bestWindow: null,
    plan: null,
  };
}

function observationCandidate(basis, dateKey, dayOffset, plan) {
  return {
    basis,
    dateKey,
    dayOffset,
    bestWindow: plan.bestWindow,
    plan,
  };
}

/**
 * Finds the next useful observing window from successive local civil dates.
 * A real forecast always wins when it reaches the "good" threshold; the first
 * astronomy-only fallback is retained while the remaining dates are scanned.
 */
export function findNextObservationWindow({
  location,
  startDateKey,
  timeZone,
  utcOffsetSeconds = 0,
  weather = null,
  days = 30,
  nowInstant = null,
} = {}) {
  if (!location || !startDateKey) return noObservationWindow();
  const limit = Math.max(0, Math.trunc(Number(days) || 0));
  const now = nowInstant == null ? null : validDate(nowInstant);
  let astronomicalFallback = null;

  for (let dayOffset = 0; dayOffset < limit; dayOffset += 1) {
    const dateKey = addLocalDays(startDateKey, dayOffset);
    const localNoon = instantFromZonedKeys(dateKey, "12:00", timeZone, utcOffsetSeconds);
    const plan = buildNightPlan(location, localNoon, weather);
    const window = plan.bestWindow;
    if (!window) continue;

    const windowEnd = validDate(window.end);
    if (now && windowEnd && windowEnd <= now) continue;

    if (window.basis === "weather" && Number(window.score) >= OBSERVATION_THRESHOLDS.weather) {
      return observationCandidate("weather", dateKey, dayOffset, plan);
    }

    if (!astronomicalFallback && window.basis === "astronomy" &&
      Number(window.score) >= OBSERVATION_THRESHOLDS.astronomy) {
      astronomicalFallback = observationCandidate("astronomy", dateKey, dayOffset, plan);
    }
  }

  return astronomicalFallback || noObservationWindow();
}

export function isQuietMoonDay(day) {
  return Number.isFinite(Number(day?.maxInterference)) &&
    Number(day.maxInterference) < OBSERVATION_THRESHOLDS.lunarInterference &&
    day?.leastInterference?.isQuiet === true;
}

export function localDayDistance(fromDateKey, toDateKey) {
  const from = calendarPartsFromDateKey(fromDateKey);
  const to = calendarPartsFromDateKey(toDateKey);
  const fromOrdinal = Date.UTC(from.year, from.month, from.day);
  const toOrdinal = Date.UTC(to.year, to.month, to.day);
  return Math.round((toOrdinal - fromOrdinal) / (24 * 60 * 60 * 1000));
}

function dateKeyFor(value, timeZone, utcOffsetSeconds) {
  const date = validDate(value);
  return date ? zonedKeys(date, timeZone, utcOffsetSeconds).dateKey : null;
}

function groupQuietDays(days, timeZone, utcOffsetSeconds) {
  const unique = new Map();
  for (const day of days || []) {
    if (!isQuietMoonDay(day)) continue;
    const dateKey = dateKeyFor(day.date, timeZone, utcOffsetSeconds);
    if (dateKey && !unique.has(dateKey)) unique.set(dateKey, { dateKey, day });
  }
  const quietDays = [...unique.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const runs = [];
  for (const entry of quietDays) {
    const current = runs.at(-1);
    if (current && entry.dateKey === addLocalDays(current.at(-1).dateKey, 1)) current.push(entry);
    else runs.push([entry]);
  }
  return runs;
}

function distanceFromRun(dateKey, run) {
  if (!dateKey || !run.length) return Infinity;
  const start = run[0].dateKey;
  const end = run.at(-1).dateKey;
  if (dateKey >= start && dateKey <= end) return 0;
  return Math.min(Math.abs(localDayDistance(dateKey, start)), Math.abs(localDayDistance(dateKey, end)));
}

function chooseIdealRun(runs, newMoonDateKey) {
  if (!runs.length) return null;
  return runs.slice().sort((a, b) => {
    if (newMoonDateKey) {
      const distance = distanceFromRun(newMoonDateKey, a) - distanceFromRun(newMoonDateKey, b);
      if (distance) return distance;
    }
    const length = b.length - a.length;
    return length || a[0].dateKey.localeCompare(b[0].dateKey);
  })[0];
}

/**
 * Derives concise lunar planning data from buildMoonForecast output.
 */
export function deriveLunarPlanning(moonForecast, {
  timeZone,
  utcOffsetSeconds = 0,
} = {}) {
  const milestones = moonForecast?.milestones || {};
  const phases = [
    { type: "newMoon", date: validDate(milestones.newMoon) },
    { type: "firstQuarter", date: validDate(milestones.firstQuarter) },
    { type: "fullMoon", date: validDate(milestones.fullMoon) },
    { type: "lastQuarter", date: validDate(milestones.lastQuarter) },
  ].filter((phase) => phase.date)
    .sort((a, b) => a.date - b.date);

  const nextPhase = phases[0] ? {
    ...phases[0],
    dateKey: dateKeyFor(phases[0].date, timeZone, utcOffsetSeconds),
  } : null;
  const newMoonDate = validDate(milestones.newMoon);
  const newMoonDateKey = dateKeyFor(newMoonDate, timeZone, utcOffsetSeconds);
  const runs = groupQuietDays(moonForecast?.days, timeZone, utcOffsetSeconds);
  const selected = chooseIdealRun(runs, newMoonDateKey);
  const idealPeriod = selected ? {
    startDateKey: selected[0].dateKey,
    endDateKey: selected.at(-1).dateKey,
    dayCount: selected.length,
    days: selected.map((entry) => entry.day),
    containsNewMoon: Boolean(newMoonDateKey && distanceFromRun(newMoonDateKey, selected) === 0),
    distanceToNewMoonDays: newMoonDateKey ? distanceFromRun(newMoonDateKey, selected) : null,
  } : null;

  return { nextPhase, idealPeriod };
}
