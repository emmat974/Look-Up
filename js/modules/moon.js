import { clamp } from "../utils/math.js";
import { formatDegrees, formatTime } from "../utils/format.js";
import { setText } from "../utils/dom.js";

export function moonPhaseName(angle) {
  const phase = ((angle % 360) + 360) % 360;
  if (phase < 11.25 || phase >= 348.75) return "Nouvelle Lune";
  if (phase < 78.75) return "Premier croissant";
  if (phase < 101.25) return "Premier quartier";
  if (phase < 168.75) return "Gibbeuse croissante";
  if (phase < 191.25) return "Pleine Lune";
  if (phase < 258.75) return "Gibbeuse décroissante";
  if (phase < 281.25) return "Dernier quartier";
  return "Dernier croissant";
}

export function moonImpact(illumination, altitude) {
  if (altitude <= -5) return "sous l’horizon";
  const intensity = clamp(illumination, 0, 1) * clamp((altitude + 5) / 55, 0, 1);
  if (intensity < .18) return "impact faible";
  if (intensity < .48) return "impact modéré";
  return "impact important";
}

export function moonShadowTranslation(phaseAngle) {
  const phase = ((phaseAngle % 360) + 360) % 360;
  return phase <= 180 ? (phase / 180) * 112 : -((360 - phase) / 180) * 112;
}

export function updateMoonUI(moon, timeZone) {
  if (!moon) return;
  const phaseName = moonPhaseName(moon.phaseAngle);
  const illumination = Math.round(moon.illumination * 100);
  const shadow = `${moonShadowTranslation(moon.phaseAngle).toFixed(1)}%`;
  document.documentElement.style.setProperty("--moon-shadow", shadow);
  setText("#moon-phase-name", phaseName);
  setText("#hero-moon-phase", phaseName);
  setText("#moon-illumination", `${illumination} %`);
  setText("#hero-moon-illumination", `Illumination ${illumination} %`);
  setText("#moon-altitude", formatDegrees(moon.altitude));
  setText("#moon-rise", formatTime(moon.rise, timeZone));
  setText("#moon-set", formatTime(moon.set, timeZone));
  setText("#moon-impact", moonImpact(moon.illumination, moon.altitude));
  const visual = document.querySelector("#moon-visual");
  if (visual) visual.setAttribute("aria-label", `${phaseName}, ${illumination} % illuminée`);
}
