export const LIGHT_POLLUTION_LAYER = Object.freeze({
  enabled: false,
  status: "not-integrated",
  source: null,
  message: "Aucune couche mondiale fiable n’est intégrée à cette version.",
  plannedSource: "NASA VIIRS / Black Marble prétraité",
});

export function getLightPollutionStatus() {
  return LIGHT_POLLUTION_LAYER;
}
