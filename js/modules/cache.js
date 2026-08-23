const memoryCache = new Map();
const PREFIX = "lookup:v1:";

function safeParse(value) {
  try { return JSON.parse(value); } catch { return null; }
}

export function getCached(key) {
  const now = Date.now();
  let record = memoryCache.get(key);
  if (!record) {
    try { record = safeParse(localStorage.getItem(`${PREFIX}${key}`)); } catch { record = null; }
  }
  if (!record || !Number.isFinite(record.expiresAt) || record.expiresAt <= now) {
    memoryCache.delete(key);
    try { localStorage.removeItem(`${PREFIX}${key}`); } catch { /* Storage may be unavailable. */ }
    return null;
  }
  memoryCache.set(key, record);
  return record.value;
}

export function setCached(key, value, ttlMs) {
  const record = { value, expiresAt: Date.now() + ttlMs };
  memoryCache.set(key, record);
  try { localStorage.setItem(`${PREFIX}${key}`, JSON.stringify(record)); } catch { /* Memory cache still works. */ }
  return value;
}

export function removeCached(key) {
  memoryCache.delete(key);
  try { localStorage.removeItem(`${PREFIX}${key}`); } catch { /* No-op. */ }
}

export function positionCacheKey(prefix, location, suffix = "") {
  const latitude = Number(location.latitude).toFixed(2);
  const longitude = Number(location.longitude).toFixed(2);
  return `${prefix}:${latitude}:${longitude}${suffix ? `:${suffix}` : ""}`;
}
