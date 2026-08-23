import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, layout, components, responsive] = await Promise.all([
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../js/app.js", import.meta.url), "utf8"),
  readFile(new URL("../css/layout.css", import.meta.url), "utf8"),
  readFile(new URL("../css/components.css", import.meta.url), "utf8"),
  readFile(new URL("../css/responsive.css", import.meta.url), "utf8"),
]);

const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, "all DOM IDs remain unique");

for (const id of [
  "header-location-button",
  "header-moment-button",
  "header-mobile-time",
  "header-map-button",
  "header-ar-button",
  "moment-dialog",
  "location-dialog",
  "map",
  "location-search-form",
  "dialog-locate-button",
  "spot-list",
  "mobile-sky-button",
  "mobile-map-button",
  "mobile-ar-button",
  "ar-three-canvas",
  "ar-controls-toggle",
  "ar-core-indicator",
  "ar-milky-indicator",
  "ar-calibrate-button",
  "ar-night-vision-button",
  "ar-milky-intensity",
  "ar-fov-range",
  "summary-where",
  "summary-when",
  "summary-conditions",
  "summary-next-night",
  "ideal-moon-period",
]) assert(ids.includes(id), `#${id} is part of the persistent architecture`);

const locationDialog = html.slice(html.indexOf('<dialog class="position-dialog map-workspace"'), html.indexOf('<dialog class="ar-dialog"'));
for (const id of ["map", "location-search-form", "dialog-locate-button", "dialog-map-button", "spot-list"]) {
  assert(locationDialog.includes(`id="${id}"`), `the map workspace owns #${id}`);
}
assert(!html.includes('section class="section section--explore"'), "the map is no longer a bottom-page content block");

const arDialog = html.slice(html.indexOf('<dialog class="ar-dialog"'), html.indexOf('<nav class="mobile-command-bar"'));
for (const id of [
  "ar-layer-milky-way",
  "ar-layer-stars",
  "ar-layer-constellations",
  "ar-layer-horizon",
  "ar-layer-labels",
  "ar-visibility-state",
  "ar-time-input",
]) assert(arDialog.includes(`id="${id}"`), `the compact AR workspace owns #${id}`);
assert(arDialog.includes('id="ar-three-canvas"') && arDialog.includes('id="ar-overlay"'), "Three.js and Canvas fallback use separate canvases");
assert(arDialog.includes('id="ar-direction" data-heading-known="false"'), "uncalibrated AR starts with an explicitly relative heading");
assert(arDialog.includes('id="ar-calibration-panel" role="dialog" aria-modal="true"'), "north calibration exposes a focused modal surface");

const momentDialog = html.slice(html.indexOf('<dialog class="moment-dialog"'), html.indexOf('<dialog class="position-dialog map-workspace"'));
for (const id of ["observation-date", "observation-clock-time", "observation-prev-day", "observation-next-day", "back-to-now"]) {
  assert(momentDialog.includes(`id="${id}"`), `the global moment dialog owns #${id}`);
}

assert(/\.site-header\s*\{[\s\S]*?position:\s*fixed;/.test(layout), "the site header is fixed");
assert(components.includes(".position-dialog.map-workspace"), "the large map workspace is styled");
assert(responsive.includes(".mobile-command-bar"), "the mobile command bar has a responsive layout");
assert(responsive.includes("grid-template-columns: repeat(3, 1fr)"), "mobile navigation contains one instance each of Sky, Map and AR");
assert(!html.includes('id="mobile-moment-button"'), "date and time are not duplicated in the mobile bottom bar");
assert(app.includes("openLocationDialog({ startPick: true })"), "map picking opens inside the workspace");
assert(!app.includes('scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })'), "map picking no longer scrolls the page");

console.log("Persistent interface architecture smoke tests passed.");
