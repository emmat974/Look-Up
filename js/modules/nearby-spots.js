import { clamp, haversineDistance } from "../utils/math.js";

const TYPE_DETAILS = {
  observatory: { label: "Observatoire", boost: 17, color: "#b6a6ff" },
  planetarium: { label: "Planétarium", boost: 8, color: "#b6a6ff" },
  peak: { label: "Sommet", boost: 13, color: "#dfc695" },
  viewpoint: { label: "Point de vue", boost: 10, color: "#83e4dd" },
  natural: { label: "Espace naturel", boost: 6, color: "#8bd4b3" },
};

function categoryOf(tags) {
  if (tags.man_made === "observatory" || tags["observatory:type"] === "astronomical") return "observatory";
  if (tags.amenity === "planetarium") return "planetarium";
  if (tags.natural === "peak") return "peak";
  if (tags.tourism === "viewpoint") return "viewpoint";
  return "natural";
}

export function rankNearbySpots(places, location, areaObservationScore) {
  return places.map((place) => {
    const category = categoryOf(place.tags);
    const detail = TYPE_DETAILS[category];
    const distanceKm = haversineDistance(location, place);
    const elevationBonus = Number.isFinite(place.elevation) ? clamp(place.elevation / 150, 0, 12) : 0;
    const distancePenalty = clamp(distanceKm / 8, 0, 8);
    const weatherBase = Number.isFinite(areaObservationScore) ? areaObservationScore * .72 : 50;
    const potentialScore = Math.round(clamp(weatherBase + detail.boost + elevationBonus - distancePenalty, 0, 100));
    return {
      ...place,
      category,
      typeLabel: detail.label,
      color: detail.color,
      distanceKm,
      potentialScore,
      name: place.name || `${detail.label} sans nom`,
    };
  }).sort((a, b) => b.potentialScore - a.potentialScore || a.distanceKm - b.distanceKm).slice(0, 24);
}
