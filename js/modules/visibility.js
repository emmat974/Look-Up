export function classifyVisibility({ altitude, sunAltitude, magnitude, body }) {
  if (!Number.isFinite(altitude)) return { level: "unknown", label: "Indéterminé", detail: "Position indisponible", observable: false };
  if (altitude < 0) return { level: "hidden", label: "Sous l’horizon", detail: `${Math.abs(Math.round(altitude))}° sous l’horizon`, observable: false };
  if (sunAltitude > -4 && body !== "Moon" && !(Number.isFinite(magnitude) && magnitude < -3)) {
    return { level: "daylight", label: "Ciel trop clair", detail: `Altitude ${Math.round(altitude)}°`, observable: false };
  }
  if (altitude < 10) return { level: "low", label: "Très bas", detail: "Horizon dégagé nécessaire", observable: true };
  if (altitude < 25) return { level: "medium", label: "Observable", detail: "Conditions moyennes", observable: true };
  return { level: "good", label: "Très visible", detail: "Bonne hauteur", observable: true };
}

export function prioritizeObjects(objects) {
  return [...objects]
    .filter((object) => object.body !== "Sun" && (object.visibility.observable || object.body === "Moon"))
    .sort((a, b) => {
      const tier = { good: 4, medium: 3, low: 2, daylight: 1, hidden: 0, unknown: 0 };
      return (tier[b.visibility.level] - tier[a.visibility.level]) || (b.altitude - a.altitude);
    })
    .slice(0, 5);
}
