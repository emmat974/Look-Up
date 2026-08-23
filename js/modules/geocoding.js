import { getCached, setCached } from "./cache.js";

const ENDPOINT = "https://nominatim.openstreetmap.org";
const MIN_INTERVAL_MS = 1100;
const REVERSE_TTL = 30 * 24 * 60 * 60 * 1000;
const SEARCH_TTL = 7 * 24 * 60 * 60 * 1000;

let queue = Promise.resolve();
let lastRequestAt = 0;
const inFlight = new Map();

function wait(milliseconds) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds));
}

function scheduleRequest(task) {
  const run = async () => {
    const delay = Math.max(0, MIN_INTERVAL_MS - (Date.now() - lastRequestAt));
    if (delay) await wait(delay);
    lastRequestAt = Date.now();
    return task();
  };
  const scheduled = queue.then(run, run);
  queue = scheduled.catch(() => undefined);
  return scheduled;
}

async function nominatim(path, params) {
  return scheduleRequest(async () => {
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => controller.abort(), 12000);
    try {
      const query = new URLSearchParams({
        format: "jsonv2",
        addressdetails: "1",
        "accept-language": "fr",
        ...params,
      });
      const response = await fetch(`${ENDPOINT}${path}?${query}`, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
        referrerPolicy: "strict-origin-when-cross-origin",
      });
      if (response.status === 403 || response.status === 429) throw new Error("Le service de noms de lieux est temporairement indisponible.");
      if (!response.ok) throw new Error(`Nominatim a répondu ${response.status}.`);
      return response.json();
    } catch (error) {
      if (error.name === "AbortError") throw new Error("La recherche de lieu met trop de temps à répondre.");
      throw error;
    } finally {
      globalThis.clearTimeout(timeout);
    }
  });
}

function coalesce(key, task) {
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

function uniqueParts(parts) {
  return parts.filter((part, index) => part && parts.indexOf(part) === index);
}

export function shortLocationLabel(result, fallback = "Position choisie") {
  const address = result?.address || {};
  const locality = address.city || address.town || address.village || address.municipality ||
    address.hamlet || address.suburb || address.county || result?.name;
  const region = address.state || address.region || address.island;
  const country = address.country;
  const parts = uniqueParts([locality, region && region !== locality ? region : null, country]);
  return parts.slice(0, locality ? 2 : 3).join(" · ") || result?.display_name?.split(",").slice(0, 2).join(" · ") || fallback;
}

export function coordinateLabel(location) {
  const latitude = Math.abs(Number(location.latitude)).toFixed(3);
  const longitude = Math.abs(Number(location.longitude)).toFixed(3);
  return `${latitude}° ${location.latitude >= 0 ? "N" : "S"} · ${longitude}° ${location.longitude >= 0 ? "E" : "O"}`;
}

export async function reverseLocation(location) {
  const key = `nominatim-reverse:${Number(location.latitude).toFixed(4)}:${Number(location.longitude).toFixed(4)}`;
  const cached = getCached(key);
  if (cached) return { ...cached, fromCache: true };
  const payload = await coalesce(key, () => nominatim("/reverse", {
    lat: String(location.latitude),
    lon: String(location.longitude),
    zoom: "12",
    layer: "address",
  }));
  const result = {
    label: shortLocationLabel(payload, coordinateLabel(location)),
    displayName: payload?.display_name || "",
  };
  setCached(key, result, REVERSE_TTL);
  return { ...result, fromCache: false };
}

export async function searchLocations(query) {
  const normalized = String(query || "").trim().replace(/\s+/g, " ");
  if (normalized.length < 2) throw new Error("Saisissez au moins deux caractères.");
  const key = `nominatim-search:${normalized.toLocaleLowerCase("fr-FR")}`;
  const cached = getCached(key);
  if (cached) return { results: dedupeResults(cached), fromCache: true };
  const payload = await coalesce(key, () => nominatim("/search", {
    q: normalized,
    limit: "5",
    dedupe: "1",
    layer: "address",
  }));
  const mapped = (Array.isArray(payload) ? payload : []).map((item) => ({
    latitude: Number(item.lat),
    longitude: Number(item.lon),
    label: shortLocationLabel(item),
    displayName: item.display_name || shortLocationLabel(item),
    source: "search",
  })).filter((item) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
  const results = dedupeResults(mapped);
  setCached(key, results, SEARCH_TTL);
  return { results, fromCache: false };
}

function dedupeResults(results) {
  const seen = new Set();
  return results.filter((item) => {
    const identity = `${item.label.toLocaleLowerCase("fr-FR")}:${item.displayName.toLocaleLowerCase("fr-FR")}`;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}
