import { $, $$, escapeHTML, setBusy, setText } from "./utils/dom.js";
import { capitalize, formatAzimuth, formatDate, formatDegrees, formatDistance, formatMagnitude, formatTime } from "./utils/format.js";
import { clamp } from "./utils/math.js";
import {
  addLocalDays,
  addLocalMinutes,
  calendarPartsFromDateKey,
  instantFromZonedKeys,
  isValidDateKey,
  isValidTimeKey,
  zonedKeys,
} from "./utils/zoned-time.js";
import { locateUser, validateCoordinates } from "./modules/geolocation.js";
import { coordinateLabel, reverseLocation, searchLocations } from "./modules/geocoding.js";
import { fetchAstronomyWeather, weatherAt, weatherAvailabilityAt } from "./modules/weather.js";
import { getSkySnapshot } from "./modules/astronomy.js";
import { loadStars, horizontalStars } from "./modules/stars.js";
import { loadConstellations } from "./modules/constellations.js";
import { SkyRenderer } from "./modules/sky-renderer.js";
import { calculateAstronomicalPotential, calculateObservationScore } from "./modules/observation-score.js";
import { prioritizeObjects } from "./modules/visibility.js";
import { updateMoonUI } from "./modules/moon.js";
import { buildMoonForecast } from "./modules/moon-forecast.js";
import { buildNightPlan } from "./modules/timeline.js";
import { deriveLunarPlanning, findNextObservationWindow, localDayDistance } from "./modules/planning-summary.js";
import { searchNearbyPlaces } from "./modules/overpass.js";
import { rankNearbySpots } from "./modules/nearby-spots.js";
import { createSkyMap } from "./modules/map.js";
import {
  buildAnnualMilkyWayPotential,
  buildMilkyWayCalendar,
  buildTonightMilkyWayPlan,
  milkyWayVisibilityAt,
  milkyWayStateReason,
} from "./modules/milky-way.js";
import { createMilkyWayARController } from "./modules/milky-way-ar.js";

const DEFAULT_LOCATION = Object.freeze({
  latitude: -20.8789,
  longitude: 55.4481,
  elevation: 40,
  label: "Saint-Denis · La Réunion",
  source: "demo",
});

function locationFromURL(params = new URLSearchParams(location.search)) {
  if (!params.has("lat") || !params.has("lon")) return null;
  const latitude = params.get("lat")?.trim();
  const longitude = params.get("lon")?.trim();
  const decimal = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (params.getAll("lat").length !== 1 || params.getAll("lon").length !== 1 || !decimal.test(latitude || "") || !decimal.test(longitude || "")) return null;
  try {
    const validated = validateCoordinates(latitude, longitude);
    return { ...validated, label: coordinateLabel(validated), source: "url" };
  } catch {
    return null;
  }
}

const initialParams = new URLSearchParams(location.search);
const initialHasLocationQuery = initialParams.has("lat") || initialParams.has("lon");
const initialLocation = locationFromURL();
const invalidInitialLocationQuery = initialHasLocationQuery && !initialLocation;
const initialTimezone = initialLocation ? "UTC" : "Indian/Reunion";
const initialUtcOffsetSeconds = initialLocation ? 0 : 4 * 60 * 60;
const initialNow = new Date();
const initialNowKeys = zonedKeys(initialNow, initialTimezone, initialUtcOffsetSeconds);
const initialDateValue = initialParams.get("date") || "";
const initialTimeValue = initialParams.get("time") || "";
const initialDateValid = initialParams.getAll("date").length === 1 && isValidDateKey(initialDateValue);
const initialTimeValid = initialParams.getAll("time").length === 1 && isValidTimeKey(initialTimeValue);
const invalidInitialDateQuery = initialParams.has("date") && !initialDateValid;
const invalidInitialTimeQuery = initialParams.has("time") && !initialTimeValid;
const initialDateKey = initialDateValid ? initialDateValue : initialNowKeys.dateKey;
const initialTimeKey = initialTimeValid ? initialTimeValue : initialNowKeys.timeKey;
const initialMode = initialDateValid || initialTimeValid ? "fixed" : "live";
const state = {
  selectedLocation: initialLocation || { ...DEFAULT_LOCATION },
  locationRevision: 0,
  momentRevision: 0,
  selectedMoment: {
    dateKey: initialDateKey,
    timeKey: initialTimeKey,
    instant: initialMode === "live"
      ? initialNow
      : instantFromZonedKeys(initialDateKey, initialTimeKey, initialTimezone, initialUtcOffsetSeconds),
    mode: initialMode,
  },
  pendingMomentFill: initialLocation && initialMode === "fixed"
    ? { date: !initialDateValid, time: !initialTimeValid }
    : null,
  timezone: initialTimezone,
  timezoneLabel: initialLocation ? "Fuseau en attente" : "Heure de l’aperçu",
  utcOffsetSeconds: initialUtcOffsetSeconds,
  weather: null,
  weatherState: "loading",
  weatherMessage: "Connexion à Open-Meteo…",
  score: null,
  astronomicalPotential: null,
  stars: [],
  constellations: [],
  snapshot: null,
  bodyEvents: new Map(),
  nightPlan: null,
  moonForecast: null,
  moonDayIndex: 0,
  milkyPlan: null,
  milkyReality: null,
  milkyMonth: null,
  milkyCalendar: [],
  renderer: null,
  mapController: null,
  arController: null,
  weatherRequest: 0,
  spotsRequest: 0,
  reverseRequest: 0,
  searchRequest: 0,
  locationRequest: 0,
  milkyGeneration: 0,
  annualGeneration: 0,
  nearbyPlaces: [],
  rankedSpots: [],
  nextObservation: null,
  spotsFromCache: false,
};

let toastTimer;
let locationDialogTrigger = null;
let momentDialogTrigger = null;

function isActiveLocation() {
  return state.selectedLocation.source !== "demo";
}

function showToast(message, type = "info") {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle("is-error", type === "error");
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 5200);
}

function timeZoneLabel() {
  try {
    const part = new Intl.DateTimeFormat("fr-FR", {
      timeZone: state.timezone,
      timeZoneName: "short",
    }).formatToParts(state.selectedMoment.instant).find((item) => item.type === "timeZoneName");
    return part?.value || state.timezoneLabel || "Heure locale";
  } catch {
    return state.timezoneLabel || "Heure locale";
  }
}

function updateClock() {
  const { instant, dateKey, timeKey, mode } = state.selectedMoment;
  const isLive = mode === "live";
  const displayDate = capitalize(formatDate(instant, state.timezone));
  const contextDate = capitalize(formatDate(instant, state.timezone, { year: "numeric" }));
  const headerDate = capitalize(formatDate(instant, state.timezone, { weekday: undefined, month: "short", year: "numeric" }).replace(".", ""));
  const fullMoment = `${contextDate} · ${formatTime(instant, state.timezone)}`;
  setText("#display-date", displayDate);
  setText("#display-time", formatTime(instant, state.timezone));
  setText("#display-timezone", timeZoneLabel());
  setText("#time-offset-label", isLive ? `Maintenant · ${timeKey}` : timeKey);
  setText("#header-moment-text", headerDate);
  setText("#header-mobile-time", `· ${timeKey}`);
  setText("#hero-observation-moment", isLive ? `moment présent · ${timeKey}` : fullMoment.toLocaleLowerCase("fr-FR"));
  setText("#observation-context-moment", `${fullMoment} · ${timeZoneLabel()}`);
  setText("#time-travel-summary", fullMoment);
  setText("#summary-when", isLive ? `Maintenant · ${timeKey}` : fullMoment);
  setText("#summary-timezone", timeZoneLabel());
  setText("#sky-title-mode", isLive ? "maintenant" : "à ce moment");
  setText("#hero-time-word", isLive ? "Maintenant." : "Au moment choisi.");
  $("#hero-time-travel")?.toggleAttribute("hidden", isLive);
  $("#time-travel-panel")?.toggleAttribute("hidden", isLive);
  $("#header-time-travel-badge")?.toggleAttribute("hidden", isLive);
  $("#header-now-button")?.toggleAttribute("hidden", isLive);
  $("#header-moment-button")?.classList.toggle("is-time-travel", !isLive);
  const dateInput = $("#observation-date");
  const timeInput = $("#observation-clock-time");
  const headerTimeInput = $("#header-time-input");
  if (dateInput && dateInput.value !== dateKey) dateInput.value = dateKey;
  if (timeInput && timeInput.value !== timeKey) timeInput.value = timeKey;
  if (headerTimeInput && headerTimeInput.value !== timeKey) headerTimeInput.value = timeKey;
  const range = $("#time-range");
  if (!range) return;
  const [hours, minutes] = timeKey.split(":").map(Number);
  const minuteOfDay = hours * 60 + minutes;
  range.value = String(minuteOfDay);
  const progress = (minuteOfDay / 1439) * 100;
  range.style.setProperty("--range-progress", `${progress}%`);
  state.arController?.sync(state.selectedMoment);
}

function updateLocationUI() {
  const { label } = state.selectedLocation;
  setText("#location-pill-text", isActiveLocation() ? label : "Aperçu · La Réunion");
  $("#header-location-button")?.classList.toggle("is-live", isActiveLocation());
  $("#location-notice")?.classList.toggle("is-hidden", isActiveLocation());
  setText("#sky-location-name", label);
  setText("#map-location-label", `Autour de ${label.replace(" · ", ", ")}`);
  setText("#map-workspace-location", label);
  setText("#hero-observation-location", label);
  setText("#observation-context-location", label);
  setText("#summary-where", label);
}

function clearSpots() {
  state.spotsRequest += 1;
  state.mapController?.setSpots([]);
  setText("#spots-count", "0 lieu");
  $("#spot-list").innerHTML = '<div class="spot-empty"><span class="radar-icon" aria-hidden="true"><i></i></span><strong>Nouveau lieu sélectionné</strong><p>Recherche des points de vue et sommets autour de cette position.</p></div>';
  setText("#spots-status", "En attente des données du nouveau lieu…");
  state.nearbyPlaces = [];
  state.rankedSpots = [];
  state.spotsFromCache = false;
}

function locationURL(locationValue = state.selectedLocation, { freezeMoment = false } = {}) {
  const url = new URL(window.location.href);
  url.searchParams.set("lat", Number(locationValue.latitude).toFixed(5));
  url.searchParams.set("lon", Number(locationValue.longitude).toFixed(5));
  if (freezeMoment || state.selectedMoment.mode === "fixed") {
    url.searchParams.set("date", state.selectedMoment.dateKey);
    url.searchParams.set("time", state.selectedMoment.timeKey);
  } else {
    url.searchParams.delete("date");
    url.searchParams.delete("time");
  }
  return url;
}

function updateLocationURL() {
  const url = locationURL();
  history.replaceState({
    lat: state.selectedLocation.latitude,
    lon: state.selectedLocation.longitude,
    date: state.selectedMoment.dateKey,
    time: state.selectedMoment.timeKey,
    mode: state.selectedMoment.mode,
  }, "", url);
}

function fallbackTimezoneFor(source) {
  if (source === "geolocation") {
    return {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      timezoneLabel: "Heure de l’appareil",
      utcOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    };
  }
  return { timezone: "UTC", timezoneLabel: "Fuseau en attente", utcOffsetSeconds: 0 };
}

function normalizeLocation(locationValue) {
  const validated = validateCoordinates(locationValue.latitude, locationValue.longitude);
  return {
    ...validated,
    elevation: Number(locationValue.elevation) || 0,
    label: String(locationValue.label || locationValue.name || coordinateLabel(validated)).slice(0, 100),
    source: locationValue.source || "manual",
  };
}

function selectLocation(locationValue, { updateURL = true, resolveLabel = false, moveMap = true, autoSpots = true } = {}) {
  const selected = normalizeLocation(locationValue);
  const revision = ++state.locationRevision;
  state.selectedLocation = selected;
  state.weather = null;
  state.weatherState = "loading";
  state.weatherMessage = "Connexion à Open-Meteo…";
  state.score = null;
  state.astronomicalPotential = null;
  Object.assign(state, fallbackTimezoneFor(selected.source));
  if (state.selectedMoment.mode === "live") {
    const now = new Date();
    Object.assign(state.selectedMoment, zonedKeys(now, state.timezone, state.utcOffsetSeconds), { instant: now });
  } else {
    state.selectedMoment.instant = instantFromZonedKeys(
      state.selectedMoment.dateKey,
      state.selectedMoment.timeKey,
      state.timezone,
      state.utcOffsetSeconds,
    );
  }
  state.momentRevision += 1;
  state.bodyEvents.clear();
  state.weatherRequest += 1;
  state.reverseRequest += 1;
  state.milkyGeneration += 1;
  state.annualGeneration += 1;
  clearSpots();
  updateLocationUI();
  updateClock();
  state.mapController?.setLocation(selected, { move: moveMap });
  if (updateURL && selected.source !== "demo") updateLocationURL();
  updateAstronomy({ refreshEvents: true });
  renderNightPlan();
  renderMoonForecast();
  renderMilkyTonight();
  resetMilkyMonth();
  scheduleMilkyCalendar();
  scheduleAnnualPotential();
  refreshWeather().finally(() => {
    if (revision === state.locationRevision && autoSpots && isActiveLocation()) searchSpots({ automatic: true });
  });
  if (resolveLabel) resolveSelectedLocationLabel(revision);
}

async function resolveSelectedLocationLabel(revision = state.locationRevision) {
  const requestId = ++state.reverseRequest;
  const target = { ...state.selectedLocation };
  try {
    const result = await reverseLocation(target);
    if (requestId !== state.reverseRequest || revision !== state.locationRevision) return;
    state.selectedLocation = { ...state.selectedLocation, label: result.label };
    updateLocationUI();
  } catch {
    // Coordinates are a complete, safe fallback when the naming service is unavailable.
  }
}

function setLocateBusy(busy) {
  ["#hero-locate-button", "#dialog-locate-button"].forEach((selector) => {
    const button = $(selector);
    if (!button) return;
    if (busy) {
      button.dataset.originalHtml = button.innerHTML;
      button.textContent = "Localisation…";
      button.disabled = true;
    } else {
      if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
      button.disabled = false;
    }
  });
}

async function requestLocation() {
  const requestId = ++state.locationRequest;
  const locationRevision = state.locationRevision;
  setLocateBusy(true);
  try {
    const locationValue = await locateUser();
    if (requestId !== state.locationRequest || locationRevision !== state.locationRevision) return;
    const accuracy = locationValue.accuracy < 1000 ? ` · précision ${Math.round(locationValue.accuracy)} m` : "";
    closeLocationDialog();
    selectLocation({ ...locationValue, label: "Ma position" }, { resolveLabel: true });
    showToast(`Position active${accuracy}. Vous pouvez partager ce ciel avec le lien.`);
  } catch (error) {
    if (requestId !== state.locationRequest || locationRevision !== state.locationRevision) return;
    showToast(error.message, "error");
    setText("#location-search-status", error.message);
    $("#location-search-status")?.classList.add("is-error");
    openLocationDialog({ focusSearch: true });
  } finally {
    setLocateBusy(false);
  }
}

function openMomentDialog() {
  const dialog = $("#moment-dialog");
  if (!dialog) return;
  if (!dialog.open) {
    momentDialogTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal?.();
  }
  const dateInput = $("#observation-date");
  dateInput?.focus();
  try {
    dateInput?.showPicker?.();
  } catch {
    // Focused native input remains the portable fallback when showPicker is restricted.
  }
}

function closeMomentDialog() {
  const dialog = $("#moment-dialog");
  if (dialog?.open) dialog.close();
}

function openLocationDialog({ focusSearch = false, startPick = false } = {}) {
  const dialog = $("#location-dialog");
  if (!dialog) return;
  closeMomentDialog();
  dialog.classList.toggle("is-search-mode", focusSearch);
  if (!dialog.open) {
    locationDialogTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal?.();
  }
  window.requestAnimationFrame(() => {
    if (!state.mapController) initializeMap();
    state.mapController?.resize();
    if (startPick && state.mapController) {
      state.mapController.startLocationPick(chooseMapPoint);
      $("#map")?.focus();
    } else if (startPick) {
      setText("#location-search-status", "La carte est indisponible. Recherchez une ville ou utilisez des coordonnées.");
      $("#location-search-status")?.classList.add("is-error");
      $("#location-search-input")?.focus();
    } else if (focusSearch) {
      $("#location-search-input")?.focus();
    } else {
      $("#map")?.focus();
    }
  });
}

function closeLocationDialog() {
  const dialog = $("#location-dialog");
  if (dialog?.open) dialog.close();
}

function setMapPickUI(active) {
  const banner = $("#map-selection-banner");
  if (banner) banner.hidden = !active;
  $("#map-pick-button")?.setAttribute("aria-pressed", String(active));
}

function chooseMapPoint(locationValue) {
  closeLocationDialog();
  selectLocation({ ...locationValue, label: coordinateLabel(locationValue), source: "map" }, {
    resolveLabel: true,
    moveMap: false,
  });
  showToast("Point choisi : tout le site a été recalculé pour cette position.");
}

function beginMapPick() {
  openLocationDialog({ startPick: true });
}

async function handleLocationSearch(event) {
  event.preventDefault();
  const query = $("#location-search-input").value.trim();
  const requestId = ++state.searchRequest;
  const button = $("#location-search-button");
  const status = $("#location-search-status");
  const resultsElement = $("#location-results");
  status.classList.remove("is-error");
  setBusy(button, true, "Recherche…");
  resultsElement.innerHTML = "";
  try {
    const { results, fromCache } = await searchLocations(query);
    if (requestId !== state.searchRequest) return;
    status.textContent = results.length
      ? `${results.length} résultat${results.length > 1 ? "s" : ""}${fromCache ? " · cache local" : ""}`
      : "Aucun lieu trouvé. Essayez une ville ou une région plus large.";
    resultsElement.innerHTML = results.map((result, index) => `<button class="location-result" type="button" data-location-result="${index}"><strong>${escapeHTML(result.label)}</strong><small>${escapeHTML(result.displayName)}</small></button>`).join("");
    resultsElement.querySelectorAll("[data-location-result]").forEach((element) => {
      element.addEventListener("click", () => {
        const result = results[Number(element.dataset.locationResult)];
        closeLocationDialog();
        selectLocation(result, { resolveLabel: false });
        showToast(`${result.label} pilote maintenant tous les calculs.`);
      });
    });
  } catch (error) {
    if (requestId !== state.searchRequest) return;
    status.textContent = `${error.message} La carte et les coordonnées avancées restent disponibles.`;
    status.classList.add("is-error");
  } finally {
    if (requestId === state.searchRequest) setBusy(button, false);
  }
}

function handleManualPosition(event) {
  event.preventDefault();
  try {
    const locationValue = validateCoordinates($("#manual-latitude").value, $("#manual-longitude").value);
    locationValue.label = $("#manual-place-name").value.trim() || coordinateLabel(locationValue);
    closeLocationDialog();
    selectLocation(locationValue, { resolveLabel: !$("#manual-place-name").value.trim() });
  } catch (error) {
    showToast(error.message, "error");
    setText("#location-search-status", error.message);
    $("#location-search-status")?.classList.add("is-error");
  }
}

function weatherSummary(score) {
  if (!score) return "La météo est indisponible ; les positions astronomiques restent exactes.";
  const factors = score.factors;
  if (factors.naturalDarkness < .35) return "Le Soleil reste le principal obstacle à l’observation.";
  if (factors.cloudFactor < .45) return "La couverture nuageuse réduit nettement la fenêtre d’observation.";
  if (factors.precipitationFactor < .7) return "Les précipitations rendent l’observation peu favorable.";
  if (factors.lunarConditions < .45) return "La Lune éclaire fortement le ciel à cette heure.";
  if (factors.visibilityFactor < .55) return "La visibilité atmosphérique est limitée.";
  return "Le ciel réunit les principaux critères d’une observation confortable.";
}

function setMetric(selector, value, label) {
  const element = $(selector)?.closest(".metric");
  setText(selector, label);
  element?.querySelector("i")?.style.setProperty("--metric", String(clamp(value, 0, 100)));
}

function renderWeatherAndScore() {
  const instant = state.selectedMoment.instant;
  const currentWeather = weatherAt(state.weather, instant);
  const availability = weatherAvailabilityAt(state.weather, instant);
  const snapshot = state.snapshot;
  state.score = snapshot ? calculateObservationScore({
    weather: currentWeather,
    sunAltitude: snapshot.sunAltitude,
    moonAltitude: snapshot.moonAltitude,
    moonIllumination: snapshot.moonIllumination,
  }) : null;
  state.astronomicalPotential = snapshot ? calculateAstronomicalPotential({
    sunAltitude: snapshot.sunAltitude,
    moonAltitude: snapshot.moonAltitude,
    moonIllumination: snapshot.moonIllumination,
  }) : null;
  const scoreValue = state.score?.score ?? state.astronomicalPotential?.score;
  const hasWeather = Boolean(state.score);
  setText("#score-value", Number.isFinite(scoreValue) ? scoreValue : "—");
  setText("#hero-score", Number.isFinite(scoreValue) ? scoreValue : "—");
  setText("#score-kicker", hasWeather ? "Observation score" : "Potentiel astronomique");
  setText("#hero-score-label", hasWeather ? "CONDITIONS" : "POTENTIEL ASTRO");
  setText("#score-label", state.score?.label || state.astronomicalPotential?.label || "Astronomie indisponible");
  setText("#score-summary", hasWeather
    ? weatherSummary(state.score)
    : "Soleil et Lune uniquement : aucune condition météo n’est inventée pour cette échéance.");
  setText("#score-confidence", hasWeather
    ? `${state.weather?.fromCache ? "Cache local" : "Open-Meteo"} · éphémérides calculées localement`
    : "Potentiel astronomique · sans prévision météo");
  if (hasWeather) {
    setText("#summary-conditions", `${scoreValue}/100 · ${state.score.label}`);
    setText("#summary-conditions-detail", weatherSummary(state.score));
  } else if (state.weatherState === "loading") {
    setText("#summary-conditions", "Prévision en cours");
    setText("#summary-conditions-detail", "Calcul astronomique déjà disponible");
  } else {
    setText("#summary-conditions", "Prévision indisponible");
    setText("#summary-conditions-detail", Number.isFinite(state.astronomicalPotential?.score)
      ? `Potentiel astro ${state.astronomicalPotential.score}/100 · sans météo inventée`
      : "Positions astronomiques uniquement");
  }
  const ring = $("#score-ring");
  ring?.style.setProperty("--score", String(scoreValue || 0));
  ring?.style.setProperty("--score-color", scoreValue >= 75 ? "#8bd4b3" : scoreValue >= 45 ? "#dfc695" : "#d38282");
  if (currentWeather) {
    const visibilityKm = (currentWeather.visibility || 0) / 1000;
    setMetric("#metric-clouds", currentWeather.cloudCover, `${Math.round(currentWeather.cloudCover)} %`);
    setMetric("#metric-visibility", (visibilityKm / 20) * 100, `${visibilityKm.toFixed(1)} km`);
    setMetric("#metric-humidity", currentWeather.humidity, `${Math.round(currentWeather.humidity)} %`);
    setMetric("#metric-rain", Math.min((currentWeather.precipitation || 0) * 50, 100), `${Number(currentWeather.precipitation || 0).toFixed(1)} mm`);
  } else {
    [["#metric-clouds", "—"], ["#metric-visibility", "—"], ["#metric-humidity", "—"], ["#metric-rain", "—"]].forEach(([selector, label]) => setMetric(selector, 0, label));
  }
  const weatherStatus = $("#weather-status");
  if (weatherStatus) {
    weatherStatus.classList.toggle("is-error", state.weatherState === "error");
    if (availability === "out-of-range") {
      weatherStatus.textContent = "Prévisions météo indisponibles à cette échéance · calcul astronomique maintenu.";
      weatherStatus.classList.remove("is-error");
    } else if (availability === "available") {
      weatherStatus.textContent = `${state.weather?.fromCache ? "Prévision en cache" : "Prévision actualisée"} · ${state.weather?.timezoneAbbreviation || state.timezone}`;
    } else {
      weatherStatus.textContent = state.weatherMessage;
    }
  }
}

function objectWindow(object) {
  if (object.altitude >= 0 && object.set) return `jusqu’à ${formatTime(object.set, state.timezone)}`;
  if (object.rise) return `dès ${formatTime(object.rise, state.timezone)}`;
  return "pas d’événement";
}

function renderPlanetTable(snapshot) {
  $("#planet-table-body").innerHTML = snapshot.positions.map((object) => {
    const levelClass = object.visibility.level === "good" ? "is-good" : ["medium", "low"].includes(object.visibility.level) ? "is-medium" : "";
    return `<tr><td>${escapeHTML(object.name)}${Number.isFinite(object.magnitude) ? ` <small>m ${formatMagnitude(object.magnitude)}</small>` : ""}</td><td>${formatDegrees(object.altitude)}</td><td>${formatAzimuth(object.azimuth)}</td><td>${escapeHTML(objectWindow(object))}</td><td><span class="table-status ${levelClass}">${escapeHTML(object.visibility.label)}</span></td></tr>`;
  }).join("");
}

function renderVisibleObjects(snapshot) {
  const objects = prioritizeObjects(snapshot.positions.filter((object) => object.nakedEye || object.body === "Moon"));
  setText("#visible-count", `${objects.length} objet${objects.length > 1 ? "s" : ""}`);
  $("#visible-objects").innerHTML = objects.length ? objects.map((object) => {
    const tagClass = object.visibility.level === "low" ? "is-low" : object.visibility.observable ? "" : "is-hidden";
    const detail = object.body === "Moon" ? `${Math.round(object.illumination * 100)} % illuminée` : `Magnitude ${formatMagnitude(object.magnitude)} · ${formatAzimuth(object.azimuth)}`;
    return `<article class="object-row"><div class="object-icon" aria-hidden="true">${escapeHTML(object.symbol)}</div><div class="object-copy"><strong>${escapeHTML(object.name)}</strong><span>${escapeHTML(detail)}</span></div><div class="visibility-tag ${tagClass}"><strong>${escapeHTML(object.visibility.label)}</strong><span>${escapeHTML(objectWindow(object))}</span></div></article>`;
  }).join("") : '<div class="list-placeholder">Aucun objet majeur n’est favorable à cette heure.</div>';
}

function updateAstronomy({ refreshEvents = false } = {}) {
  try {
    const includeEvents = refreshEvents || state.bodyEvents.size === 0;
    const instant = state.selectedMoment.instant;
    state.snapshot = getSkySnapshot(state.selectedLocation, instant, { includeEvents });
    if (includeEvents) {
      state.bodyEvents = new Map(state.snapshot.positions.map((object) => [object.body, { rise: object.rise, set: object.set }]));
    } else {
      state.snapshot.positions.forEach((object) => Object.assign(object, state.bodyEvents.get(object.body) || {}));
    }
    const projectedStars = horizontalStars(state.stars, instant, state.selectedLocation);
    state.renderer?.update({ stars: projectedStars, constellations: state.constellations, planets: state.snapshot.positions });
    updateClock();
    updateMoonUI(state.snapshot.moon, state.timezone);
    renderWeatherAndScore();
    renderPlanetTable(state.snapshot);
    renderVisibleObjects(state.snapshot);
    $("#sky-loading")?.classList.add("is-hidden");
  } catch (error) {
    if ($("#sky-loading p")) $("#sky-loading p").textContent = "Le moteur astronomique est indisponible.";
    showToast(error.message, "error");
  }
}

function renderNightChart(plan) {
  const chart = $("#night-chart");
  chart.style.setProperty("--chart-count", String(plan.points.length || 12));
  const bestScore = plan.bestWindow?.score;
  chart.innerHTML = plan.points.length ? plan.points.map((point) => {
    const value = point.score ?? point.astronomicalPotential ?? 0;
    const isBest = Number.isFinite(bestScore) && value === bestScore;
    const basis = Number.isFinite(point.score) ? "Score météo" : "Potentiel astronomique";
    return `<div class="night-bar ${isBest ? "is-best" : ""}" style="--value:${Math.max(3, value)}" title="${basis} ${value} sur 100"><strong>${value}</strong><span>${formatTime(point.date, state.timezone)}</span></div>`;
  }).join("") : '<div class="night-chart-empty">Impossible de déterminer la nuit sélectionnée à cette latitude.</div>';
}

function renderNightEvents(events) {
  const values = [events?.sunset, events?.twilightEnd, events?.moonrise, events?.moonset];
  $$("#night-events > div").forEach((element, index) => setText(element.querySelector("strong"), formatTime(values[index], state.timezone)));
}

function instantForDateKey(value, timeKey = "12:00") {
  return instantFromZonedKeys(value, timeKey, state.timezone, state.utcOffsetSeconds);
}

function compactDateFromKey(value, { year = undefined } = {}) {
  return capitalize(formatDate(instantForDateKey(value), state.timezone, {
    weekday: "short",
    month: "short",
    year,
  }).replaceAll(".", ""));
}

function renderNextObservationSummary() {
  const button = $("#summary-next-night-button");
  try {
    state.nextObservation = findNextObservationWindow({
      location: state.selectedLocation,
      startDateKey: state.selectedMoment.dateKey,
      timeZone: state.timezone,
      utcOffsetSeconds: state.utcOffsetSeconds,
      weather: state.weather,
      days: 30,
      nowInstant: state.selectedMoment.instant,
    });
    const result = state.nextObservation;
    if (result.basis === "none" || !result.bestWindow) {
      setText("#summary-next-night-kicker", "Prochaine fenêtre");
      setText("#summary-next-night", "Aucune nuit sombre nette");
      setText("#summary-next-night-detail", "Recherche sur les 30 prochaines nuits");
      if (button) {
        button.disabled = true;
        delete button.dataset.dateKey;
        delete button.dataset.timeKey;
      }
      return;
    }
    const windowLabel = `${formatTime(result.bestWindow.start, state.timezone)}–${formatTime(result.bestWindow.end, state.timezone)}`;
    setText("#summary-next-night-kicker", result.basis === "weather" ? "Prochaine bonne nuit" : "Prochaine fenêtre astro");
    setText("#summary-next-night", compactDateFromKey(result.dateKey));
    setText("#summary-next-night-detail", result.basis === "weather"
      ? `${windowLabel} · ${result.bestWindow.score}/100 avec prévision`
      : `${windowLabel} · potentiel ${result.bestWindow.score}/100 · météo indisponible`);
    if (button) {
      button.disabled = false;
      button.dataset.dateKey = result.dateKey;
      button.dataset.timeKey = zonedKeys(result.bestWindow.start, state.timezone, state.utcOffsetSeconds).timeKey;
    }
  } catch {
    state.nextObservation = null;
    setText("#summary-next-night-kicker", "Prochaine fenêtre");
    setText("#summary-next-night", "Analyse indisponible");
    setText("#summary-next-night-detail", "La nuit sélectionnée reste calculée ci-dessous");
    if (button) {
      button.disabled = true;
      delete button.dataset.dateKey;
      delete button.dataset.timeKey;
    }
  }
}

function renderNightPlan() {
  try {
    const nightAnchor = instantFromZonedKeys(
      state.selectedMoment.dateKey,
      "12:00",
      state.timezone,
      state.utcOffsetSeconds,
    );
    state.nightPlan = buildNightPlan(state.selectedLocation, nightAnchor, state.weather);
    const { bestWindow, events } = state.nightPlan;
    setText("#night-date", events?.sunset
      ? capitalize(formatDate(events.sunset, state.timezone))
      : `Nuit du ${formatDate(nightAnchor, state.timezone, { weekday: undefined, year: "numeric" })}`);
    if (bestWindow) {
      const label = `${formatTime(bestWindow.start, state.timezone)} – ${formatTime(bestWindow.end, state.timezone)}`;
      setText("#best-window-time", label);
      setText("#hero-best-time", label);
      setText("#best-window-detail", bestWindow.basis === "weather"
        ? `Pic météo estimé ${bestWindow.score}/100 · indicateur non absolu`
        : `Potentiel astronomique ${bestWindow.score}/100 · météo indisponible`);
    } else {
      setText("#best-window-time", "Pas de fenêtre sombre nette");
      setText("#hero-best-time", "Pas de fenêtre sombre nette");
      setText("#best-window-detail", "Le Soleil ou la géométrie polaire limite cette nuit.");
    }
    renderNightChart(state.nightPlan);
    renderNightEvents(events);
    renderNextObservationSummary();
  } catch {
    $("#night-chart").innerHTML = '<div class="night-chart-empty">La chronologie de cette nuit n’est pas disponible.</div>';
    renderNextObservationSummary();
  }
}

function dateKey(date) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: state.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function phaseLabel(type) {
  return ({
    newMoon: "Nouvelle Lune",
    firstQuarter: "Premier quartier",
    fullMoon: "Pleine Lune",
    lastQuarter: "Dernier quartier",
  })[type] || "Phase lunaire";
}

function formatCivilRange(startDateKey, endDateKey) {
  const start = calendarPartsFromDateKey(startDateKey);
  const end = calendarPartsFromDateKey(endDateKey);
  const month = (monthIndex) => new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(2026, monthIndex, 1))).replace(".", "");
  if (startDateKey === endDateKey) return `${start.day} ${month(start.month)}`;
  if (start.year === end.year && start.month === end.month) return `${start.day}–${end.day} ${month(end.month)}`;
  const year = start.year === end.year ? "" : ` ${end.year}`;
  return `${start.day} ${month(start.month)}–${end.day} ${month(end.month)}${year}`;
}

function relativeLocalDayLabel(targetDateKey) {
  const distance = localDayDistance(state.selectedMoment.dateKey, targetDateKey);
  if (distance === 0) return "Aujourd’hui";
  if (distance === 1) return "Demain";
  return distance > 1 ? `Dans ${distance} jours` : `Il y a ${Math.abs(distance)} jours`;
}

function renderMoonDay(index, { scroll = false } = {}) {
  const day = state.moonForecast?.days[index];
  if (!day) return;
  state.moonDayIndex = index;
  const range = $("#moon-day-range");
  range.value = String(index);
  range.style.setProperty("--range-progress", `${(index / 29) * 100}%`);
  setText("#moon-range-label", index === 0 ? "Date sélectionnée" : capitalize(formatDate(day.date, state.timezone, { weekday: undefined })));
  setText("#moon-detail-date", index === 0 ? `Date sélectionnée · ${capitalize(formatDate(day.date, state.timezone))}` : capitalize(formatDate(day.date, state.timezone)));
  setText("#moon-detail-phase", day.phaseName);
  setText("#moon-detail-illumination", `${Math.round(day.illumination * 100)} %`);
  setText("#moon-detail-impact", day.impact.toLocaleLowerCase("fr-FR"));
  setText("#moon-detail-rise", day.rise ? formatTime(day.rise, state.timezone) : "Pas ce jour");
  setText("#moon-detail-set", day.set ? formatTime(day.set, state.timezone) : "Pas ce jour");
  const quiet = day.leastInterference;
  setText("#moon-quiet-time", quiet ? `${formatTime(quiet.start, state.timezone)} – ${formatTime(quiet.end, state.timezone)}` : "Aucun créneau sombre");
  setText("#moon-quiet-detail", quiet ? (quiet.isQuiet ? "La Lune est basse ou peu lumineuse pendant ce créneau." : "Meilleur compromis de la nuit malgré une gêne lunaire présente.") : "Le Soleil ne descend pas assez bas pour proposer une heure fiable.");
  $("#forecast-moon-large").style.setProperty("--forecast-shadow", `${day.shadow.toFixed(1)}%`);
  $$(".moon-day-card").forEach((card) => {
    const selected = Number(card.dataset.moonDay) === index;
    card.classList.toggle("is-selected", selected);
    card.setAttribute("aria-pressed", String(selected));
    if (selected && scroll) card.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  });
}

function renderMoonForecast() {
  try {
    state.moonForecast = buildMoonForecast(state.selectedLocation, state.selectedMoment.instant, {
      days: 30,
      utcOffsetSeconds: state.utcOffsetSeconds,
      timeZone: state.timezone,
    });
    const newKey = state.moonForecast.milestones.newMoon ? dateKey(state.moonForecast.milestones.newMoon) : "";
    const fullKey = state.moonForecast.milestones.fullMoon ? dateKey(state.moonForecast.milestones.fullMoon) : "";
    setText("#next-new-moon", state.moonForecast.milestones.newMoon ? capitalize(formatDate(state.moonForecast.milestones.newMoon, state.timezone, { weekday: undefined })) : "—");
    setText("#next-full-moon", state.moonForecast.milestones.fullMoon ? capitalize(formatDate(state.moonForecast.milestones.fullMoon, state.timezone, { weekday: undefined })) : "—");
    const lunarPlanning = deriveLunarPlanning(state.moonForecast, {
      timeZone: state.timezone,
      utcOffsetSeconds: state.utcOffsetSeconds,
    });
    if (lunarPlanning.nextPhase) {
      setText("#next-important-phase", `${phaseLabel(lunarPlanning.nextPhase.type)} · ${compactDateFromKey(lunarPlanning.nextPhase.dateKey)}`);
      setText("#next-important-phase-detail", relativeLocalDayLabel(lunarPlanning.nextPhase.dateKey));
    } else {
      setText("#next-important-phase", "—");
      setText("#next-important-phase-detail", "Phase indisponible");
    }
    if (lunarPlanning.idealPeriod) {
      const { startDateKey, endDateKey } = lunarPlanning.idealPeriod;
      const activeInside = state.selectedMoment.dateKey >= startDateKey && state.selectedMoment.dateKey <= endDateKey;
      setText("#ideal-moon-period", formatCivilRange(startDateKey, endDateKey));
      setText("#ideal-moon-period-detail", activeInside
        ? "Date active dans la période · faible gêne lunaire"
        : `${relativeLocalDayLabel(startDateKey)} · faible gêne lunaire calculée`);
    } else {
      setText("#ideal-moon-period", "Aucune période sombre");
      setText("#ideal-moon-period-detail", "Soleil ou Lune défavorable à cette latitude");
    }
    setText("#observation-new-moon", state.moonForecast.milestones.newMoon
      ? `Nouvelle Lune · ${formatDate(state.moonForecast.milestones.newMoon, state.timezone, { weekday: undefined, year: undefined })}`
      : "Nouvelle Lune");
    setText("#observation-full-moon", state.moonForecast.milestones.fullMoon
      ? `Pleine Lune · ${formatDate(state.moonForecast.milestones.fullMoon, state.timezone, { weekday: undefined, year: undefined })}`
      : "Pleine Lune");
    $("#moon-day-strip").innerHTML = state.moonForecast.days.map((day) => {
      const key = dateKey(day.date);
      const milestone = key === newKey ? "Nouvelle Lune" : key === fullKey ? "Pleine Lune" : "";
      const weekday = new Intl.DateTimeFormat("fr-FR", { timeZone: state.timezone, weekday: "short" }).format(day.date).replace(".", "");
      const dayNumber = new Intl.DateTimeFormat("fr-FR", { timeZone: state.timezone, day: "numeric", month: "short" }).format(day.date).replace(".", "");
      return `<button class="moon-day-card ${day.index === state.moonDayIndex ? "is-selected" : ""} ${milestone ? "is-milestone" : ""}" type="button" data-moon-day="${day.index}" aria-pressed="${day.index === state.moonDayIndex}" title="${escapeHTML(milestone || day.phaseName)}"><span>${escapeHTML(weekday)}</span><strong>${escapeHTML(dayNumber)}</strong><div class="forecast-moon-small" style="--forecast-shadow:${day.shadow.toFixed(1)}%"><span></span></div><small>${Math.round(day.illumination * 100)} %</small></button>`;
    }).join("");
    $$("[data-moon-day]").forEach((button) => button.addEventListener("click", () => renderMoonDay(Number(button.dataset.moonDay))));
    renderMoonDay(Math.min(state.moonDayIndex, 29));
  } catch (error) {
    $("#moon-day-strip").innerHTML = `<p class="list-placeholder">${escapeHTML(error.message)}</p>`;
  }
}

function renderMilkyTonight() {
  try {
    state.milkyReality = milkyWayVisibilityAt(state.selectedLocation, state.selectedMoment.instant, state.weather);
    const plan = buildTonightMilkyWayPlan(state.selectedLocation, state.selectedMoment.instant, {
      weather: state.weather,
      utcOffsetSeconds: state.utcOffsetSeconds,
      timeZone: state.timezone,
      dateKey: state.selectedMoment.dateKey,
    });
    state.milkyPlan = plan;
    const score = plan.weatherAvailable ? plan.score : plan.astronomicalPotential;
    const peak = plan.bestWindow?.peak || plan.bestAstronomical;
    setText("#mw-state", plan.state);
    setText("#mw-score", score);
    $("#mw-score-ring").style.setProperty("--mw-score", String(score));
    $("#mw-weather-badge").classList.toggle("has-weather", plan.weatherAvailable);
    setText("#mw-weather-badge", plan.weatherAvailable && peak?.weather
      ? `Météo · ${Math.round(peak.weather.cloudCover)} % nuages`
      : "Astronomie seule");
    setText("#mw-best-window", plan.bestWindow ? `${formatTime(plan.bestWindow.start, state.timezone)} – ${formatTime(plan.bestWindow.end, state.timezone)}` : "Aucun créneau utile");
    setText("#mw-reason", milkyWayStateReason(plan));
    setText("#mw-astro-potential", `${plan.astronomicalPotential}/100`);
    setText("#mw-max-altitude", formatDegrees(plan.maxAltitude));
    setText("#mw-azimuth", plan.bestWindow
      ? `${formatAzimuth(plan.bestWindow.startSample.azimuth)} → ${formatAzimuth(plan.bestWindow.endSample.azimuth)}`
      : peak ? formatAzimuth(peak.azimuth) : "—");
    const moonImpact = (plan.bestWindow?.averageMoonInterference ?? peak?.lunarInterference ?? 0);
    setText("#mw-moon-impact", moonImpact < .25 ? "Faible" : moonImpact < .55 ? "Modérée" : "Importante");
    setText("#mw-night-date", capitalize(formatDate(plan.start, state.timezone, { weekday: undefined })));
    const points = plan.samples.filter((_, index) => index % 2 === 0);
    $("#mw-timeline").style.setProperty("--mw-points", String(points.length));
    $("#mw-timeline").innerHTML = points.length ? points.map((sample, index) => `<div class="mw-time-bar ${sample.weather ? "has-weather" : ""}" style="--mw-value:${Math.max(3, sample.weather ? sample.observingScore : sample.astronomicalPotential)}" title="${formatTime(sample.date, state.timezone)} · potentiel ${sample.astronomicalPotential}/100${sample.weather ? ` · météo ${sample.observingScore}/100` : ""}">${index % 4 === 0 ? `<span>${formatTime(sample.date, state.timezone)}</span>` : ""}</div>`).join("") : '<div class="mw-timeline-empty">Aucune trajectoire nocturne disponible.</div>';
  } catch (error) {
    state.milkyReality = null;
    state.milkyPlan = null;
    setText("#mw-state", "Indisponible");
    setText("#mw-reason", error.message);
    $("#mw-timeline").innerHTML = '<div class="mw-timeline-empty">Le planificateur ne peut pas calculer cette nuit.</div>';
  }
  state.arController?.sync(state.selectedMoment);
}

function locationCalendarParts() {
  const { year, month } = calendarPartsFromDateKey(state.selectedMoment.dateKey);
  return { year, month };
}

function resetMilkyMonth() {
  state.milkyMonth = locationCalendarParts();
}

function renderMilkyCalendar(cells) {
  const monthFormatter = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  setText("#mw-month-label", capitalize(monthFormatter.format(new Date(Date.UTC(state.milkyMonth.year, state.milkyMonth.month, 1)))));
  $("#mw-calendar").innerHTML = cells.map((cell, index) => `<button class="mw-calendar-day ${cell.inMonth ? "in-month" : ""} ${cell.weatherAvailable ? "has-weather" : ""} ${cell.dateKey === state.selectedMoment.dateKey ? "is-selected" : ""}" type="button" data-calendar-day="${index}" style="--potential:${cell.astronomicalPotential}" aria-label="${cell.day}, ${cell.state}, potentiel ${cell.astronomicalPotential} sur 100"><span>${cell.day}</span><strong>${escapeHTML(cell.state)}</strong><small>${cell.astronomicalPotential}/100</small></button>`).join("");
  $$("[data-calendar-day]").forEach((button) => button.addEventListener("click", () => {
    const cell = cells[Number(button.dataset.calendarDay)];
    $$("[data-calendar-day]").forEach((item) => item.classList.toggle("is-focused", item === button));
    const windowLabel = cell.bestWindow ? `${formatTime(cell.bestWindow.start, state.timezone)} – ${formatTime(cell.bestWindow.end, state.timezone)}` : "aucun créneau utile";
    setText("#mw-calendar-detail", `${capitalize(formatDate(cell.start, state.timezone))} · ${cell.state} · potentiel astronomique ${cell.astronomicalPotential}/100 · ${windowLabel}${cell.weatherAvailable ? " · prévision météo disponible" : " · prévision météo indisponible à cette échéance"}.`);
  }));
}

async function scheduleMilkyCalendar() {
  if (!state.milkyMonth) resetMilkyMonth();
  const generation = ++state.milkyGeneration;
  $("#mw-calendar").innerHTML = "<p>Construction du calendrier astronomique…</p>";
  try {
    const cells = await buildMilkyWayCalendar(state.selectedLocation, state.milkyMonth.year, state.milkyMonth.month, {
      weather: state.weather,
      utcOffsetSeconds: state.utcOffsetSeconds,
      timeZone: state.timezone,
    });
    if (generation !== state.milkyGeneration) return;
    state.milkyCalendar = cells;
    renderMilkyCalendar(cells);
  } catch (error) {
    if (generation === state.milkyGeneration) $("#mw-calendar").innerHTML = `<p>${escapeHTML(error.message)}</p>`;
  }
}

async function scheduleAnnualPotential() {
  const generation = ++state.annualGeneration;
  const year = state.milkyMonth?.year || locationCalendarParts().year;
  setText("#mw-year-label", String(year));
  $("#mw-annual-months").innerHTML = '<span class="list-placeholder">Calcul du potentiel annuel…</span>';
  try {
    const months = await buildAnnualMilkyWayPotential(state.selectedLocation, year, {
      utcOffsetSeconds: state.utcOffsetSeconds,
      timeZone: state.timezone,
    });
    if (generation !== state.annualGeneration) return;
    const formatter = new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" });
    $("#mw-annual-months").innerHTML = months.map((item) => `<button class="annual-month" type="button" data-annual-month="${item.month}" style="--potential:${item.astronomicalPotential}" title="${item.state} · ${item.astronomicalPotential}/100"><strong>${item.astronomicalPotential}</strong><span>${formatter.format(new Date(Date.UTC(year, item.month, 1))).replace(".", "")}</span></button>`).join("");
    $$("[data-annual-month]").forEach((button) => button.addEventListener("click", () => {
      state.milkyMonth = { year, month: Number(button.dataset.annualMonth) };
      scheduleMilkyCalendar();
      $("#mw-month-label")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }));
  } catch (error) {
    if (generation === state.annualGeneration) $("#mw-annual-months").innerHTML = `<span class="list-placeholder">${escapeHTML(error.message)}</span>`;
  }
}

async function refreshWeather() {
  const revision = state.locationRevision;
  const requestId = ++state.weatherRequest;
  const status = $("#weather-status");
  status.classList.remove("is-error");
  status.textContent = "Connexion à Open-Meteo…";
  state.weatherState = "loading";
  state.weatherMessage = "Connexion à Open-Meteo…";
  let timezoneChanged = false;
  try {
    const weather = await fetchAstronomyWeather(state.selectedLocation);
    if (requestId !== state.weatherRequest || revision !== state.locationRevision) return;
    state.weather = weather;
    const previousTimezone = state.timezone;
    state.timezone = weather.timezone || state.timezone;
    state.timezoneLabel = weather.timezoneAbbreviation || weather.timezone || "Heure locale";
    state.utcOffsetSeconds = Number(weather.utcOffsetSeconds) || 0;
    timezoneChanged = previousTimezone !== state.timezone;
    const now = new Date();
    if (state.selectedMoment.mode === "live") {
      Object.assign(state.selectedMoment, zonedKeys(now, state.timezone, state.utcOffsetSeconds), { instant: now });
    } else {
      if (state.pendingMomentFill) {
        const currentKeys = zonedKeys(now, state.timezone, state.utcOffsetSeconds);
        if (state.pendingMomentFill.date) state.selectedMoment.dateKey = currentKeys.dateKey;
        if (state.pendingMomentFill.time) state.selectedMoment.timeKey = currentKeys.timeKey;
        state.pendingMomentFill = null;
      }
      const requestedDateKey = state.selectedMoment.dateKey;
      const requestedTimeKey = state.selectedMoment.timeKey;
      state.selectedMoment.instant = instantFromZonedKeys(
        requestedDateKey,
        requestedTimeKey,
        state.timezone,
        state.utcOffsetSeconds,
      );
      const normalized = zonedKeys(state.selectedMoment.instant, state.timezone, state.utcOffsetSeconds);
      Object.assign(state.selectedMoment, normalized);
      if (normalized.dateKey !== requestedDateKey || normalized.timeKey !== requestedTimeKey) {
        showToast("Cette heure n’existe pas dans le fuseau choisi à cause du changement d’heure. Le premier horaire valide a été sélectionné.");
      }
    }
    state.momentRevision += 1;
    state.bodyEvents.clear();
    state.weatherState = "ready";
    state.weatherMessage = `${weather.fromCache ? "Prévision en cache" : "Prévision actualisée"} · ${weather.timezoneAbbreviation || weather.timezone}`;
    status.textContent = state.weatherMessage;
    if (isActiveLocation()) updateLocationURL();
  } catch (error) {
    if (requestId !== state.weatherRequest || revision !== state.locationRevision) return;
    state.weather = null;
    state.weatherState = "error";
    state.weatherMessage = `${error.message} Le ciel astronomique reste disponible.`;
    status.textContent = state.weatherMessage;
    status.classList.add("is-error");
  }
  if (requestId !== state.weatherRequest || revision !== state.locationRevision) return;
  updateAstronomy();
  renderNightPlan();
  renderMilkyTonight();
  rerankCachedSpots();
  scheduleMilkyCalendar();
  if (timezoneChanged) {
    state.moonDayIndex = 0;
    renderMoonForecast();
    resetMilkyMonth();
    scheduleAnnualPotential();
  }
}

function renderSpots(spots, fromCache) {
  state.rankedSpots = spots;
  setText("#spots-count", `${spots.length} lieu${spots.length > 1 ? "x" : ""}`);
  const list = $("#spot-list");
  if (!spots.length) {
    list.innerHTML = '<div class="spot-empty"><span class="radar-icon" aria-hidden="true"><i></i></span><strong>Aucun spot balisé</strong><p>OpenStreetMap ne contient aucun lieu correspondant dans ce rayon. Essayez un rayon plus large.</p></div>';
  } else {
    list.innerHTML = spots.map((spot, index) => {
      const altitude = Number.isFinite(spot.elevation) ? ` · ${Math.round(spot.elevation)} m` : "";
      return `<button class="spot-item" type="button" data-spot-index="${index}" aria-label="Observer depuis ${escapeHTML(spot.name)}"><div><span>${escapeHTML(spot.typeLabel)}</span><h4>${escapeHTML(spot.name)}</h4><p>${formatDistance(spot.distanceKm)}${altitude}</p><small class="spot-action">Observer ici</small></div><div class="spot-score"><strong>${spot.potentialScore}</strong><small>potentiel</small></div></button>`;
    }).join("");
    list.querySelectorAll("[data-spot-index]").forEach((button) => button.addEventListener("click", () => {
      const spot = state.rankedSpots[Number(button.dataset.spotIndex)];
      if (!spot) return;
      closeLocationDialog();
      selectLocation({ ...spot, label: spot.name, source: "spot" }, { resolveLabel: false });
      showToast(`${spot.name} pilote maintenant tous les calculs.`);
    }));
  }
  const basis = state.score ? "score météo du moment réutilisé pour la zone" : "potentiel astronomique du moment, sans météo inventée";
  setText("#spots-status", `${fromCache ? "Résultats en cache" : "Résultats OpenStreetMap"} · ${basis}.`);
  state.mapController?.setSpots(spots);
}

function rerankCachedSpots() {
  if (!state.nearbyPlaces.length) return;
  const areaScore = state.score?.score ?? state.astronomicalPotential?.score;
  renderSpots(rankNearbySpots(state.nearbyPlaces, state.selectedLocation, areaScore), state.spotsFromCache);
}

async function searchSpots({ automatic = false } = {}) {
  if (!isActiveLocation()) {
    if (!automatic) {
      showToast("Choisissez d’abord votre lieu pour chercher autour de lui.");
      openLocationDialog({ focusSearch: true });
    }
    return;
  }
  const revision = state.locationRevision;
  const requestId = ++state.spotsRequest;
  const button = $("#search-spots-button");
  const status = $("#spots-status");
  if (!automatic) setBusy(button, true, "Recherche…");
  status.classList.remove("is-error");
  status.textContent = "Recherche raisonnée dans OpenStreetMap…";
  try {
    const radius = Number($("#spot-radius").value);
    const result = await searchNearbyPlaces(state.selectedLocation, radius);
    if (requestId !== state.spotsRequest || revision !== state.locationRevision) return;
    state.nearbyPlaces = result.places;
    state.spotsFromCache = result.fromCache;
    rerankCachedSpots();
  } catch (error) {
    if (requestId !== state.spotsRequest || revision !== state.locationRevision) return;
    status.textContent = `${error.message} Le reste de l’application fonctionne normalement.`;
    status.classList.add("is-error");
    if (!automatic) showToast(error.message, "error");
  } finally {
    if (!automatic && requestId === state.spotsRequest) setBusy(button, false);
  }
}

function refreshMomentViews(previousDateKey) {
  const dateChanged = previousDateKey !== state.selectedMoment.dateKey;
  state.bodyEvents.clear();
  updateAstronomy({ refreshEvents: true });
  renderNightPlan();
  renderMilkyTonight();
  if (dateChanged) state.moonDayIndex = 0;
  renderMoonForecast();
  if (dateChanged) {
    const previousMonth = state.milkyMonth ? { ...state.milkyMonth } : null;
    resetMilkyMonth();
    const monthChanged = !previousMonth || previousMonth.year !== state.milkyMonth.year || previousMonth.month !== state.milkyMonth.month;
    if (monthChanged || !state.milkyCalendar.length) scheduleMilkyCalendar();
    else renderMilkyCalendar(state.milkyCalendar);
    if (!previousMonth || previousMonth.year !== state.milkyMonth.year) scheduleAnnualPotential();
  }
  rerankCachedSpots();
}

function setSelectedMoment({ dateKey, timeKey, mode = "fixed" }, { updateURL = true } = {}) {
  if (!isValidDateKey(dateKey) || !isValidTimeKey(timeKey)) {
    showToast("Choisissez une date réelle et une heure au format 00:00–23:59.", "error");
    updateClock();
    return false;
  }
  const previousDateKey = state.selectedMoment.dateKey;
  const requested = { dateKey, timeKey };
  const instant = instantFromZonedKeys(dateKey, timeKey, state.timezone, state.utcOffsetSeconds);
  const normalized = zonedKeys(instant, state.timezone, state.utcOffsetSeconds);
  state.selectedMoment = { ...normalized, instant, mode };
  state.pendingMomentFill = null;
  state.momentRevision += 1;
  if (normalized.dateKey !== requested.dateKey || normalized.timeKey !== requested.timeKey) {
    showToast("Cette heure n’existe pas localement à cause du changement d’heure. Le premier horaire valide a été choisi.");
  }
  if (updateURL) updateLocationURL();
  refreshMomentViews(previousDateKey);
  return true;
}

function backToNow({ updateURL = true } = {}) {
  const previousDateKey = state.selectedMoment.dateKey;
  const now = new Date();
  state.selectedMoment = {
    ...zonedKeys(now, state.timezone, state.utcOffsetSeconds),
    instant: now,
    mode: "live",
  };
  state.pendingMomentFill = null;
  state.momentRevision += 1;
  if (updateURL) updateLocationURL();
  refreshMomentViews(previousDateKey);
}

function shiftObservationDay(delta) {
  setSelectedMoment({
    dateKey: addLocalDays(state.selectedMoment.dateKey, delta),
    timeKey: state.selectedMoment.timeKey,
  });
}

function shiftObservationMinutes(delta) {
  const next = addLocalMinutes(state.selectedMoment.dateKey, state.selectedMoment.timeKey, delta);
  setSelectedMoment(next);
}

function setObservationDate(dateKey) {
  setSelectedMoment({ dateKey, timeKey: state.selectedMoment.timeKey });
}

function setObservationTime(timeKey) {
  setSelectedMoment({ dateKey: state.selectedMoment.dateKey, timeKey });
}

function jumpToMoonPhase(kind) {
  const phase = state.moonForecast?.milestones?.[kind];
  if (!phase) {
    showToast("Cette phase lunaire n’est pas disponible pour le moment.");
    return;
  }
  setObservationDate(zonedKeys(phase, state.timezone, state.utcOffsetSeconds).dateKey);
}

async function shareLocation() {
  const url = locationURL(state.selectedLocation, { freezeMoment: true }).toString();
  const shareData = {
    title: `Le ciel depuis ${state.selectedLocation.label}`,
    text: `Explorez ce ciel le ${formatDate(state.selectedMoment.instant, state.timezone, { year: "numeric" })} à ${state.selectedMoment.timeKey}.`,
    url,
  };
  try {
    if (navigator.share) await navigator.share(shareData);
    else {
      await navigator.clipboard.writeText(url);
      showToast("Lien copié avec le lieu, la date et l’heure d’observation.");
      setText("#map-action-status", "Lien copié avec le lieu, la date et l’heure.");
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      showToast("Impossible de partager automatiquement ce lien.", "error");
      setText("#map-action-status", "Partage automatique indisponible.");
    }
  }
}

function shiftMilkyMonth(delta) {
  const next = new Date(Date.UTC(state.milkyMonth.year, state.milkyMonth.month + delta, 1));
  state.milkyMonth = { year: next.getUTCFullYear(), month: next.getUTCMonth() };
  scheduleMilkyCalendar();
  if (state.milkyMonth.year !== Number($("#mw-year-label").textContent)) scheduleAnnualPotential();
}

function bindEvents() {
  $("#hero-locate-button")?.addEventListener("click", requestLocation);
  $("#dialog-locate-button")?.addEventListener("click", requestLocation);
  ["#header-location-button", "#notice-location-button", "#summary-where-button"].forEach((selector) => $(selector)?.addEventListener("click", () => openLocationDialog({ focusSearch: true })));
  $("#observation-change-location")?.addEventListener("click", () => openLocationDialog({ focusSearch: true }));
  ["#header-moment-button", "#summary-when-button"].forEach((selector) => $(selector)?.addEventListener("click", openMomentDialog));
  $("#hero-search-button")?.addEventListener("click", () => openLocationDialog({ focusSearch: true }));
  ["#hero-map-button", "#dialog-map-button", "#map-pick-button"].forEach((selector) => $(selector)?.addEventListener("click", beginMapPick));
  ["#header-map-button", "#mobile-map-button"].forEach((selector) => $(selector)?.addEventListener("click", () => openLocationDialog()));
  $("#location-dialog-close")?.addEventListener("click", closeLocationDialog);
  $("#moment-dialog-close")?.addEventListener("click", closeMomentDialog);
  $("#location-dialog")?.addEventListener("close", () => {
    state.locationRequest += 1;
    setLocateBusy(false);
    state.mapController?.cancelLocationPick();
    locationDialogTrigger?.focus?.();
    locationDialogTrigger = null;
  });
  $("#moment-dialog")?.addEventListener("close", () => {
    momentDialogTrigger?.focus?.();
    momentDialogTrigger = null;
  });
  $("#location-search-form")?.addEventListener("submit", handleLocationSearch);
  $("#manual-position-form")?.addEventListener("submit", handleManualPosition);
  $("#map-pick-cancel")?.addEventListener("click", () => state.mapController?.cancelLocationPick());
  $("#map-center-button")?.addEventListener("click", () => {
    const center = state.mapController?.map.getCenter();
    if (!center) return;
    state.mapController.cancelLocationPick();
    chooseMapPoint({ latitude: center.lat, longitude: center.lng });
  });
  $("#share-location-button")?.addEventListener("click", shareLocation);
  $("#observation-date")?.addEventListener("change", (event) => setObservationDate(event.target.value));
  $("#observation-clock-time")?.addEventListener("change", (event) => setObservationTime(event.target.value));
  $("#header-time-input")?.addEventListener("change", (event) => setObservationTime(event.target.value));
  $("#observation-prev-day")?.addEventListener("click", () => shiftObservationDay(-1));
  $("#observation-next-day")?.addEventListener("click", () => shiftObservationDay(1));
  $("#header-prev-day")?.addEventListener("click", () => shiftObservationDay(-1));
  $("#header-next-day")?.addEventListener("click", () => shiftObservationDay(1));
  $("#observation-today")?.addEventListener("click", () => {
    const today = zonedKeys(new Date(), state.timezone, state.utcOffsetSeconds).dateKey;
    setObservationDate(today);
  });
  $("#observation-tomorrow")?.addEventListener("click", () => {
    const today = zonedKeys(new Date(), state.timezone, state.utcOffsetSeconds).dateKey;
    setObservationDate(addLocalDays(today, 1));
  });
  $("#observation-new-moon")?.addEventListener("click", () => jumpToMoonPhase("newMoon"));
  $("#observation-full-moon")?.addEventListener("click", () => jumpToMoonPhase("fullMoon"));
  $("#back-to-now")?.addEventListener("click", () => backToNow());
  $("#header-now-button")?.addEventListener("click", () => backToNow());
  $("#summary-next-night-button")?.addEventListener("click", (event) => {
    const targetDateKey = event.currentTarget.dataset.dateKey;
    const targetTimeKey = event.currentTarget.dataset.timeKey;
    if (targetDateKey && targetTimeKey) setSelectedMoment({ dateKey: targetDateKey, timeKey: targetTimeKey });
  });
  $("#time-range")?.addEventListener("input", (event) => {
    const minutes = clamp(Number(event.target.value), 0, 1439);
    const timeKey = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    setText("#time-offset-label", timeKey);
  });
  $("#time-range")?.addEventListener("change", (event) => {
    const minutes = clamp(Number(event.target.value), 0, 1439);
    setObservationTime(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
  });
  $("#time-prev")?.addEventListener("click", () => shiftObservationMinutes(-15));
  $("#time-next")?.addEventListener("click", () => shiftObservationMinutes(15));
  $("#time-now")?.addEventListener("click", () => backToNow());
  $("#moon-day-range")?.addEventListener("input", (event) => renderMoonDay(Number(event.target.value), { scroll: true }));
  $("#search-spots-button")?.addEventListener("click", () => searchSpots());
  $("#score-info-button")?.addEventListener("click", () => showToast("Quand une vraie prévision existe, le score combine météo, obscurité et Lune. Sinon, seul le potentiel astronomique est affiché. Ces indicateurs ne sont jamais des mesures absolues."));
  $("#mw-prev-month")?.addEventListener("click", () => shiftMilkyMonth(-1));
  $("#mw-next-month")?.addEventListener("click", () => shiftMilkyMonth(1));
  $("#mw-current-month")?.addEventListener("click", () => { resetMilkyMonth(); scheduleMilkyCalendar(); });
  const openAR = () => {
    closeMomentDialog();
    closeLocationDialog();
    state.arController?.open();
  };
  ["#open-ar-button", "#header-ar-button", "#mobile-ar-button"].forEach((selector) => $(selector)?.addEventListener("click", openAR));
  const layerMap = { "#toggle-stars": "stars", "#toggle-constellations": "constellations", "#toggle-labels": "labels", "#toggle-planets": "planets" };
  Object.entries(layerMap).forEach(([selector, layer]) => $(selector)?.addEventListener("change", (event) => state.renderer?.update({ layers: { [layer]: event.target.checked } })));
  window.addEventListener("keydown", (event) => { if (event.key === "Escape") state.mapController?.cancelLocationPick(); });
  const updateHeaderDensity = () => $(".site-header")?.classList.toggle("is-condensed", window.scrollY > 36);
  window.addEventListener("scroll", updateHeaderDensity, { passive: true });
  updateHeaderDensity();
  window.addEventListener("pageshow", () => {
    if ($("#location-dialog")?.open) state.mapController?.resize();
    syncLiveTime();
  });
  window.addEventListener("popstate", () => {
    const params = new URLSearchParams(location.search);
    const shared = locationFromURL(params);
    const dateValue = params.get("date") || "";
    const timeValue = params.get("time") || "";
    const validDate = params.getAll("date").length === 1 && isValidDateKey(dateValue);
    const validTime = params.getAll("time").length === 1 && isValidTimeKey(timeValue);
    const hasFixedMoment = validDate || validTime;
    const nowKeys = zonedKeys(new Date(), state.timezone, state.utcOffsetSeconds);
    const nextMoment = {
      dateKey: validDate ? dateValue : nowKeys.dateKey,
      timeKey: validTime ? timeValue : nowKeys.timeKey,
      mode: hasFixedMoment ? "fixed" : "live",
    };
    const locationChanged = shared && (
      Math.abs(shared.latitude - state.selectedLocation.latitude) > 1e-6 ||
      Math.abs(shared.longitude - state.selectedLocation.longitude) > 1e-6
    );
    if (locationChanged) {
      state.selectedMoment = {
        ...nextMoment,
        instant: hasFixedMoment
          ? instantFromZonedKeys(nextMoment.dateKey, nextMoment.timeKey, state.timezone, state.utcOffsetSeconds)
          : new Date(),
      };
      state.pendingMomentFill = hasFixedMoment ? { date: !validDate, time: !validTime } : null;
      selectLocation(shared, { updateURL: false, resolveLabel: true });
    } else if (hasFixedMoment) {
      setSelectedMoment(nextMoment, { updateURL: false });
    } else {
      backToNow({ updateURL: false });
    }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncLiveTime(); });
}

function syncLiveTime() {
  if (state.selectedMoment.mode !== "live") return;
  const previousDateKey = state.selectedMoment.dateKey;
  const previousHour = state.selectedMoment.timeKey.slice(0, 2);
  const now = new Date();
  state.selectedMoment = { ...zonedKeys(now, state.timezone, state.utcOffsetSeconds), instant: now, mode: "live" };
  state.momentRevision += 1;
  const hourChanged = previousHour !== state.selectedMoment.timeKey.slice(0, 2) || previousDateKey !== state.selectedMoment.dateKey;
  updateAstronomy({ refreshEvents: hourChanged });
  renderMilkyTonight();
  if (previousDateKey !== state.selectedMoment.dateKey) {
    renderNightPlan();
    state.moonDayIndex = 0;
    renderMoonForecast();
    resetMilkyMonth();
    scheduleMilkyCalendar();
    scheduleAnnualPotential();
  } else if (hourChanged) renderNextObservationSummary();
  rerankCachedSpots();
}

function initializeMap() {
  if (state.mapController || !$("#map")) return state.mapController;
  state.mapController = createSkyMap("map", state.selectedLocation, {
    onError: () => { $("#map-fallback").hidden = false; },
    onPickStateChange: setMapPickUI,
  });
  if (state.mapController && state.rankedSpots.length) state.mapController.setSpots(state.rankedSpots);
  return state.mapController;
}

async function initialize() {
  if (invalidInitialLocationQuery || invalidInitialDateQuery || invalidInitialTimeQuery) {
    const cleanURL = new URL(window.location.href);
    if (invalidInitialLocationQuery) {
      cleanURL.searchParams.delete("lat");
      cleanURL.searchParams.delete("lon");
    }
    if (invalidInitialDateQuery) cleanURL.searchParams.delete("date");
    if (invalidInitialTimeQuery) cleanURL.searchParams.delete("time");
    history.replaceState(null, "", cleanURL);
  }
  bindEvents();
  updateLocationUI();
  updateClock();
  state.renderer = new SkyRenderer($("#sky-canvas"));
  state.arController = createMilkyWayARController({
    dialog: $("#ar-dialog"),
    getLocation: () => state.selectedLocation,
    getSelectedMoment: () => state.selectedMoment,
    getStars: () => state.stars,
    getConstellations: () => state.constellations,
    getPlanets: () => state.snapshot?.positions || [],
    getMilkyWayPlan: () => state.milkyPlan,
    getMilkyWayReality: () => state.milkyReality,
    getTimeZone: () => state.timezone,
    onMomentChange: (moment) => setSelectedMoment(moment),
    onBackToNow: () => backToNow(),
    onError: () => undefined,
  });
  try {
    [state.stars, state.constellations] = await Promise.all([loadStars(), loadConstellations()]);
  } catch (error) {
    showToast(`${error.message} Les planètes restent disponibles.`, "error");
  }
  updateAstronomy({ refreshEvents: true });
  renderNightPlan();
  renderMoonForecast();
  renderMilkyTonight();
  resetMilkyMonth();
  scheduleMilkyCalendar();
  scheduleAnnualPotential();
  refreshWeather().finally(() => {
    if (isActiveLocation()) searchSpots({ automatic: true });
  });
  if (initialLocation) resolveSelectedLocationLabel();
  window.setInterval(syncLiveTime, 60 * 1000);
  window.setInterval(() => { if (state.selectedMoment.mode === "live") refreshWeather(); }, 20 * 60 * 1000);
}

initialize();
