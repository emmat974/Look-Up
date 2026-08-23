import { calculateBodyPosition, createObserver } from "./astronomy.js";
import { weatherAt } from "./weather.js";
import { clamp } from "../utils/math.js";
import { addLocalDays, instantFromZonedKeys, zonedKeys, zonedParts } from "../utils/zoned-time.js";

const A = globalThis.Astronomy;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

export const GALACTIC_CORE = Object.freeze({
  rightAscensionHours: 17 + 45 / 60 + 40 / 3600,
  declinationDegrees: -(29 + 0 / 60 + 28 / 3600),
});

function equatorialVector(rightAscensionHours, declinationDegrees, date) {
  const longitude = rightAscensionHours * 15 * Math.PI / 180;
  const latitude = declinationDegrees * Math.PI / 180;
  const cosLatitude = Math.cos(latitude);
  return new A.Vector(
    cosLatitude * Math.cos(longitude),
    cosLatitude * Math.sin(longitude),
    Math.sin(latitude),
    date,
  );
}

function horizontalFromEqjVector(vector, date, location, refraction = "normal") {
  const observer = createObserver(location);
  const horizontalVector = A.RotateVector(A.Rotation_EQJ_HOR(date, observer), vector);
  const sphere = A.HorizonFromVector(horizontalVector, refraction);
  return { altitude: sphere.lat, azimuth: sphere.lon };
}

export function galacticCorePosition(date, location) {
  return horizontalFromEqjVector(equatorialVector(
    GALACTIC_CORE.rightAscensionHours,
    GALACTIC_CORE.declinationDegrees,
    date,
  ), date, location, null);
}

export function galacticCoordinatesToHorizontal(date, location, coordinates) {
  const galacticToEquatorial = A.Rotation_GAL_EQJ();
  const equatorialToHorizontal = A.Rotation_EQJ_HOR(date, createObserver(location));
  return coordinates.map(({ longitude, latitude = 0, ...metadata }) => {
    const longitudeRadians = longitude * Math.PI / 180;
    const latitudeRadians = latitude * Math.PI / 180;
    const cosLatitude = Math.cos(latitudeRadians);
    const galactic = new A.Vector(
      cosLatitude * Math.cos(longitudeRadians),
      cosLatitude * Math.sin(longitudeRadians),
      Math.sin(latitudeRadians),
      date,
    );
    const equatorial = A.RotateVector(galacticToEquatorial, galactic);
    const horizontal = A.HorizonFromVector(A.RotateVector(equatorialToHorizontal, equatorial), null);
    return {
      ...metadata,
      galacticLongitude: normalizeLongitude(longitude),
      galacticLatitude: latitude,
      altitude: horizontal.lat,
      azimuth: horizontal.lon,
    };
  });
}

function normalizeLongitude(value) {
  return ((value % 360) + 360) % 360;
}

export function galacticPlanePositions(date, location, stepDegrees = 12) {
  const coordinates = [];
  for (let longitude = 0; longitude < 360; longitude += stepDegrees) {
    coordinates.push({ longitude });
  }
  return galacticCoordinatesToHorizontal(date, location, coordinates);
}

function moonInterference(moon) {
  if (moon.altitude <= -5) return 0;
  return clamp(moon.illumination, 0, 1) * clamp((moon.altitude + 5) / 60, 0, 1);
}

function scoreLabel(score, hasAstronomicalNight, maxAltitude) {
  if (!hasAstronomicalNight || maxAltitude <= 5 || score < 25) return "Non visible";
  if (score < 60) return "Possible";
  if (score < 80) return "Bon";
  return "Excellent";
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function calendarDateKey(year, monthIndex, day) {
  const calendar = new Date(Date.UTC(year, monthIndex, day));
  return `${String(calendar.getUTCFullYear()).padStart(4, "0")}-${pad(calendar.getUTCMonth() + 1)}-${pad(calendar.getUTCDate())}`;
}

function nightBoundsForDateKey(dateKey, timeZone, utcOffsetSeconds) {
  return {
    start: instantFromZonedKeys(dateKey, "18:00", timeZone, utcOffsetSeconds),
    end: instantFromZonedKeys(addLocalDays(dateKey, 1), "08:00", timeZone, utcOffsetSeconds),
  };
}

function sampleWindow(location, start, end, weather, stepMinutes) {
  const samples = [];
  for (let time = start.getTime(); time <= end.getTime(); time += stepMinutes * MINUTE_MS) {
    samples.push(milkyWayVisibilityAt(location, new Date(time), weather));
  }
  return samples;
}

export function milkyWayVisibilityAt(location, date, weather = null) {
  const core = galacticCorePosition(date, location);
  const sun = calculateBodyPosition("Sun", date, location, false);
  const moon = calculateBodyPosition("Moon", date, location, false);
  const conditions = weatherAt(weather, date);
  const darkness = clamp((-sun.geometricAltitude - 12) / 6, 0, 1);
  const altitudeFactor = clamp((core.altitude - 5) / 35, 0, 1);
  const lunarInterference = moonInterference(moon);
  const astronomicalPotential = Math.round(100 * altitudeFactor * darkness * (1 - .72 * lunarInterference));
  const cloudFactor = conditions ? clamp(1 - (conditions.cloudCover || 0) / 100, 0, 1) : null;
  const precipitationFactor = conditions ? clamp(1 - (conditions.precipitation || 0) / 1.2, 0, 1) : null;
  const observingScore = conditions
    ? Math.round(astronomicalPotential * (.3 + .7 * cloudFactor) * (.55 + .45 * precipitationFactor))
    : astronomicalPotential;
  const hasDarkness = sun.geometricAltitude <= -12;
  let reason = "Potentiel astronomique simulé, sans météo disponible.";
  if (!hasDarkness) reason = "Le Soleil est trop haut pour une observation réelle.";
  else if (core.altitude <= 5) reason = "Le centre galactique est sous l’horizon utile.";
  else if (lunarInterference >= .55) reason = "La lumière de la Lune réduit fortement le contraste.";
  else if (conditions?.cloudCover >= 65) reason = "La couverture nuageuse masque probablement la Voie lactée.";
  else if (conditions) reason = "Estimation croisant hauteur, obscurité, Lune et météo disponible.";
  return {
    date,
    altitude: core.altitude,
    azimuth: core.azimuth,
    sunAltitude: sun.geometricAltitude,
    moonAltitude: moon.altitude,
    moonIllumination: moon.illumination,
    lunarInterference,
    astronomicalPotential,
    observingScore,
    weather: conditions,
    weatherAvailable: Boolean(conditions),
    state: scoreLabel(observingScore, hasDarkness, core.altitude),
    reason,
  };
}

function bestContiguousWindow(samples) {
  if (!samples.length) return null;
  const bestSample = samples.slice().sort((a, b) => b.observingScore - a.observingScore)[0];
  if (!bestSample || bestSample.astronomicalPotential < 20) return null;
  const threshold = Math.max(25, bestSample.observingScore - 14);
  const eligible = (sample) => sample.sunAltitude <= -12 && sample.altitude > 5 && sample.observingScore >= threshold;
  const index = samples.indexOf(bestSample);
  let from = index;
  let to = index;
  while (from > 0 && eligible(samples[from - 1])) from -= 1;
  while (to < samples.length - 1 && eligible(samples[to + 1])) to += 1;
  const selected = samples.slice(from, to + 1);
  const step = samples.length > 1 ? samples[1].date.getTime() - samples[0].date.getTime() : 30 * MINUTE_MS;
  return {
    start: selected[0].date,
    end: new Date(selected.at(-1).date.getTime() + step),
    startSample: selected[0],
    endSample: selected.at(-1),
    peak: bestSample,
    averageMoonInterference: selected.reduce((sum, sample) => sum + sample.lunarInterference, 0) / selected.length,
    weatherAvailable: selected.some((sample) => Boolean(sample.weather)),
  };
}

export function analyzeMilkyWayWindow(location, start, end, weather = null, stepMinutes = 15) {
  const samples = sampleWindow(location, start, end, weather, stepMinutes);
  const darkSamples = samples.filter((sample) => sample.sunAltitude <= -18);
  const bestAstronomical = (darkSamples.length ? darkSamples : samples).slice()
    .sort((a, b) => b.astronomicalPotential - a.astronomicalPotential)[0] || null;
  const bestObserved = samples.slice().sort((a, b) => b.observingScore - a.observingScore)[0] || null;
  const maxAltitude = Math.max(...samples.map((sample) => sample.altitude));
  const hasAstronomicalNight = darkSamples.length > 0;
  const score = bestObserved?.observingScore || 0;
  return {
    start,
    end,
    samples,
    bestWindow: bestContiguousWindow(samples),
    bestAstronomical,
    bestObserved,
    maxAltitude,
    hasAstronomicalNight,
    astronomicalPotential: bestAstronomical?.astronomicalPotential || 0,
    score,
    state: scoreLabel(score, hasAstronomicalNight, maxAltitude),
    weatherAvailable: samples.some((sample) => Boolean(sample.weather)),
  };
}

export function buildTonightMilkyWayPlan(location, referenceDate, {
  weather = null,
  utcOffsetSeconds = 0,
  timeZone,
  dateKey,
} = {}) {
  const local = zonedParts(referenceDate, timeZone, utcOffsetSeconds);
  let observingDateKey = dateKey || zonedKeys(referenceDate, timeZone, utcOffsetSeconds).dateKey;
  if (!dateKey && local.hour < 8) observingDateKey = addLocalDays(observingDateKey, -1);
  const bounds = nightBoundsForDateKey(observingDateKey, timeZone, utcOffsetSeconds);
  return analyzeMilkyWayWindow(location, bounds.start, bounds.end, weather, 15);
}

export async function buildMilkyWayCalendar(location, year, monthIndex, {
  weather = null,
  utcOffsetSeconds = 0,
  timeZone,
  onProgress,
} = {}) {
  const firstWeekday = (new Date(Date.UTC(year, monthIndex, 1)).getUTCDay() + 6) % 7;
  const firstCell = 1 - firstWeekday;
  const cells = [];
  for (let index = 0; index < 42; index += 1) {
    const calendarDate = new Date(Date.UTC(year, monthIndex, firstCell + index));
    const cellYear = calendarDate.getUTCFullYear();
    const cellMonth = calendarDate.getUTCMonth();
    const cellDay = calendarDate.getUTCDate();
    const dateKey = calendarDateKey(cellYear, cellMonth, cellDay);
    const bounds = nightBoundsForDateKey(dateKey, timeZone, utcOffsetSeconds);
    const result = analyzeMilkyWayWindow(location, bounds.start, bounds.end, weather, 30);
    cells.push({
      date: calendarDate,
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      inMonth: cellMonth === monthIndex,
      dateKey,
      ...result,
    });
    onProgress?.((index + 1) / 42);
    if (index % 4 === 3) await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
  }
  return cells;
}

export async function buildAnnualMilkyWayPotential(location, year, { utcOffsetSeconds = 0, timeZone } = {}) {
  const months = [];
  for (let month = 0; month < 12; month += 1) {
    const monthStart = instantFromZonedKeys(calendarDateKey(year, month, 1), "00:00", timeZone, utcOffsetSeconds);
    let target = instantFromZonedKeys(calendarDateKey(year, month, 15), "00:00", timeZone, utcOffsetSeconds);
    try {
      const newMoon = A.SearchMoonPhase(0, monthStart, 36)?.date;
      if (newMoon) target = newMoon;
    } catch {
      // The middle of the month is a deterministic fallback.
    }
    const targetKey = zonedKeys(target, timeZone, utcOffsetSeconds).dateKey;
    const bounds = nightBoundsForDateKey(targetKey, timeZone, utcOffsetSeconds);
    const result = analyzeMilkyWayWindow(location, bounds.start, bounds.end, null, 30);
    months.push({ month, ...result });
    await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
  }
  return months;
}

export function milkyWayStateReason(plan) {
  if (!plan.hasAstronomicalNight) return "Pas de nuit astronomique à cette date.";
  if (plan.maxAltitude <= 5) return "Le centre galactique reste sous l’horizon utile.";
  if (!plan.bestWindow) return "La Lune ou la faible hauteur du centre galactique limite l’observation.";
  if (!plan.weatherAvailable) return "Potentiel astronomique uniquement : aucune météo fiable pour cette échéance.";
  return "Le potentiel astronomique est croisé avec la prévision météo disponible.";
}
