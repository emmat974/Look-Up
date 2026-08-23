import { normalizeAngle } from "./math.js";
import { toDate } from "./date.js";

const COMPASS_POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];

export function formatDegrees(value, digits = 0) {
  return Number.isFinite(value) ? `${value.toFixed(digits)}°` : "—";
}

export function compassDirection(azimuth) {
  if (!Number.isFinite(azimuth)) return "—";
  const index = Math.round(normalizeAngle(azimuth) / 22.5) % 16;
  return COMPASS_POINTS[index];
}

export function formatAzimuth(value) {
  return Number.isFinite(value) ? `${Math.round(normalizeAngle(value))}° ${compassDirection(value)}` : "—";
}

export function formatTime(value, timeZone) {
  const date = toDate(value);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
}

export function formatDate(value, timeZone, options = {}) {
  const date = toDate(value);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(timeZone ? { timeZone } : {}),
      ...options,
    }).format(date);
  } catch {
    return date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  }
}

export function formatDistance(kilometers) {
  if (!Number.isFinite(kilometers)) return "Distance inconnue";
  return kilometers < 1 ? `${Math.round(kilometers * 1000)} m` : `${kilometers.toFixed(kilometers < 10 ? 1 : 0)} km`;
}

export function formatMagnitude(value) {
  return Number.isFinite(value) ? value.toFixed(1).replace("-0.0", "0.0") : "—";
}

export function capitalize(value = "") {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}
