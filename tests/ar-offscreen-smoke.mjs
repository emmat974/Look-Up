import assert from "node:assert/strict";
import * as THREE from "../vendor/three.module.min.js";
import { createOffscreenProjector } from "../js/modules/ar/offscreen-indicator.js";
import { isReticleTargetVisible } from "../js/modules/ar/celestial-scene.js";

const camera = new THREE.PerspectiveCamera(50, 9 / 16, .1, 240);
camera.position.set(0, 0, 0);
camera.updateProjectionMatrix();
camera.updateMatrixWorld();
const project = createOffscreenProjector(THREE);

const north = project([0, 0, -100], camera, 360, 640);
assert.equal(north.inView, true, "a centered north target is in view");
assert.equal(north.show, false, "a centered real marker needs no edge arrow");

const east = project([100, 0, 0], camera, 360, 640);
assert.equal(east.show, true, "an east target is guided at the edge");
assert.equal(east.arrow, "→", "the east target points right");
assert.ok(east.x > 180, "the east guide is clamped to the right edge");

const west = project([-100, 0, 0], camera, 360, 640);
assert.equal(west.arrow, "←", "the west target points left");
assert.ok(west.x < 180, "the west guide is clamped to the left edge");

const zenith = project([0, 100, -1], camera, 360, 640);
assert.equal(zenith.arrow, "↑", "the zenith target points up");
assert.ok(zenith.y < 320, "the zenith guide is clamped to the top edge");

const behind = project([0, 0, 100], camera, 360, 640);
assert.equal(behind.show, true, "an antipodal target never silently disappears");
assert.ok(Number.isFinite(behind.x) && Number.isFinite(behind.y), "antipodal placement stays finite");
assert.ok(behind.separation > 179, "antipodal separation is reported honestly");

const behindRight = project([100, 0, 100], camera, 360, 640);
assert.equal(behindRight.arrow, "→", "a target behind-right starts with the shorter right turn");
const behindUp = project([0, 100, 100], camera, 360, 640);
assert.equal(behindUp.arrow, "↑", "a target behind-above starts with the shorter upward turn");

assert.equal(isReticleTargetVisible({ type: "star" }, { labels: true, stars: false }), false, "hidden stars never keep a reticle label");
assert.equal(isReticleTargetVisible({ type: "planet" }, { labels: true, stars: true }), true, "visible planet points may own a reticle label");
assert.equal(isReticleTargetVisible({ type: "core" }, { labels: false, stars: true }), false, "the Names layer controls every reticle label");

console.log("AR offscreen indicator smoke tests passed.");
