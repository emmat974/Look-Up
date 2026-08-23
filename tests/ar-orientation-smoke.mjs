import assert from "node:assert/strict";
import * as THREE from "../vendor/three.module.min.js";
import {
  AdaptiveQuaternionFilter,
  createDeviceOrientationTracker,
  createOrientationMath,
  horizontalVector,
  orientationPoseFromSample,
  parseOrientationEvent,
  signedDegrees,
} from "../js/modules/ar/orientation.js";

const EPSILON = 1e-6;

function near(actual, expected, tolerance = EPSILON, message = "values should be close") {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} ≠ ${expected}`);
}

function poseFor(math, alpha, beta = 90, gamma = 0, screen = 0, offset = 0) {
  return math.headingAltitude(math.quaternionFromSample({ alpha, beta, gamma }, screen, offset));
}

const math = createOrientationMath(THREE);
const north = poseFor(math, 0);
const east = poseFor(math, 270);
const west = poseFor(math, 90);
const upward = poseFor(math, 0, 135);

near(north.heading, 0, 1e-5, "portrait north heading");
near(north.altitude, 0, 1e-5, "portrait north altitude");
near(east.heading, 90, 1e-5, "east heading");
near(west.heading, 270, 1e-5, "west heading");
near(upward.altitude, 45, 1e-5, "rear camera points upward when beta is 135°");
near(poseFor(math, 0, 90, 0, 0, 10).heading, 10, 1e-5, "positive north offset increases bearing");

const roundedVector = (values) => values.map((value) => Math.abs(value) < 1e-9 ? 0 : Math.round(value));
assert.deepEqual(roundedVector(horizontalVector(0, 0)), [0, 0, -1], "north maps to -Z");
assert.deepEqual(roundedVector(horizontalVector(0, 90)), [1, 0, 0], "east maps to +X");
assert.deepEqual(roundedVector(horizontalVector(90, 0)), [0, 1, 0], "zenith maps to +Y");

const eastPortrait = math.quaternionFromSample({ alpha: 270, beta: 90, gamma: 0 }, 0);
const eastLandscape = math.quaternionFromSample({ alpha: 270, beta: 90, gamma: 0 }, 90);
const portraitForward = new THREE.Vector3(0, 0, -1).applyQuaternion(eastPortrait);
const landscapeForward = new THREE.Vector3(0, 0, -1).applyQuaternion(eastLandscape);
near(portraitForward.distanceTo(landscapeForward), 0, 1e-6, "screen rotation preserves the optical axis");

for (const fixture of [
  { sample: { alpha: 0, beta: 90, gamma: 0 }, screen: 0, label: "portrait north" },
  { sample: { alpha: 0, beta: 0, gamma: -90 }, screen: 90, label: "landscape east" },
  { sample: { alpha: 217, beta: 63, gamma: -28 }, screen: 270, label: "combined landscape attitude" },
]) {
  const quaternionPose = math.headingAltitude(math.quaternionFromSample(fixture.sample, fixture.screen));
  const purePose = orientationPoseFromSample(fixture.sample, fixture.screen);
  near(signedDegrees(purePose.heading - quaternionPose.heading), 0, 1e-6, `${fixture.label} pure heading`);
  near(purePose.altitude, quaternionPose.altitude, 1e-6, `${fixture.label} pure altitude`);
}
const landscapeFallbackPose = orientationPoseFromSample({ alpha: 0, beta: 0, gamma: -90 }, 90);
near(landscapeFallbackPose.heading, 90, 1e-6, "Canvas landscape fixture points east");
near(landscapeFallbackPose.altitude, 0, 1e-6, "Canvas landscape fixture stays on the horizon");

assert.equal(parseOrientationEvent({ alpha: null, beta: 90, gamma: 0 }), null, "null alpha is not treated as north");
const compass = parseOrientationEvent({ alpha: 13, beta: 90, gamma: 0, webkitCompassHeading: 90 });
assert.equal(compass.source, "compass");
near(compass.alpha, 270, EPSILON, "compass heading overrides alpha");
near(math.headingAltitude(math.quaternionFromSample(compass)).heading, 90, 1e-5, "compass east fixture");

const heading359 = math.quaternionFromSample({ alpha: 1, beta: 90, gamma: 0 });
const heading1 = math.quaternionFromSample({ alpha: 359, beta: 90, gamma: 0 });
near(heading359.angleTo(heading1) * 180 / Math.PI, 2, 1e-5, "359° to 1° follows the short arc");

function convergenceAt(fps) {
  const filter = new AdaptiveQuaternionFilter(THREE);
  const output = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  const target = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -60 * Math.PI / 180);
  filter.reset(identity);
  filter.setTarget(target, 100, true);
  for (let frame = 0; frame < fps; frame += 1) filter.update(output, 1 / fps);
  return output.angleTo(target) * 180 / Math.PI;
}

const convergence30 = convergenceAt(30);
const convergence60 = convergenceAt(60);
const convergence120 = convergenceAt(120);
near(convergence30, convergence60, .08, "SLERP convergence is stable at 30/60 Hz");
near(convergence60, convergence120, .08, "SLERP convergence is stable at 60/120 Hz");

const deadZoneFilter = new AdaptiveQuaternionFilter(THREE);
const deadZoneOutput = new THREE.Quaternion();
deadZoneFilter.reset(new THREE.Quaternion());
deadZoneFilter.setTarget(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -.1 * Math.PI / 180), 100, true);
for (let frame = 0; frame < 120; frame += 1) deadZoneFilter.update(deadZoneOutput, 1 / 60);
near(deadZoneOutput.angleTo(new THREE.Quaternion()), 0, 1e-8, "sub-dead-zone jitter is ignored");

const tracker = createDeviceOrientationTracker(THREE);
const camera = new THREE.PerspectiveCamera();
tracker.ingest({ type: "deviceorientationabsolute", absolute: true, alpha: 270, beta: 90, gamma: 0 }, 0, 100);
tracker.updateCamera(camera, 1 / 60);
near(math.headingAltitude(camera.quaternion).heading, 90, 1e-5, "tracker initially points east");
assert.equal(tracker.headingKnown, true, "an absolute source has a cardinal heading");
assert.equal(tracker.isCalibrated, false, "an absolute source does not pretend it was manually calibrated");
assert.equal(tracker.setNorth().calibrated, true, "north calibration is accepted near the horizon");
assert.equal(tracker.isCalibrated, true, "manual north calibration is exposed explicitly");
for (let frame = 0; frame < 180; frame += 1) tracker.updateCamera(camera, 1 / 60);
const calibratedHeading = math.headingAltitude(camera.quaternion).heading;
assert.ok(calibratedHeading < .5 || calibratedHeading > 359.5, `calibration converges to north, got ${calibratedHeading}`);
near(camera.quaternion.length(), 1, 1e-8, "filtered camera quaternion stays normalized");

const fallbackTracker = createDeviceOrientationTracker(THREE);
const fallbackCamera = new THREE.PerspectiveCamera();
fallbackTracker.ingest({ type: "deviceorientationabsolute", absolute: true, alpha: 270, beta: 90, gamma: 0 }, 0, 100);
fallbackTracker.updateCamera(fallbackCamera, 1 / 60);
const absoluteHeading = math.headingAltitude(fallbackCamera.quaternion).heading;
fallbackTracker.ingest({ type: "deviceorientation", absolute: false, alpha: 0, beta: 90, gamma: 0 }, 0, 1401);
for (let frame = 0; frame < 30; frame += 1) fallbackTracker.updateCamera(fallbackCamera, 1 / 60);
near(math.headingAltitude(fallbackCamera.quaternion).heading, absoluteHeading, .25, "relative fallback is yaw-anchored without a visible jump");
assert.equal(fallbackTracker.source, "relative", "relative data takes over only after the absolute-source hold window");
assert.equal(fallbackTracker.headingKnown, true, "relative fallback preserves a previously known absolute heading");

const relativeTracker = createDeviceOrientationTracker(THREE);
const relativeCamera = new THREE.PerspectiveCamera();
relativeTracker.ingest({ type: "deviceorientation", absolute: false, alpha: 270, beta: 90, gamma: 0 }, 0, 100);
relativeTracker.updateCamera(relativeCamera, 1 / 60);
near(math.headingAltitude(relativeCamera.quaternion).heading, 90, 1e-5, "an initial relative source is not silently forced to north");
assert.equal(relativeTracker.headingKnown, false, "an initial relative source does not claim a cardinal heading");
assert.equal(relativeTracker.setNorth().calibrated, true, "a relative source can be calibrated deliberately");
assert.equal(relativeTracker.headingKnown, true, "north becomes known only after relative calibration");
assert.equal(relativeTracker.isCalibrated, true, "relative calibration state is exposed");

const verticalTracker = createDeviceOrientationTracker(THREE);
verticalTracker.ingest({ type: "deviceorientation", absolute: false, alpha: 20, beta: 180, gamma: 0 }, 0, 100);
assert.deepEqual(verticalTracker.setNorth(), { calibrated: false, reason: "vertical" }, "north calibration is refused near the zenith");
assert.equal(orientationPoseFromSample({ alpha: 20, beta: 180, gamma: 0 }).calibratable, false, "Canvas uses the same vertical calibration guard");

console.log("AR quaternion, calibration and smoothing smoke tests passed.");
