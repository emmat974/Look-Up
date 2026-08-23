import { getCached, positionCacheKey, setCached } from "./cache.js";

const ENDPOINT = "https://overpass-api.de/api/interpreter";
const CACHE_TTL = 24 * 60 * 60 * 1000;

function queryFor(location, radiusKm) {
  const radius = Math.round(radiusKm * 1000);
  const center = `${location.latitude},${location.longitude}`;
  return `[out:json][timeout:25];(
    nwr(around:${radius},${center})[tourism=viewpoint];
    nwr(around:${radius},${center})[natural=peak];
    nwr(around:${radius},${center})[man_made=observatory];
    nwr(around:${radius},${center})[observatory:type=astronomical];
    nwr(around:${radius},${center})[amenity=planetarium];
  );out center tags 150;`;
}

function normalizeElement(element) {
  const latitude = element.lat ?? element.center?.lat;
  const longitude = element.lon ?? element.center?.lon;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const tags = element.tags || {};
  return {
    id: `${element.type}-${element.id}`,
    osmType: element.type,
    osmId: element.id,
    latitude,
    longitude,
    name: tags.name || tags["name:fr"] || null,
    elevation: Number.parseFloat(tags.ele),
    tags,
  };
}

export async function searchNearbyPlaces(location, radiusKm, { force = false } = {}) {
  const radius = [5, 10, 25, 50].includes(Number(radiusKm)) ? Number(radiusKm) : 25;
  const key = positionCacheKey("overpass", location, String(radius));
  if (!force) {
    const cached = getCached(key);
    if (cached) return { places: cached, fromCache: true };
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: `data=${encodeURIComponent(queryFor(location, radius))}`,
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Overpass a répondu ${response.status}.`);
    const payload = await response.json();
    const seen = new Set();
    const places = (payload.elements || []).map(normalizeElement).filter((place) => {
      if (!place) return false;
      const fingerprint = `${place.name || ""}:${place.latitude.toFixed(4)}:${place.longitude.toFixed(4)}`;
      if (seen.has(fingerprint)) return false;
      seen.add(fingerprint);
      return true;
    });
    setCached(key, places, CACHE_TTL);
    return { places, fromCache: false };
  } catch (error) {
    if (error.name === "AbortError") throw new Error("La recherche de lieux a expiré. Réessayez dans un instant.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
