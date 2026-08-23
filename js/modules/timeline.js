import { calculateBodyPosition, searchNightEvents } from "./astronomy.js";
import { calculateAstronomicalPotential, calculateObservationScore } from "./observation-score.js";
import { weatherAt } from "./weather.js";
import { addHours, dateRange, startOfHour } from "../utils/date.js";

export function buildNightPlan(location, fromDate, weather) {
  const searchedEvents = searchNightEvents(location, fromDate);
  let start = searchedEvents?.sunset ? startOfHour(searchedEvents.sunset) : startOfHour(addHours(fromDate, 6));
  let end = searchedEvents?.sunrise || addHours(start, 14);
  if (end <= start || end.getTime() - start.getTime() > 18 * 60 * 60 * 1000) end = addHours(start, 13);
  const insideWindow = (date) => date && date >= start && date <= end ? date : null;
  const events = searchedEvents ? {
    ...searchedEvents,
    twilightEnd: insideWindow(searchedEvents.twilightEnd),
    moonrise: insideWindow(searchedEvents.moonrise),
    moonset: insideWindow(searchedEvents.moonset),
  } : null;
  const dates = dateRange(start, end, 1).slice(0, 16);
  const points = dates.map((date) => {
    const sun = calculateBodyPosition("Sun", date, location, false);
    const moon = calculateBodyPosition("Moon", date, location, false);
    const conditions = weatherAt(weather, date);
    const score = calculateObservationScore({
      weather: conditions,
      sunAltitude: sun.geometricAltitude,
      moonAltitude: moon.altitude,
      moonIllumination: moon.illumination,
    });
    const astronomical = calculateAstronomicalPotential({
      sunAltitude: sun.geometricAltitude,
      moonAltitude: moon.altitude,
      moonIllumination: moon.illumination,
    });
    return {
      date,
      score: score?.score ?? null,
      scoreDetail: score,
      astronomicalPotential: astronomical.score,
      sunAltitude: sun.geometricAltitude,
      moonAltitude: moon.altitude,
      weather: conditions,
    };
  });
  const eligible = points.filter((point) => point.sunAltitude < -6);
  const best = eligible.sort((a, b) => (b.score ?? b.astronomicalPotential) - (a.score ?? a.astronomicalPotential))[0] || null;
  let bestWindow = null;
  if (best) {
    const originalIndex = points.findIndex((point) => point.date.getTime() === best.date.getTime());
    const bestValue = best.score ?? best.astronomicalPotential;
    const threshold = Math.max(best.score === null ? 25 : 45, bestValue - 8);
    const valueOf = (point) => point.score ?? point.astronomicalPotential;
    let from = originalIndex;
    let to = originalIndex;
    while (from > 0 && originalIndex - from < 1 && valueOf(points[from - 1]) >= threshold && points[from - 1].sunAltitude < -6) from -= 1;
    while (to < points.length - 1 && to - from < 2 && valueOf(points[to + 1]) >= threshold && points[to + 1].sunAltitude < -6) to += 1;
    bestWindow = {
      start: points[from].date,
      end: addHours(points[to].date, 1),
      score: bestValue,
      basis: Number.isFinite(best.score) ? "weather" : "astronomy",
    };
  }
  return { events, points, bestWindow };
}
