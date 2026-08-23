import { clamp, round } from "../utils/math.js";

export const SCORE_WEIGHTS = Object.freeze({
  clouds: 32,
  visibility: 15,
  precipitation: 12,
  humidity: 7,
  darkness: 26,
  moon: 8,
});

export function darknessFactor(sunAltitude) {
  if (sunAltitude <= -18) return 1;
  if (sunAltitude <= -12) return 0.78 + ((-12 - sunAltitude) / 6) * 0.22;
  if (sunAltitude <= -6) return 0.38 + ((-6 - sunAltitude) / 6) * 0.4;
  if (sunAltitude <= 0) return ((0 - sunAltitude) / 6) * 0.38;
  return 0;
}

export function moonFactor(illumination, moonAltitude) {
  if (moonAltitude <= -5) return 1;
  const height = clamp((moonAltitude + 5) / 55, 0, 1);
  const glowPenalty = clamp(illumination, 0, 1) * height * 0.9;
  return 1 - glowPenalty;
}

export function calculateAstronomicalPotential({ sunAltitude, moonAltitude, moonIllumination }) {
  const naturalDarkness = darknessFactor(sunAltitude);
  const lunarConditions = moonFactor(moonIllumination, moonAltitude);
  const score = clamp(Math.round(100 * naturalDarkness * (.72 + .28 * lunarConditions)), 0, 100);
  const label = score >= 85 ? "Potentiel astronomique excellent"
    : score >= 65 ? "Bon potentiel astronomique"
      : score >= 35 ? "Potentiel astronomique moyen"
        : "Potentiel astronomique faible";
  return { score, label, factors: { naturalDarkness, lunarConditions } };
}

export function describeScore(score) {
  if (!Number.isFinite(score)) return { label: "Météo indisponible", tone: "unknown" };
  if (score >= 85) return { label: "Excellentes conditions", tone: "excellent" };
  if (score >= 68) return { label: "Bonnes conditions", tone: "good" };
  if (score >= 45) return { label: "Conditions moyennes", tone: "medium" };
  return { label: "Mauvaises conditions", tone: "poor" };
}

export function calculateObservationScore({ weather, sunAltitude, moonAltitude, moonIllumination }) {
  if (!weather) return null;
  const cloudFactor = 1 - clamp((Number(weather.cloudCover) || 0) / 100, 0, 1);
  const visibilityFactor = clamp((Number(weather.visibility) || 0) / 20000, 0, 1);
  const rain = Math.max(0, Number(weather.precipitation) || 0);
  const precipitationFactor = rain === 0 ? 1 : clamp(1 - rain / 1.6, 0, 1);
  const humidity = Number(weather.humidity);
  const humidityFactor = Number.isFinite(humidity) ? clamp((100 - humidity) / 55, 0, 1) : 0.55;
  const naturalDarkness = darknessFactor(sunAltitude);
  const lunarConditions = moonFactor(moonIllumination, moonAltitude);

  const breakdown = {
    clouds: cloudFactor * SCORE_WEIGHTS.clouds,
    visibility: visibilityFactor * SCORE_WEIGHTS.visibility,
    precipitation: precipitationFactor * SCORE_WEIGHTS.precipitation,
    humidity: humidityFactor * SCORE_WEIGHTS.humidity,
    darkness: naturalDarkness * SCORE_WEIGHTS.darkness,
    moon: lunarConditions * SCORE_WEIGHTS.moon,
  };
  const score = clamp(Math.round(Object.values(breakdown).reduce((sum, value) => sum + value, 0)), 0, 100);
  return {
    score,
    ...describeScore(score),
    breakdown: Object.fromEntries(Object.entries(breakdown).map(([key, value]) => [key, round(value, 1)])),
    factors: { cloudFactor, visibilityFactor, precipitationFactor, humidityFactor, naturalDarkness, lunarConditions },
  };
}
