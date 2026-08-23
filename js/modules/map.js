import { escapeHTML } from "../utils/dom.js";
import { formatDistance } from "../utils/format.js";

const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

function markerElement(className, color) {
  const element = document.createElement("div");
  element.className = `map-marker ${className}`;
  if (color) element.style.setProperty("--marker-color", color);
  element.addEventListener("click", (event) => event.stopPropagation());
  return element;
}

function circleImage(size = 16) {
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) / 2;
  const radius = size * .34;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (Math.hypot(x - center, y - center) > radius) continue;
      const index = (y * size + x) * 4;
      data[index] = 235;
      data[index + 1] = 239;
      data[index + 2] = 248;
      data[index + 3] = 220;
    }
  }
  return { width: size, height: size, data };
}

export function createSkyMap(container, location, { onError, onPickStateChange } = {}) {
  if (!globalThis.maplibregl) {
    onError?.(new Error("MapLibre n’a pas pu être chargé."));
    return null;
  }
  let loaded = false;
  let pickCallback = null;
  const markers = [];
  const map = new globalThis.maplibregl.Map({
    container,
    style: STYLE_URL,
    center: [location.longitude, location.latitude],
    zoom: 9.2,
    attributionControl: false,
  });
  map.addControl(new globalThis.maplibregl.NavigationControl({ showCompass: false }), "top-right");
  map.addControl(new globalThis.maplibregl.AttributionControl({ compact: true, customAttribution: "© OpenFreeMap · © OpenStreetMap" }));
  map.on("styleimagemissing", ({ id }) => {
    if (id.startsWith("circle-") && !map.hasImage(id)) map.addImage(id, circleImage());
  });

  const userMarker = new globalThis.maplibregl.Marker({ element: markerElement("map-marker--user") })
    .setLngLat([location.longitude, location.latitude])
    .setPopup(new globalThis.maplibregl.Popup({ offset: 18 }).setHTML('<div class="spot-popup"><span>Position utilisée</span><h4>Votre ciel</h4><p>Centre des calculs astronomiques et météo.</p></div>'))
    .addTo(map);

  const loadTimeout = window.setTimeout(() => {
    if (!loaded) onError?.(new Error("Le fond de carte met trop de temps à répondre."));
  }, 15000);
  map.once("load", () => {
    loaded = true;
    window.clearTimeout(loadTimeout);
  });
  map.on("error", (event) => {
    if (!loaded && event?.error) onError?.(event.error);
  });

  map.on("click", (event) => {
    if (!pickCallback) return;
    const callback = pickCallback;
    pickCallback = null;
    map.getCanvas().classList.remove("is-picking-location");
    onPickStateChange?.(false);
    callback({
      latitude: event.lngLat.lat,
      longitude: event.lngLat.lng,
      source: "map",
    });
  });

  return {
    map,
    setLocation(nextLocation, { move = true } = {}) {
      userMarker.setLngLat([nextLocation.longitude, nextLocation.latitude]);
      if (move) map.flyTo({
        center: [nextLocation.longitude, nextLocation.latitude],
        zoom: 9.2,
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1200,
        essential: false,
      });
    },
    startLocationPick(callback) {
      pickCallback = callback;
      map.getCanvas().classList.add("is-picking-location");
      onPickStateChange?.(true);
    },
    cancelLocationPick() {
      pickCallback = null;
      map.getCanvas().classList.remove("is-picking-location");
      onPickStateChange?.(false);
    },
    setSpots(spots) {
      markers.splice(0).forEach((marker) => marker.remove());
      spots.forEach((spot) => {
        const elevation = Number.isFinite(spot.elevation) ? ` · ${Math.round(spot.elevation)} m` : "";
        const html = `<div class="spot-popup"><span>${escapeHTML(spot.typeLabel)}</span><h4>${escapeHTML(spot.name)}</h4><p>${escapeHTML(formatDistance(spot.distanceKm))}${elevation}</p><strong>Potentiel ${spot.potentialScore}/100</strong></div>`;
        const marker = new globalThis.maplibregl.Marker({ element: markerElement("", spot.color) })
          .setLngLat([spot.longitude, spot.latitude])
          .setPopup(new globalThis.maplibregl.Popup({ offset: 16 }).setHTML(html))
          .addTo(map);
        markers.push(marker);
      });
    },
    resize() { map.resize(); },
    destroy() { window.clearTimeout(loadTimeout); markers.forEach((marker) => marker.remove()); userMarker.remove(); map.remove(); },
  };
}
