const FORMATTERS = new Map();
const MINUTE_MS = 60 * 1000;

function formatterFor(timeZone) {
  if (!FORMATTERS.has(timeZone)) {
    FORMATTERS.set(timeZone, new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }));
  }
  return FORMATTERS.get(timeZone);
}

function parseDateKey(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

function parseTimeKey(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

export function isValidDateKey(value, { minYear = 1900, maxYear = 2100 } = {}) {
  const parts = parseDateKey(value);
  return Boolean(parts && parts.year >= minYear && parts.year <= maxYear);
}

export function isValidTimeKey(value) {
  return Boolean(parseTimeKey(value));
}

function fixedOffsetParts(date, utcOffsetSeconds = 0) {
  const shifted = new Date(date.getTime() + Number(utcOffsetSeconds || 0) * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

export function zonedParts(value, timeZone, utcOffsetSeconds = 0) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Instant invalide.");
  if (!timeZone) return fixedOffsetParts(date, utcOffsetSeconds);
  try {
    return Object.fromEntries(formatterFor(timeZone).formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]));
  } catch {
    return fixedOffsetParts(date, utcOffsetSeconds);
  }
}

function pad(value) {
  return String(value).padStart(2, "0");
}

export function zonedKeys(value, timeZone, utcOffsetSeconds = 0) {
  const parts = zonedParts(value, timeZone, utcOffsetSeconds);
  return {
    dateKey: `${String(parts.year).padStart(4, "0")}-${pad(parts.month)}-${pad(parts.day)}`,
    timeKey: `${pad(parts.hour)}:${pad(parts.minute)}`,
  };
}

function zoneOffsetAt(date, timeZone) {
  const parts = zonedParts(date, timeZone, 0);
  const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return represented - Math.floor(date.getTime() / 1000) * 1000;
}

function sameWallMinute(date, desired, timeZone) {
  const parts = zonedParts(date, timeZone, 0);
  return parts.year === desired.year && parts.month === desired.month && parts.day === desired.day &&
    parts.hour === desired.hour && parts.minute === desired.minute;
}

function possibleOffsets(wallTime, timeZone) {
  const offsets = new Set();
  for (const hours of [-36, -12, 0, 12, 36]) {
    offsets.add(zoneOffsetAt(new Date(wallTime + hours * 60 * MINUTE_MS), timeZone));
  }
  return [...offsets];
}

export function instantFromZonedKeys(dateKey, timeKey, timeZone, utcOffsetSeconds = 0) {
  const date = parseDateKey(dateKey);
  const time = parseTimeKey(timeKey);
  if (!date || !time) throw new Error("Date ou heure d’observation invalide.");
  const desired = { ...date, ...time };
  const wallTime = Date.UTC(date.year, date.month - 1, date.day, time.hour, time.minute);

  if (!timeZone) return new Date(wallTime - Number(utcOffsetSeconds || 0) * 1000);
  try {
    const offsets = possibleOffsets(wallTime, timeZone);
    const matches = offsets
      .map((offset) => new Date(wallTime - offset))
      .filter((candidate) => sameWallMinute(candidate, desired, timeZone))
      .sort((a, b) => a - b);
    if (matches.length) return matches[0];

    // During a spring DST gap, move to the first real local minute after the requested wall time.
    for (let delta = 1; delta <= 240; delta += 1) {
      const normalizedWall = wallTime + delta * MINUTE_MS;
      const normalizedDate = new Date(normalizedWall);
      const normalized = {
        year: normalizedDate.getUTCFullYear(),
        month: normalizedDate.getUTCMonth() + 1,
        day: normalizedDate.getUTCDate(),
        hour: normalizedDate.getUTCHours(),
        minute: normalizedDate.getUTCMinutes(),
      };
      const candidates = possibleOffsets(normalizedWall, timeZone)
        .map((offset) => new Date(normalizedWall - offset))
        .filter((candidate) => sameWallMinute(candidate, normalized, timeZone))
        .sort((a, b) => a - b);
      if (candidates.length) return candidates[0];
    }
  } catch {
    // A fixed offset is the deterministic fallback while a precise IANA zone is unavailable.
  }
  return new Date(wallTime - Number(utcOffsetSeconds || 0) * 1000);
}

export function addLocalDays(dateKey, amount) {
  const parts = parseDateKey(dateKey);
  if (!parts || !Number.isFinite(Number(amount))) throw new Error("Date d’observation invalide.");
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + Math.trunc(Number(amount))));
  return `${String(next.getUTCFullYear()).padStart(4, "0")}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

export function addLocalMinutes(dateKey, timeKey, amount) {
  const date = parseDateKey(dateKey);
  const time = parseTimeKey(timeKey);
  if (!date || !time || !Number.isFinite(Number(amount))) throw new Error("Date ou heure d’observation invalide.");
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day, time.hour, time.minute + Math.trunc(Number(amount))));
  return {
    dateKey: `${String(next.getUTCFullYear()).padStart(4, "0")}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`,
    timeKey: `${pad(next.getUTCHours())}:${pad(next.getUTCMinutes())}`,
  };
}

export function calendarPartsFromDateKey(dateKey) {
  const parts = parseDateKey(dateKey);
  if (!parts) throw new Error("Date d’observation invalide.");
  return { year: parts.year, month: parts.month - 1, day: parts.day };
}
