import { getCached, positionCacheKey, setCached } from "./cache.js";
import { instantFromZonedKeys } from "../utils/zoned-time.js";

const ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const VARIABLES = [
  "cloud_cover",
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  "visibility",
  "precipitation",
  "relative_humidity_2m",
  "temperature_2m",
];
const CACHE_TTL = 20 * 60 * 1000;

function localIsoToInstant(localIso, timeZone, utcOffsetSeconds) {
  const [dateKey, rawTime = "00:00"] = String(localIso).split("T");
  return instantFromZonedKeys(dateKey, rawTime.slice(0, 5), timeZone, utcOffsetSeconds);
}

export function normalizeWeather(payload) {
  if (!payload?.hourly?.time?.length) throw new Error("Prévisions météo incomplètes.");
  const offset = Number(payload.utc_offset_seconds) || 0;
  return {
    latitude: payload.latitude,
    longitude: payload.longitude,
    elevation: payload.elevation,
    timezone: payload.timezone,
    timezoneAbbreviation: payload.timezone_abbreviation,
    utcOffsetSeconds: offset,
    units: payload.hourly_units || {},
    hours: payload.hourly.time.map((localTime, index) => ({
      date: localIsoToInstant(localTime, payload.timezone, offset).toISOString(),
      localTime,
      cloudCover: payload.hourly.cloud_cover?.[index],
      cloudLow: payload.hourly.cloud_cover_low?.[index],
      cloudMid: payload.hourly.cloud_cover_mid?.[index],
      cloudHigh: payload.hourly.cloud_cover_high?.[index],
      visibility: payload.hourly.visibility?.[index],
      precipitation: payload.hourly.precipitation?.[index],
      humidity: payload.hourly.relative_humidity_2m?.[index],
      temperature: payload.hourly.temperature_2m?.[index],
    })),
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchAstronomyWeather(location, { force = false } = {}) {
  const key = positionCacheKey("weather", location);
  if (!force) {
    const cached = getCached(key);
    if (cached) return { ...cached, fromCache: true };
  }

  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    hourly: VARIABLES.join(","),
    timezone: "auto",
    forecast_days: "7",
  });
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 14000);
  try {
    const response = await fetch(`${ENDPOINT}?${params}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Open-Meteo a répondu ${response.status}.`);
    const weather = normalizeWeather(await response.json());
    setCached(key, weather, CACHE_TTL);
    return { ...weather, fromCache: false };
  } catch (error) {
    if (error.name === "AbortError") throw new Error("La météo met trop de temps à répondre.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function weatherAt(weather, date) {
  if (!weather?.hours?.length) return null;
  const target = date.getTime();
  let best = null;
  let distance = Infinity;
  for (const hour of weather.hours) {
    const currentDistance = Math.abs(new Date(hour.date).getTime() - target);
    if (currentDistance < distance) {
      distance = currentDistance;
      best = hour;
    }
  }
  return distance <= 90 * 60 * 1000 ? best : null;
}

export function weatherCoverage(weather) {
  if (!weather?.hours?.length) return null;
  const timestamps = weather.hours.map((hour) => new Date(hour.date).getTime()).filter(Number.isFinite);
  if (!timestamps.length) return null;
  return { start: new Date(Math.min(...timestamps)), end: new Date(Math.max(...timestamps)) };
}

export function weatherAvailabilityAt(weather, date) {
  if (!weather) return "unavailable";
  return weatherAt(weather, date) ? "available" : "out-of-range";
}
