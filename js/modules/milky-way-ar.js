import { galacticCorePosition, galacticPlanePositions } from "./milky-way.js";
import { formatAzimuth, formatDegrees } from "../utils/format.js";

function normalizeAngle(value) {
  return ((value % 360) + 360) % 360;
}

function signedAngle(value) {
  const normalized = normalizeAngle(value);
  return normalized > 180 ? normalized - 360 : normalized;
}

async function requestOrientationPermission() {
  if (typeof DeviceOrientationEvent === "undefined") return "unavailable";
  if (typeof DeviceOrientationEvent.requestPermission === "function") {
    return DeviceOrientationEvent.requestPermission();
  }
  return "granted";
}

export function createMilkyWayARController({
  dialog,
  getLocation,
  getSelectedMoment,
  onMomentChange,
  onBackToNow,
  onError,
} = {}) {
  if (!dialog) return null;
  const video = dialog.querySelector("#ar-video");
  const canvas = dialog.querySelector("#ar-overlay");
  const context = canvas.getContext("2d");
  const status = dialog.querySelector("#ar-status");
  const startButton = dialog.querySelector("#ar-start-button");
  const timeInput = dialog.querySelector("#ar-time-input");
  const nowButton = dialog.querySelector("#ar-now-button");
  const timeTravelBadge = dialog.querySelector("#ar-time-travel-badge");
  let stream = null;
  let frame = 0;
  let orientation = null;
  let orientationTimer = 0;
  let started = false;
  let skyCache = null;
  let sessionGeneration = 0;

  function setStatus(message, state = "info") {
    status.textContent = message;
    status.dataset.state = state;
  }

  function targetDate() {
    const instant = getSelectedMoment?.()?.instant;
    return instant instanceof Date && Number.isFinite(instant.getTime()) ? instant : null;
  }

  function sync(moment = getSelectedMoment?.()) {
    if (!moment) return;
    timeInput.value = `${moment.dateKey}T${moment.timeKey}`;
    if (timeTravelBadge) {
      const travelling = moment.mode !== "live";
      timeTravelBadge.hidden = !travelling;
      timeTravelBadge.textContent = travelling ? "Voyage temporel actif" : "Ciel en direct";
    }
    skyCache = null;
  }

  function skyAt(date, location) {
    const key = `${date.getTime()}:${location.latitude.toFixed(5)}:${location.longitude.toFixed(5)}`;
    if (skyCache?.key === key) return skyCache;
    skyCache = {
      key,
      core: galacticCorePosition(date, location),
      plane: galacticPlanePositions(date, location, 8),
    };
    return skyCache;
  }

  function onOrientation(event) {
    const compass = Number(event.webkitCompassHeading);
    const alpha = Number(event.alpha);
    const hasCompass = Number.isFinite(compass);
    const isAbsolute = event.absolute === true || event.type === "deviceorientationabsolute" || hasCompass;
    if (!isAbsolute || (!hasCompass && !Number.isFinite(alpha))) return;
    const screenAngle = Number(screen.orientation?.angle ?? window.orientation ?? 0) || 0;
    const heading = hasCompass ? compass : normalizeAngle(360 - alpha + screenAngle);
    const beta = Number(event.beta);
    orientation = {
      heading,
      centerAltitude: Number.isFinite(beta) ? 90 - beta : 0,
    };
    globalThis.clearTimeout(orientationTimer);
    setStatus("Orientation absolue active · superposition calculée localement", "ready");
  }

  function resizeCanvas() {
    const rectangle = canvas.getBoundingClientRect();
    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rectangle.width * ratio));
    const height = Math.max(1, Math.round(rectangle.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { width: rectangle.width, height: rectangle.height };
  }

  function project(position, width, height) {
    if (!orientation) return null;
    const horizontalFov = 68;
    const verticalFov = horizontalFov * height / Math.max(width, 1);
    const deltaAzimuth = signedAngle(position.azimuth - orientation.heading);
    const deltaAltitude = position.altitude - orientation.centerAltitude;
    return {
      x: width / 2 + (deltaAzimuth / horizontalFov) * width,
      y: height / 2 - (deltaAltitude / verticalFov) * height,
      visible: Math.abs(deltaAzimuth) < horizontalFov * .65 && Math.abs(deltaAltitude) < verticalFov * .65,
    };
  }

  function draw() {
    const { width, height } = resizeCanvas();
    context.clearRect(0, 0, width, height);
    if (orientation && started) {
      const date = targetDate();
      const location = getLocation();
      if (!date || !location) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const { core, plane } = skyAt(date, location);
      context.lineWidth = 1.4;
      context.strokeStyle = "rgba(193, 214, 255, .72)";
      context.setLineDash([7, 7]);
      context.beginPath();
      let previous = null;
      for (const position of [...plane, plane[0]]) {
        const point = project(position, width, height);
        if (point?.visible && previous?.visible && Math.hypot(point.x - previous.x, point.y - previous.y) < width * .35) {
          context.moveTo(previous.x, previous.y);
          context.lineTo(point.x, point.y);
        }
        previous = point;
      }
      context.stroke();
      context.setLineDash([]);
      const point = project(core, width, height);
      if (point?.visible) {
        context.strokeStyle = "#f4f2ec";
        context.fillStyle = "#f4f2ec";
        context.lineWidth = 1.5;
        context.beginPath();
        context.arc(point.x, point.y, 15, 0, Math.PI * 2);
        context.stroke();
        context.beginPath();
        context.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
        context.fill();
        context.font = "600 12px Inter, system-ui, sans-serif";
        context.fillText("CENTRE GALACTIQUE", point.x + 24, point.y - 3);
        context.font = "10px Inter, system-ui, sans-serif";
        context.fillStyle = "rgba(244,242,236,.72)";
        context.fillText(`${formatDegrees(core.altitude)} · ${formatAzimuth(core.azimuth)}`, point.x + 24, point.y + 14);
      } else {
        const direction = signedAngle(core.azimuth - orientation.heading);
        context.fillStyle = "rgba(7,10,17,.72)";
        context.fillRect(16, height - 58, width - 32, 42);
        context.fillStyle = "#f4f2ec";
        context.font = "600 11px Inter, system-ui, sans-serif";
        const hint = core.altitude < 0
          ? `Centre galactique sous l’horizon (${formatDegrees(core.altitude)})`
          : `Tournez-vous vers ${direction > 0 ? "la droite" : "la gauche"} · ${formatAzimuth(core.azimuth)}`;
        context.fillText(hint, 28, height - 32);
      }
    }
    frame = requestAnimationFrame(draw);
  }

  function removeOrientationListeners() {
    window.removeEventListener("deviceorientationabsolute", onOrientation, true);
    window.removeEventListener("deviceorientation", onOrientation, true);
  }

  function stop() {
    sessionGeneration += 1;
    started = false;
    orientation = null;
    skyCache = null;
    globalThis.clearTimeout(orientationTimer);
    cancelAnimationFrame(frame);
    removeOrientationListeners();
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    startButton.disabled = false;
    startButton.hidden = false;
    setStatus("La caméra et l’orientation restent désactivées jusqu’à votre accord.");
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.isSecureContext) {
      setStatus("Ce mode nécessite un téléphone compatible et une connexion HTTPS.", "error");
      return;
    }
    const generation = ++sessionGeneration;
    let acquiredMedia = null;
    startButton.disabled = true;
    setStatus("Demande d’accès à la caméra et à l’orientation…");
    try {
      const [orientationResult, mediaResult] = await Promise.allSettled([
        requestOrientationPermission(),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }),
      ]);
      const media = mediaResult.status === "fulfilled" ? mediaResult.value : null;
      acquiredMedia = media;
      if (generation !== sessionGeneration || !dialog.open) {
        media?.getTracks().forEach((track) => track.stop());
        return;
      }
      if (orientationResult.status !== "fulfilled" || orientationResult.value !== "granted") {
        media?.getTracks().forEach((track) => track.stop());
        throw new Error("L’orientation absolue n’est pas disponible ou son accès a été refusé.");
      }
      if (!media) throw new Error("L’accès à la caméra a été refusé ou la caméra est indisponible.");
      stream = media;
      video.srcObject = stream;
      await video.play();
      if (generation !== sessionGeneration || !dialog.open) {
        media.getTracks().forEach((track) => track.stop());
        if (stream === media) stream = null;
        if (video.srcObject === media) video.srcObject = null;
        return;
      }
      started = true;
      startButton.hidden = true;
      window.addEventListener("deviceorientationabsolute", onOrientation, true);
      window.addEventListener("deviceorientation", onOrientation, true);
      orientationTimer = globalThis.setTimeout(() => {
        if (generation === sessionGeneration && dialog.open && !orientation) setStatus("Orientation absolue indisponible : la caméra reste visible, sans superposition arbitraire.", "error");
      }, 1800);
      cancelAnimationFrame(frame);
      draw();
    } catch (error) {
      acquiredMedia?.getTracks().forEach((track) => track.stop());
      if (stream === acquiredMedia) stream = null;
      if (video.srcObject === acquiredMedia) video.srcObject = null;
      if (generation !== sessionGeneration || !dialog.open) return;
      startButton.disabled = false;
      setStatus(error.message || "Impossible d’activer le mode caméra.", "error");
      onError?.(error);
    }
  }

  function open() {
    stop();
    sync();
    if (dialog.showModal) dialog.showModal();
  }

  startButton.addEventListener("click", start);
  timeInput.addEventListener("change", () => {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(timeInput.value);
    if (match) onMomentChange?.({ dateKey: match[1], timeKey: match[2] });
  });
  nowButton.addEventListener("click", () => onBackToNow?.());
  dialog.addEventListener("close", stop);
  dialog.addEventListener("cancel", stop);

  return { open, stop, sync };
}
