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
const track = { stops: 0, stop() { this.stops += 1; } };
const stream = { getTracks: () => [track] };
const mediaPromise = new Promise((resolve) => { resolveMedia = resolve; });

const video = { srcObject: null, async play() {} };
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
const timeInput = eventTarget({ value: "" });
const nowButton = eventTarget();
const badge = { hidden: true, textContent: "" };
const elements = new Map([
  ["#ar-video", video], ["#ar-overlay", canvas], ["#ar-status", status], ["#ar-start-button", startButton],
  ["#ar-time-input", timeInput], ["#ar-now-button", nowButton], ["#ar-time-travel-badge", badge],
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
  value: { mediaDevices: { getUserMedia: () => mediaPromise } },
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

assert.equal(track.stops, 1, "camera tracks are stopped if the dialog closes during permission prompts");
assert.equal(video.srcObject, null, "a late permission result is never attached to the closed AR view");
assert.equal(startButton.disabled, false, "closing resets the consent control");

console.log("AR lifecycle smoke tests passed.");
