import { classifyVisibility } from "./visibility.js";

const A = globalThis.Astronomy;

export const BODY_DEFINITIONS = Object.freeze([
  { body: "Sun", name: "Soleil", type: "Étoile", symbol: "S", color: "#f4d59b", nakedEye: true },
  { body: "Moon", name: "Lune", type: "Satellite", symbol: "L", color: "#e8edf8", nakedEye: true },
  { body: "Mercury", name: "Mercure", type: "Planète", symbol: "Me", color: "#bbb5aa", nakedEye: true },
  { body: "Venus", name: "Vénus", type: "Planète", symbol: "V", color: "#f1d7a1", nakedEye: true },
  { body: "Mars", name: "Mars", type: "Planète", symbol: "M", color: "#d88367", nakedEye: true },
  { body: "Jupiter", name: "Jupiter", type: "Planète", symbol: "J", color: "#dfc5a2", nakedEye: true },
  { body: "Saturn", name: "Saturne", type: "Planète", symbol: "Sa", color: "#d7c58f", nakedEye: true },
  { body: "Uranus", name: "Uranus", type: "Planète", symbol: "U", color: "#9dd9d6", nakedEye: false },
  { body: "Neptune", name: "Neptune", type: "Planète", symbol: "N", color: "#839ce1", nakedEye: false },
]);

const eventCache = new Map();

export function astronomyAvailable() {
  return Boolean(A?.Observer && A?.Equator && A?.Horizon);
}

export function createObserver(location) {
  if (!astronomyAvailable()) throw new Error("Astronomy Engine n’a pas pu être chargé.");
  return new A.Observer(location.latitude, location.longitude, Number(location.elevation) || 0);
}

function unwrapAstroTime(value) {
  return value?.date instanceof Date ? value.date : null;
}

function eventKey(body, date, location) {
  const hour = date.toISOString().slice(0, 13);
  return `${body}:${location.latitude.toFixed(2)}:${location.longitude.toFixed(2)}:${hour}`;
}

export function getRiseSet(body, date, location, searchDays = 2) {
  const key = eventKey(body, date, location);
  if (eventCache.has(key)) return eventCache.get(key);
  const observer = createObserver(location);
  let result = { rise: null, set: null };
  try {
    result = {
      rise: unwrapAstroTime(A.SearchRiseSet(A.Body[body] || body, observer, +1, date, searchDays)),
      set: unwrapAstroTime(A.SearchRiseSet(A.Body[body] || body, observer, -1, date, searchDays)),
    };
  } catch {
    // Polar regions can legitimately have no event in the search window.
  }
  eventCache.set(key, result);
  return result;
}

export function calculateBodyPosition(body, date, location, includeEvents = false) {
  const observer = createObserver(location);
  const bodyValue = A.Body[body] || body;
  const equatorial = A.Equator(bodyValue, date, observer, true, true);
  const horizontal = A.Horizon(date, observer, equatorial.ra, equatorial.dec, "normal");
  const geometric = A.Horizon(date, observer, equatorial.ra, equatorial.dec, null);
  let illumination = null;
  try { illumination = A.Illumination(bodyValue, date); } catch { /* Unsupported bodies keep no magnitude. */ }
  const events = includeEvents ? getRiseSet(body, date, location) : { rise: null, set: null };
  return {
    body,
    date,
    ra: equatorial.ra,
    dec: equatorial.dec,
    distanceAu: equatorial.dist,
    altitude: horizontal.altitude,
    geometricAltitude: geometric.altitude,
    azimuth: horizontal.azimuth,
    magnitude: illumination?.mag ?? null,
    illumination: illumination?.phase_fraction ?? null,
    phaseAngle: body === "Moon" ? A.MoonPhase(date) : illumination?.phase_angle ?? null,
    ringTilt: illumination?.ring_tilt ?? null,
    ...events,
  };
}

export function getSkySnapshot(location, date, { includeEvents = true } = {}) {
  if (!astronomyAvailable()) throw new Error("Le moteur astronomique local est indisponible.");
  const positions = BODY_DEFINITIONS.map((definition) => ({
    ...definition,
    ...calculateBodyPosition(definition.body, date, location, includeEvents),
  }));
  const sun = positions.find((item) => item.body === "Sun");
  const moon = positions.find((item) => item.body === "Moon");
  for (const object of positions) {
    object.visibility = classifyVisibility({
      altitude: object.altitude,
      sunAltitude: sun.geometricAltitude,
      magnitude: object.magnitude,
      body: object.body,
    });
  }
  return {
    date,
    positions,
    sun,
    moon,
    sunAltitude: sun.geometricAltitude,
    moonAltitude: moon.altitude,
    moonIllumination: moon.illumination,
  };
}

export function searchNightEvents(location, fromDate) {
  const observer = createObserver(location);
  const sun = A.Body.Sun;
  const moon = A.Body.Moon;
  const sunsetTime = A.SearchRiseSet(sun, observer, -1, fromDate, 2);
  const sunset = unwrapAstroTime(sunsetTime);
  if (!sunset) return null;
  const afterSunset = new Date(sunset.getTime() + 60 * 1000);
  const sunrise = unwrapAstroTime(A.SearchRiseSet(sun, observer, +1, afterSunset, 2));
  let twilightEnd = null;
  try { twilightEnd = unwrapAstroTime(A.SearchAltitude(sun, observer, -1, fromDate, 2, -18)); } catch { /* Twilight may not occur. */ }
  return {
    sunset,
    sunrise,
    twilightEnd,
    moonrise: unwrapAstroTime(A.SearchRiseSet(moon, observer, +1, afterSunset, 2)),
    moonset: unwrapAstroTime(A.SearchRiseSet(moon, observer, -1, afterSunset, 2)),
  };
}
