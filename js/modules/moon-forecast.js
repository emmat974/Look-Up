import { calculateBodyPosition, createObserver } from "./astronomy.js";
import { moonPhaseName, moonShadowTranslation } from "./moon.js";
import { clamp } from "../utils/math.js";

const A = globalThis.Astronomy;
const DAY_MS = 24 * 60 * 60 * 1000;

function unwrap(value) {
  return value?.date instanceof Date ? value.date : null;
}

function fixedOffsetDayBounds(referenceDate, dayOffset, utcOffsetSeconds) {
  const offsetMs = utcOffsetSeconds * 1000;
  const localDay = Math.floor((referenceDate.getTime() + offsetMs) / DAY_MS) + dayOffset;
  const start = new Date(localDay * DAY_MS - offsetMs);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

function partsAt(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(formatter.formatToParts(date)
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)]));
}

function zoneOffsetAt(date, timeZone) {
  const parts = partsAt(date, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
    Math.floor(date.getTime() / 1000) * 1000;
}

function zonedMidnight(year, month, day, timeZone) {
  const wallTime = Date.UTC(year, month - 1, day);
  let instant = wallTime;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    instant = wallTime - zoneOffsetAt(new Date(instant), timeZone);
  }
  return new Date(instant);
}

function localDayBounds(referenceDate, dayOffset, timeZone, utcOffsetSeconds) {
  if (!timeZone) return fixedOffsetDayBounds(referenceDate, dayOffset, utcOffsetSeconds);
  try {
    const referenceParts = partsAt(referenceDate, timeZone);
    const calendar = new Date(Date.UTC(referenceParts.year, referenceParts.month - 1, referenceParts.day + dayOffset));
    const nextCalendar = new Date(Date.UTC(referenceParts.year, referenceParts.month - 1, referenceParts.day + dayOffset + 1));
    return {
      start: zonedMidnight(calendar.getUTCFullYear(), calendar.getUTCMonth() + 1, calendar.getUTCDate(), timeZone),
      end: zonedMidnight(nextCalendar.getUTCFullYear(), nextCalendar.getUTCMonth() + 1, nextCalendar.getUTCDate(), timeZone),
    };
  } catch {
    return fixedOffsetDayBounds(referenceDate, dayOffset, utcOffsetSeconds);
  }
}

function eventInsideDay(event, start, end) {
  return event && event >= start && event < end ? event : null;
}

function interferenceAt(moon) {
  if (moon.altitude <= -5) return 0;
  return clamp(moon.illumination, 0, 1) * clamp((moon.altitude + 5) / 60, 0, 1);
}

function interferenceLabel(value) {
  if (value < .16) return "Impact faible";
  if (value < .42) return "Impact modéré";
  return "Impact important";
}

function leastInterferenceWindow(samples) {
  const dark = samples.filter((sample) => sample.sunAltitude <= -12);
  if (!dark.length) return null;
  const quiet = dark.filter((sample) => sample.interference <= .22);
  const candidates = quiet.length ? quiet : [dark.slice().sort((a, b) => a.interference - b.interference)[0]];
  let bestGroup = [];
  let current = [];
  for (const sample of candidates) {
    if (!current.length || sample.date.getTime() - current.at(-1).date.getTime() <= 65 * 60 * 1000) {
      current.push(sample);
    } else {
      if (current.length > bestGroup.length) bestGroup = current;
      current = [sample];
    }
  }
  if (current.length > bestGroup.length) bestGroup = current;
  const group = bestGroup.length ? bestGroup : candidates.slice(0, 1);
  return {
    start: group[0].date,
    end: new Date(group.at(-1).date.getTime() + 60 * 60 * 1000),
    interference: group.reduce((sum, item) => sum + item.interference, 0) / group.length,
    isQuiet: quiet.length > 0,
  };
}

function phaseMilestone(angle, fromDate) {
  try {
    return unwrap(A.SearchMoonPhase(angle, fromDate, 40));
  } catch {
    return null;
  }
}

export function buildMoonForecast(location, referenceDate, { days = 30, utcOffsetSeconds = 0, timeZone } = {}) {
  if (!A?.SearchMoonPhase) throw new Error("Le cycle lunaire n’est pas disponible.");
  const observer = createObserver(location);
  const output = [];
  for (let index = 0; index < days; index += 1) {
    const { start, end } = localDayBounds(referenceDate, index, timeZone, utcOffsetSeconds);
    const dayDuration = end.getTime() - start.getTime();
    const midday = new Date(start.getTime() + dayDuration / 2);
    const moon = calculateBodyPosition("Moon", midday, location, false);
    let rise = null;
    let set = null;
    try {
      const limitDays = dayDuration / DAY_MS;
      rise = eventInsideDay(unwrap(A.SearchRiseSet(A.Body.Moon, observer, +1, start, limitDays)), start, end);
      set = eventInsideDay(unwrap(A.SearchRiseSet(A.Body.Moon, observer, -1, start, limitDays)), start, end);
    } catch {
      // A rise or set can legitimately be absent at extreme latitudes.
    }
    const samples = [];
    const sampleCount = Math.max(23, Math.round(dayDuration / (60 * 60 * 1000)));
    for (let hour = 0; hour < sampleCount; hour += 1) {
      const date = new Date(start.getTime() + Math.min(dayDuration - 1, (hour + .5) * 60 * 60 * 1000));
      const sun = calculateBodyPosition("Sun", date, location, false);
      const sampledMoon = calculateBodyPosition("Moon", date, location, false);
      samples.push({
        date,
        sunAltitude: sun.geometricAltitude,
        moonAltitude: sampledMoon.altitude,
        interference: interferenceAt(sampledMoon),
      });
    }
    const darkSamples = samples.filter((sample) => sample.sunAltitude <= -12);
    const maxInterference = darkSamples.length ? Math.max(...darkSamples.map((sample) => sample.interference)) : interferenceAt(moon);
    output.push({
      index,
      date: start,
      phaseAngle: moon.phaseAngle,
      phaseName: moonPhaseName(moon.phaseAngle),
      illumination: moon.illumination,
      shadow: moonShadowTranslation(moon.phaseAngle),
      rise,
      set,
      impact: interferenceLabel(maxInterference),
      maxInterference,
      leastInterference: leastInterferenceWindow(samples),
    });
  }
  return {
    days: output,
    milestones: {
      newMoon: phaseMilestone(0, referenceDate),
      firstQuarter: phaseMilestone(90, referenceDate),
      fullMoon: phaseMilestone(180, referenceDate),
      lastQuarter: phaseMilestone(270, referenceDate),
    },
  };
}
