import assert from "node:assert/strict";

function eventTarget(extra = {}) {
  const listeners = new Map();
  return {
    ...extra,
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type) { listeners.delete(type); },
    dispatch(type, event = {}) { return listeners.get(type)?.(event); },
  };
}

let resolveMedia;
let requestedConstraints;
const track = { stops: 0, stop() { this.stops += 1; } };
const stream = { getTracks: () => [track] };
const mediaPromise = new Promise((resolve) => { resolveMedia = resolve; });

const video = { srcObject: null, async play() {}, pause() {} };
const canvas = {
  width: 1,
  height: 1,
  getBoundingClientRect: () => ({ width: 320, height: 640 }),
  getContext: () => ({
    setTransform() {}, clearRect() {}, setLineDash() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    arc() {}, fill() {}, fillText() {}, fillRect() {},
  }),
};
const status = { textContent: "", dataset: {} };
const startButton = eventTarget({ disabled: false, hidden: false });
const calibrateButton = eventTarget({ focus() {} });
const setNorthButton = eventTarget({ focus() {} });
const calibrationCancel = eventTarget({ focus() {} });
const calibrationPanel = eventTarget({ hidden: true });
const controls = { hidden: true };
const direction = { textContent: "", dataset: {}, title: "" };
const stage = eventTarget({
  classList: { contains: () => false, remove() {}, toggle() {} },
  getBoundingClientRect: () => ({ top: 0, left: 0, right: 320, bottom: 640, width: 320, height: 640 }),
});
const timeInput = eventTarget({ value: "" });
const nowButton = eventTarget();
const badge = { hidden: true, textContent: "" };
const elements = new Map([
  ["#ar-video", video], ["#ar-overlay", canvas], ["#ar-status", status], ["#ar-start-button", startButton],
  ["#ar-time-input", timeInput], ["#ar-now-button", nowButton], ["#ar-time-travel-badge", badge],
  [".ar-stage", stage], ["#ar-calibrate-button", calibrateButton], ["#ar-set-north-button", setNorthButton],
  ["#ar-calibration-cancel", calibrationCancel], ["#ar-calibration-panel", calibrationPanel],
  ["#ar-controls", controls], ["#ar-direction", direction],
]);
const dialog = eventTarget({
  open: false,
  querySelector: (selector) => elements.get(selector),
  showModal() { this.open = true; },
});

const windowTarget = eventTarget({ orientation: 0 });
globalThis.window = windowTarget;
globalThis.screen = { orientation: { angle: 0 } };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => undefined;
globalThis.DeviceOrientationEvent = class DeviceOrientationEvent {
  static async requestPermission() { return "granted"; }
};
Object.defineProperty(globalThis, "isSecureContext", { value: true, configurable: true });
Object.defineProperty(globalThis, "navigator", {
  value: { mediaDevices: { getUserMedia: (constraints) => {
    requestedConstraints = constraints;
    return mediaPromise;
  } } },
  configurable: true,
});

const { createMilkyWayARController } = await import("../js/modules/milky-way-ar.js");
const controller = createMilkyWayARController({
  dialog,
  getLocation: () => ({ latitude: 0, longitude: 0 }),
  getSelectedMoment: () => ({ dateKey: "2026-08-23", timeKey: "20:00", instant: new Date("2026-08-23T20:00:00Z"), mode: "fixed" }),
});

controller.open();
const pendingStart = startButton.dispatch("click");
dialog.open = false;
dialog.dispatch("close");
resolveMedia(stream);
await pendingStart;

assert.deepEqual(requestedConstraints.video.facingMode, { exact: "environment" }, "AR explicitly requests the rear camera");
assert.equal(track.stops, 1, "camera tracks are stopped if the dialog closes during permission prompts");
assert.equal(video.srcObject, null, "a late permission result is never attached to the closed AR view");
assert.equal(startButton.disabled, false, "closing resets the consent control");

navigator.mediaDevices.getUserMedia = async () => { throw new Error("camera denied"); };
controller.open();
await startButton.dispatch("click");
assert.equal(dialog.open, true, "the AR dialog remains open when the camera is refused");
assert.equal(startButton.hidden, true, "the simplified viewer starts without a camera stream");
assert.match(status.textContent, /Canvas|secours/i, "camera refusal falls back to a usable local viewer");
calibrateButton.dispatch("click");
setNorthButton.dispatch("click");
assert.equal(controller.getDiagnostics().headingKnown, true, "manual Sky Viewer calibration makes the virtual heading explicit");
assert.equal(controller.getDiagnostics().calibrated, true, "manual calibration is reported for the active session");
assert.equal(direction.textContent, "N · 0°", "manual calibration replaces CAP RELATIF with a real session reference");
assert.equal(calibrationPanel.hidden, true, "successful calibration closes its focused panel");
assert.equal(controls.hidden, false, "calibration returns to the controls that opened it");
controller.stop();

const frontTrack = {
  stops: 0,
  stop() { this.stops += 1; },
  getSettings: () => ({ facingMode: "user" }),
};
navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [frontTrack] });
controller.open();
await startButton.dispatch("click");
assert.equal(frontTrack.stops, 1, "a mistakenly returned front camera is rejected instead of mirroring the sky");
assert.equal(video.srcObject, null, "the front camera is never attached behind the astronomical overlay");
controller.stop();

console.log("AR lifecycle smoke tests passed.");
