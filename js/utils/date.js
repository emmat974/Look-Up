export const HOUR_MS = 60 * 60 * 1000;

export function addHours(date, hours) {
  return new Date(date.getTime() + hours * HOUR_MS);
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

export function startOfHour(date) {
  const result = new Date(date);
  result.setMinutes(0, 0, 0);
  return result;
}

export function isValidDate(value) {
  return value instanceof Date && Number.isFinite(value.getTime());
}

export function toDate(value) {
  if (value instanceof Date) return value;
  if (value?.date instanceof Date) return value.date;
  const parsed = new Date(value);
  return isValidDate(parsed) ? parsed : null;
}

export function dateRange(start, end, stepHours = 1) {
  const output = [];
  const step = stepHours * HOUR_MS;
  for (let time = start.getTime(); time <= end.getTime(); time += step) {
    output.push(new Date(time));
  }
  return output;
}
