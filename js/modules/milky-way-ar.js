import { formatAzimuth, formatDate, formatDegrees, formatTime } from "../utils/format.js";
import { buildCelestialModel } from "./ar/celestial-model.js";
import { createCelestialScene } from "./ar/celestial-scene.js";
import { createOffscreenProjector } from "./ar/offscreen-indicator.js";
import {
  createDeviceOrientationTracker,
  horizontalVector,
  normalizeDegrees,
  normalizeScreenAngle,
  orientationPoseFromSample,
  parseOrientationEvent,
  signedDegrees,
} from "./ar/orientation.js";
import { galacticCorePosition, galacticPlanePositions } from "./milky-way.js";

const THREE_MODULE_URL = new URL("../../vendor/three.module.min.js", import.meta.url);
const DEG2RAD = Math.PI / 180;

function screenAngle() {
  return normalizeScreenAngle(globalThis.screen?.orientation?.angle ?? globalThis.window?.orientation ?? 0);
}

async function requestOrientationPermission() {
  if (typeof globalThis.DeviceOrientationEvent === "undefined") return "unavailable";
  if (typeof globalThis.DeviceOrientationEvent.requestPermission === "function") {
    return globalThis.DeviceOrientationEvent.requestPermission();
  }
  return "granted";
}

function cardinalDirection(heading) {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(normalizeDegrees(heading) / 45) % 8];
}

function roundedHeading(heading) {
  return Math.round(normalizeDegrees(heading)) % 360;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function validDate(getSelectedMoment) {
  const instant = getSelectedMoment?.()?.instant;
  return instant instanceof Date && Number.isFinite(instant.getTime()) ? instant : null;
}

function setHidden(element, hidden) {
  if (element) element.hidden = hidden;
}

export function createMilkyWayARController({
  dialog,
  getLocation,
  getSelectedMoment,
  getStars = () => [],
  getConstellations = () => [],
  getPlanets = () => [],
  getMilkyWayPlan = () => null,
  getMilkyWayReality = () => null,
  getTimeZone = () => undefined,
  onMomentChange,
  onBackToNow,
  onError,
} = {}) {
  if (!dialog) return null;
  const stage = dialog.querySelector(".ar-stage");
  const header = dialog.querySelector(".ar-header");
  const video = dialog.querySelector("#ar-video");
  const threeCanvas = dialog.querySelector("#ar-three-canvas");
  const fallbackCanvas = dialog.querySelector("#ar-overlay");
  const status = dialog.querySelector("#ar-status");
  const consent = dialog.querySelector(".ar-consent");
  const startButton = dialog.querySelector("#ar-start-button");
  const timeInput = dialog.querySelector("#ar-time-input");
  const nowButton = dialog.querySelector("#ar-now-button");
  const timeTravelBadge = dialog.querySelector("#ar-time-travel-badge");
  const contextLabel = dialog.querySelector("#ar-context-label");
  const directionLabel = dialog.querySelector("#ar-direction");
  const reticleTarget = dialog.querySelector("#ar-target-label");
  const coreAltitude = dialog.querySelector("#ar-core-altitude");
  const coreAzimuth = dialog.querySelector("#ar-core-azimuth");
  const coreBest = dialog.querySelector("#ar-core-best");
  const coreState = dialog.querySelector("#ar-core-state");
  const visibilityState = dialog.querySelector("#ar-visibility-state");
  const visibilityDetail = dialog.querySelector("#ar-visibility-detail");
  const visibilityNote = dialog.querySelector(".ar-visibility-note");
  const coreCard = dialog.querySelector(".ar-core-card");
  const timeTravel = dialog.querySelector(".ar-time-travel");
  const renderBadge = dialog.querySelector("#ar-render-badge");
  const coreIndicator = dialog.querySelector("#ar-core-indicator");
  const milkyIndicator = dialog.querySelector("#ar-milky-indicator");
  const controlsToggle = dialog.querySelector("#ar-controls-toggle");
  const controls = dialog.querySelector("#ar-controls");
  const calibrateButton = dialog.querySelector("#ar-calibrate-button");
  const calibrationPanel = dialog.querySelector("#ar-calibration-panel");
  const setNorthButton = dialog.querySelector("#ar-set-north-button");
  const calibrationCancel = dialog.querySelector("#ar-calibration-cancel");
  const nightVisionButton = dialog.querySelector("#ar-night-vision-button");
  const exitButton = dialog.querySelector("#ar-exit-button");
  const milkyIntensity = dialog.querySelector("#ar-milky-intensity");
  const fovRange = dialog.querySelector("#ar-fov-range");
  const layerInputs = {
    milkyWay: dialog.querySelector("#ar-layer-milky-way"),
    stars: dialog.querySelector("#ar-layer-stars"),
    constellations: dialog.querySelector("#ar-layer-constellations"),
    horizon: dialog.querySelector("#ar-layer-horizon"),
    labels: dialog.querySelector("#ar-layer-labels"),
  };

  let stream = null;
  let cameraTrack = null;
  let cameraMuted = false;
  let cameraNotice = "";
  let frame = 0;
  let orientationTimer = 0;
  let started = false;
  let renderMode = "idle";
  let sessionGeneration = 0;
  let sceneController = null;
  let orientationTracker = null;
  let offscreenProjector = null;
  let fallbackContext = null;
  let fallbackOrientation = null;
  let fallbackNorthOffset = 0;
  let fallbackHeadingKnown = false;
  let fallbackUserCalibrated = false;
  let fallbackRelativeAnchor = 0;
  let fallbackRelativeAnchorKnown = false;
  let fallbackSource = "none";
  let fallbackSourceRank = 0;
  let fallbackLastHighRankTime = 0;
  let fallbackSkyCache = null;
  let lastSkySignature = "";
  let modelDirty = true;
  let lastFrameTime = 0;
  let lastHudTime = 0;
  let needsResize = true;
  let sensorPermission = false;
  let receivedOrientation = false;
  let sensorTimedOut = false;
  let nightVision = false;
  let manualHeading = 0;
  let manualAltitude = 18;
  let manualHeadingKnown = false;
  let pointerId = null;
  let pointerX = 0;
  let pointerY = 0;
  let manualYaw = null;
  let manualPitch = null;
  let manualYAxis = null;
  let manualXAxis = null;
  let calibrationTrigger = null;

  function setStatus(message, state = "info") {
    if (!status) return;
    if (status.textContent === message && status.dataset.state === state) return;
    status.textContent = message;
    status.dataset.state = state;
  }

  function refreshSessionStatus() {
    if (!started) return;
    const renderPrefix = renderMode === "canvas" ? "Canvas secours · " : "";
    const cameraPart = cameraMuted
      ? "caméra suspendue · Sky Viewer"
      : cameraIsActive()
        ? "caméra arrière active"
        : cameraNotice
          ? `Sky Viewer · ${cameraNotice}`
          : "Sky Viewer";
    const source = orientationTracker?.source || fallbackOrientation?.source;
    const accuracy = orientationTracker?.compassAccuracy;
    let orientationPart;
    if (!sensorPermission) {
      orientationPart = manualHeadingKnown
        ? "exploration tactile · nord défini pour la session"
        : "exploration tactile · nord non calibré";
    } else if (sensorTimedOut) {
      orientationPart = "capteur indisponible · exploration tactile";
    } else if (!receivedOrientation) {
      orientationPart = "en attente de l’orientation";
    } else if (source === "compass" || source === "absolute") {
      orientationPart = Number.isFinite(accuracy) && accuracy > 25
        ? "orientation absolue · précision faible"
        : "orientation absolue active";
    } else if (activeHeadingKnown()) {
      orientationPart = "orientation relative ancrée";
    } else {
      orientationPart = "orientation relative · calibrez le nord";
    }
    setStatus(`${renderPrefix}${cameraPart} · ${orientationPart}.`, "ready");
  }

  function setRenderBadge(label, mode = "three") {
    if (!renderBadge) return;
    renderBadge.textContent = label;
    renderBadge.dataset.mode = mode;
  }

  function targetDate() {
    return validDate(getSelectedMoment);
  }

  function sync(moment = getSelectedMoment?.()) {
    if (!moment) return;
    if (timeInput) timeInput.value = `${moment.dateKey}T${moment.timeKey}`;
    if (timeTravelBadge) {
      const travelling = moment.mode !== "live";
      timeTravelBadge.hidden = !travelling;
      timeTravelBadge.textContent = travelling ? "TIME TRAVEL" : "Ciel en direct";
    }
    const location = getLocation?.();
    if (contextLabel) {
      const localDate = formatDate(moment.instant, getTimeZone?.(), { weekday: undefined, year: "numeric", month: "short" }).replace(".", "");
      contextLabel.textContent = `${location?.label || "Lieu sélectionné"} · ${localDate} · ${moment.timeKey}`;
    }
    const signature = [
      moment.instant?.getTime?.() || "invalid",
      location?.latitude,
      location?.longitude,
      getStars?.()?.length || 0,
      getConstellations?.()?.length || 0,
      getPlanets?.()?.length || 0,
    ].join(":");
    if (signature !== lastSkySignature) {
      lastSkySignature = signature;
      fallbackSkyCache = null;
      modelDirty = true;
    }
    updateRealityUI();
  }

  function updateRealityUI() {
    const reality = getMilkyWayReality?.();
    const plan = getMilkyWayPlan?.();
    const date = plan?.bestWindow?.peak?.date || plan?.bestAstronomical?.date || null;
    if (coreBest) coreBest.textContent = date ? formatTime(date, getTimeZone?.()) : "—";
    if (coreState) coreState.textContent = reality?.state || plan?.state || "Indisponible";
    if (visibilityState) visibilityState.textContent = `Visibilité réelle estimée · ${reality?.state || "état inconnu"}`;
    if (visibilityDetail) visibilityDetail.textContent = reality?.reason
      || "La surimpression indique une direction, pas la luminosité réellement visible à l’œil nu.";
  }

  function updateCoreUI(core) {
    if (!core) return;
    if (coreAltitude) coreAltitude.textContent = formatDegrees(core.altitude);
    if (coreAzimuth) coreAzimuth.textContent = formatAzimuth(core.azimuth);
    updateRealityUI();
  }

  function fallbackSkyAt(date, location) {
    const key = `${date.getTime()}:${Number(location.latitude).toFixed(5)}:${Number(location.longitude).toFixed(5)}`;
    if (fallbackSkyCache?.key === key) return fallbackSkyCache;
    fallbackSkyCache = {
      key,
      core: galacticCorePosition(date, location),
      plane: galacticPlanePositions(date, location, 6),
    };
    updateCoreUI(fallbackSkyCache.core);
    return fallbackSkyCache;
  }

  function resizeFallback() {
    if (!fallbackCanvas || !fallbackContext) return { width: 1, height: 1 };
    const rectangle = fallbackCanvas.getBoundingClientRect();
    const ratio = Math.min(1.5, globalThis.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rectangle.width * ratio));
    const height = Math.max(1, Math.round(rectangle.height * ratio));
    if (fallbackCanvas.width !== width || fallbackCanvas.height !== height) {
      fallbackCanvas.width = width;
      fallbackCanvas.height = height;
    }
    fallbackContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { width: rectangle.width, height: rectangle.height };
  }

  function activeFallbackPose() {
    return fallbackOrientation || { heading: manualHeading, altitude: manualAltitude };
  }

  function activeHeadingKnown() {
    if (renderMode === "three" && orientationTracker?.hasOrientation) return orientationTracker.headingKnown;
    if (fallbackOrientation) return fallbackHeadingKnown;
    return manualHeadingKnown;
  }

  function updateHeadingPresentation(pose) {
    const known = activeHeadingKnown();
    sceneController?.setHeadingKnown(known);
    if (!directionLabel) return known;
    const label = known && pose
      ? `${cardinalDirection(pose.heading)} · ${roundedHeading(pose.heading)}°`
      : "CAP RELATIF";
    const title = known ? "Cap astronomique visé" : "Définissez le nord pour obtenir un cap cardinal";
    if (directionLabel.dataset.headingKnown !== String(known)) directionLabel.dataset.headingKnown = String(known);
    if (directionLabel.textContent !== label) directionLabel.textContent = label;
    if (directionLabel.title !== title) directionLabel.title = title;
    return known;
  }

  function stageRelativeRectangle(element) {
    if (!element || element.hidden || !stage?.getBoundingClientRect || !element.getBoundingClientRect) return null;
    const stageRectangle = stage.getBoundingClientRect();
    const rectangle = element.getBoundingClientRect();
    if (!rectangle.width || !rectangle.height) return null;
    return {
      left: rectangle.left - stageRectangle.left,
      right: rectangle.right - stageRectangle.left,
      top: rectangle.top - stageRectangle.top,
      bottom: rectangle.bottom - stageRectangle.top,
    };
  }

  function fallbackGuideTop(height) {
    const travelRectangle = stageRelativeRectangle(timeTravel);
    const bottomBoundary = travelRectangle?.top ?? height - 104;
    const headerRectangle = stageRelativeRectangle(header);
    const minimumTop = (headerRectangle?.bottom || 52) + 8;
    let guideTop = bottomBoundary - 58;
    [
      stageRelativeRectangle(visibilityNote),
      consent?.classList?.contains?.("is-compact") ? stageRelativeRectangle(consent) : null,
      stageRelativeRectangle(coreCard),
    ].filter(Boolean).sort((first, second) => second.top - first.top).forEach((obstacle) => {
      if (guideTop < obstacle.bottom + 7 && guideTop + 48 > obstacle.top - 7) {
        guideTop = obstacle.top - 55;
      }
    });
    return clamp(guideTop, minimumTop, Math.max(minimumTop, bottomBoundary - 58));
  }

  function projectFallback(position, width, height) {
    const pose = activeFallbackPose();
    const viewportAspect = width / Math.max(height, 1);
    const sourceAspect = video?.videoWidth > 0 && video?.videoHeight > 0
      ? video.videoWidth / video.videoHeight
      : 4 / 3;
    const sourceHorizontal = (Number(fovRange?.value) || 66) * DEG2RAD;
    const sourceVertical = 2 * Math.atan(Math.tan(sourceHorizontal / 2) / sourceAspect);
    const verticalFov = viewportAspect < sourceAspect
      ? sourceVertical
      : 2 * Math.atan(Math.tan(sourceHorizontal / 2) / viewportAspect);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * viewportAspect);
    const target = horizontalVector(position.altitude, position.azimuth);
    const forward = horizontalVector(pose.altitude, pose.heading);
    const headingRadians = pose.heading * DEG2RAD;
    const right = [Math.cos(headingRadians), 0, Math.sin(headingRadians)];
    const up = [
      right[1] * forward[2] - right[2] * forward[1],
      right[2] * forward[0] - right[0] * forward[2],
      right[0] * forward[1] - right[1] * forward[0],
    ];
    const dot = (first, second) => first.reduce((sum, value, index) => sum + value * second[index], 0);
    const depth = dot(target, forward);
    const normalizedX = depth > 1e-4 ? dot(target, right) / (depth * Math.tan(horizontalFov / 2)) : 0;
    const normalizedY = depth > 1e-4 ? dot(target, up) / (depth * Math.tan(verticalFov / 2)) : 0;
    return {
      x: width / 2 + normalizedX * width / 2,
      y: height / 2 - normalizedY * height / 2,
      visible: depth > 0 && Math.abs(normalizedX) <= 1 && Math.abs(normalizedY) <= 1,
    };
  }

  function drawFallback() {
    if (!fallbackContext) return;
    const { width, height } = resizeFallback();
    fallbackContext.clearRect(0, 0, width, height);
    const date = targetDate();
    const location = getLocation?.();
    if (!date || !location) return;
    const { core, plane } = fallbackSkyAt(date, location);
    const projected = [...plane, plane[0]].map((point) => ({ point, screen: projectFallback(point, width, height) }));
    const milkyWayIntensityValue = clamp((Number(milkyIntensity?.value) || 0) / 100, 0, 1);
    if (layerInputs.milkyWay?.checked !== false && milkyWayIntensityValue > 0) {
      [24, 10, 2].forEach((lineWidth, index) => {
        fallbackContext.lineWidth = lineWidth;
        const opacity = (nightVision ? [.055, .09, .38] : [.045, .075, .42])[index] * milkyWayIntensityValue;
        fallbackContext.strokeStyle = nightVision
          ? `rgba(160, 34, 25, ${opacity})`
          : `rgba(167, 192, 255, ${opacity})`;
        fallbackContext.setLineDash(index === 2 ? [7, 7] : []);
        fallbackContext.beginPath();
        projected.forEach(({ point: skyPoint, screen }, pointIndex) => {
          const previous = projected[pointIndex - 1];
          if (skyPoint.altitude >= 0 && previous?.point.altitude >= 0 && screen?.visible && previous.screen?.visible
            && Math.hypot(screen.x - previous.screen.x, screen.y - previous.screen.y) < width * .4) {
            fallbackContext.moveTo(previous.screen.x, previous.screen.y);
            fallbackContext.lineTo(screen.x, screen.y);
          }
        });
        fallbackContext.stroke();
      });
    }
    fallbackContext.setLineDash([]);
    const point = projectFallback(core, width, height);
    const headingKnown = activeHeadingKnown();
    if (core.altitude >= 0 && point.visible) {
      fallbackContext.strokeStyle = nightVision ? "#9e332c" : "#f4f2ec";
      fallbackContext.fillStyle = nightVision ? "#a53a30" : "#f4f2ec";
      fallbackContext.lineWidth = 1.5;
      fallbackContext.beginPath();
      fallbackContext.arc(point.x, point.y, 15, 0, Math.PI * 2);
      fallbackContext.stroke();
      fallbackContext.beginPath();
      fallbackContext.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
      fallbackContext.fill();
      if (layerInputs.labels?.checked !== false) {
        fallbackContext.font = "600 12px Inter, system-ui, sans-serif";
        fallbackContext.fillText("GALACTIC CORE", point.x + 24, point.y - 3);
      }
    } else if (headingKnown) {
      const turn = signedDegrees(core.azimuth - activeFallbackPose().heading);
      const guideTop = fallbackGuideTop(height);
      fallbackContext.fillStyle = "rgba(4,7,12,.76)";
      fallbackContext.fillRect(16, guideTop, width - 32, 48);
      fallbackContext.fillStyle = nightVision ? "#a84439" : "#f4f2ec";
      fallbackContext.font = "600 11px Inter, system-ui, sans-serif";
      const hint = core.altitude < 0
        ? `Galactic Core sous l’horizon (${formatDegrees(core.altitude)})`
        : `${turn > 0 ? "→" : "←"} Galactic Core · ${Math.round(Math.abs(turn))}°`;
      fallbackContext.fillText(hint, 28, guideTop + 29, Math.max(1, width - 56));
    }
    const pose = activeFallbackPose();
    updateHeadingPresentation(pose);
  }

  function boxesIntersect(first, second, gap = 7) {
    return first.left < second.right + gap
      && first.right > second.left - gap
      && first.top < second.bottom + gap
      && first.bottom > second.top - gap;
  }

  function showIndicator(element, placement, label, width, height, occupied = []) {
    if (!element) return;
    element.hidden = !placement?.show;
    if (!placement?.show) return null;
    element.textContent = `${placement.arrow} ${label}`;
    element.style.opacity = String(placement.opacity);
    const itemWidth = element.offsetWidth || Math.min(220, Math.max(92, element.textContent.length * 4.8 + 24));
    const itemHeight = element.offsetHeight || 28;
    const halfWidth = itemWidth / 2;
    const halfHeight = itemHeight / 2;
    const headerRectangle = stageRelativeRectangle(header);
    const travelRectangle = stageRelativeRectangle(timeTravel);
    const minimumX = halfWidth + 10;
    const maximumX = Math.max(minimumX, width - halfWidth - 10);
    const minimumY = Math.max(halfHeight + 10, (headerRectangle?.bottom || 52) + halfHeight + 8);
    const maximumY = Math.max(minimumY, (travelRectangle?.top || height - 96) - halfHeight - 10);
    const obstacles = [
      stageRelativeRectangle(coreCard),
      stageRelativeRectangle(visibilityNote),
      consent?.classList?.contains?.("is-compact") ? stageRelativeRectangle(consent) : null,
      stageRelativeRectangle(controls),
      stageRelativeRectangle(calibrationPanel),
      ...occupied,
    ].filter(Boolean);
    const position = {
      x: clamp(placement.x, minimumX, maximumX),
      y: clamp(placement.y, minimumY, maximumY),
    };
    const boxAt = ({ x, y }) => ({
      left: x - halfWidth,
      right: x + halfWidth,
      top: y - halfHeight,
      bottom: y + halfHeight,
    });
    const candidates = [position];
    obstacles.forEach((obstacle) => {
      candidates.push(
        { x: position.x, y: obstacle.top - halfHeight - 9 },
        { x: position.x, y: obstacle.bottom + halfHeight + 9 },
        { x: obstacle.left - halfWidth - 9, y: position.y },
        { x: obstacle.right + halfWidth + 9, y: position.y },
      );
    });
    let best = position;
    let bestScore = Infinity;
    candidates.forEach((candidate) => {
      const bounded = {
        x: clamp(candidate.x, minimumX, maximumX),
        y: clamp(candidate.y, minimumY, maximumY),
      };
      const box = boxAt(bounded);
      const collisions = obstacles.reduce((count, obstacle) => count + Number(boxesIntersect(box, obstacle)), 0);
      const distance = Math.hypot(bounded.x - placement.x, bounded.y - placement.y);
      const score = collisions * 100000 + distance;
      if (score < bestScore) {
        best = bounded;
        bestScore = score;
      }
    });
    element.style.transform = `translate3d(${Math.round(best.x)}px, ${Math.round(best.y)}px, 0) translate(-50%, -50%)`;
    return boxAt(best);
  }

  function updateThreeHud(width, height) {
    if (!sceneController || !offscreenProjector) return;
    const headingKnown = activeHeadingKnown();
    sceneController.setHeadingKnown(headingKnown);
    const target = headingKnown ? sceneController.reticleTarget() : null;
    if (reticleTarget) {
      reticleTarget.hidden = !target;
      reticleTarget.textContent = target?.name || "";
    }
    if (!headingKnown) {
      showIndicator(coreIndicator, null, "", width, height);
      showIndicator(milkyIndicator, null, "", width, height);
      return;
    }
    const corePosition = sceneController.corePosition;
    let corePlacement = corePosition
      ? offscreenProjector(corePosition, sceneController.camera, width, height)
      : null;
    const core = sceneController.model?.core;
    if (core?.altitude < 0 && corePlacement && !corePlacement.show) {
      corePlacement = { ...corePlacement, show: true, opacity: 1, x: width / 2, y: Math.max(72, height - 128), arrow: "↓" };
    }
    const coreLabel = core?.altitude < 0
      ? `GALACTIC CORE · sous l’horizon ${formatDegrees(core.altitude)}`
      : `GALACTIC CORE · ${Math.round(corePlacement?.separation || 0)}°`;
    const occupied = [];
    const coreBox = showIndicator(coreIndicator, corePlacement, coreLabel, width, height, occupied);
    if (coreBox) occupied.push(coreBox);
    const milkyTarget = sceneController.layerState.milkyWay ? sceneController.nearestMilkyWayDirection() : null;
    const milkyPlacement = milkyTarget
      ? offscreenProjector(milkyTarget.position, sceneController.camera, width, height)
      : null;
    showIndicator(
      milkyIndicator,
      milkyPlacement,
      `VOIE LACTÉE · ${Math.round(milkyTarget?.separation || 0)}°`,
      width,
      height,
      occupied,
    );
  }

  function setManualCamera() {
    if (!sceneController || !manualYaw) return;
    manualYaw.setFromAxisAngle(manualYAxis, -manualHeading * DEG2RAD);
    manualPitch.setFromAxisAngle(manualXAxis, manualAltitude * DEG2RAD);
    sceneController.camera.quaternion.copy(manualYaw).multiply(manualPitch).normalize();
  }

  function ensureModel() {
    if (!sceneController || !modelDirty) return;
    const date = targetDate();
    const location = getLocation?.();
    if (!date || !location) return;
    try {
      const model = buildCelestialModel({
        date,
        location,
        stars: getStars?.() || [],
        constellations: getConstellations?.() || [],
        planets: getPlanets?.() || [],
      });
      sceneController.updateModel(model);
      updateCoreUI(model.core);
      modelDirty = false;
    } catch (error) {
      switchToCanvas(`Rendu 3D indisponible : ${error.message}`);
      onError?.(error);
    }
  }

  function animate(timestamp = 0) {
    if (!started || !dialog.open || globalThis.document?.hidden) return;
    const deltaSeconds = lastFrameTime ? (timestamp - lastFrameTime) / 1000 : 1 / 60;
    lastFrameTime = timestamp;
    if (renderMode === "three" && sceneController) {
      ensureModel();
      if (renderMode !== "three") {
        drawFallback();
        frame = globalThis.requestAnimationFrame(animate);
        return;
      }
      if (needsResize) {
        sceneController.setFov(Number(fovRange?.value) || 66);
        sceneController.resize({ videoWidth: video?.videoWidth, videoHeight: video?.videoHeight });
        needsResize = false;
      }
      let pose = null;
      if (orientationTracker?.hasOrientation) pose = orientationTracker.updateCamera(sceneController.camera, deltaSeconds);
      else {
        setManualCamera();
        pose = { heading: manualHeading, altitude: manualAltitude };
      }
      try {
        sceneController.render();
      } catch (error) {
        switchToCanvas("Le rendu WebGL a échoué · mode Canvas de secours actif.");
        onError?.(error);
      }
      if (renderMode !== "three") {
        drawFallback();
        frame = globalThis.requestAnimationFrame(animate);
        return;
      }
      if (timestamp - lastHudTime > 90) {
        const rectangle = threeCanvas.getBoundingClientRect();
        updateHeadingPresentation(pose);
        updateThreeHud(rectangle.width, rectangle.height);
        lastHudTime = timestamp;
      }
    } else if (renderMode === "canvas") {
      drawFallback();
    }
    frame = globalThis.requestAnimationFrame(animate);
  }

  function switchToCanvas(message = "Mode Canvas de secours actif.") {
    renderMode = "canvas";
    setHidden(threeCanvas, true);
    setHidden(fallbackCanvas, false);
    setHidden(coreIndicator, true);
    setHidden(milkyIndicator, true);
    setHidden(reticleTarget, true);
    setFallbackControlState(true);
    if (!fallbackContext && fallbackCanvas?.getContext) fallbackContext = fallbackCanvas.getContext("2d");
    setRenderBadge("CANVAS SECOURS", "fallback");
    setStatus(message, fallbackContext ? "ready" : "error");
    modelDirty = true;
  }

  function setFallbackControlState(active) {
    ["stars", "constellations", "horizon"].forEach((layer) => {
      const input = layerInputs[layer];
      if (!input) return;
      input.disabled = Boolean(active);
      const label = input.closest?.("label");
      if (label) {
        label.dataset.unavailable = String(Boolean(active));
        label.title = active ? "Calque disponible dans le rendu Three.js" : "";
      }
    });
  }

  async function initializeThree(generation) {
    if (!threeCanvas?.getContext) return false;
    let context = null;
    try {
      context = threeCanvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        depth: true,
        stencil: false,
        premultipliedAlpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      return false;
    }
    if (!context) return false;
    const THREE = await import(THREE_MODULE_URL.href);
    if (generation !== sessionGeneration || !dialog.open) return false;
    sceneController = createCelestialScene(THREE, {
      canvas: threeCanvas,
      context,
      onContextLost: () => switchToCanvas("Le contexte WebGL a été perdu · mode Canvas actif."),
    });
    orientationTracker = createDeviceOrientationTracker(THREE);
    offscreenProjector = createOffscreenProjector(THREE);
    manualYaw = new THREE.Quaternion();
    manualPitch = new THREE.Quaternion();
    manualYAxis = new THREE.Vector3(0, 1, 0);
    manualXAxis = new THREE.Vector3(1, 0, 0);
    renderMode = "three";
    setFallbackControlState(false);
    setHidden(threeCanvas, false);
    setHidden(fallbackCanvas, true);
    setRenderBadge(`THREE.JS r${THREE.REVISION}`, "three");
    Object.entries(layerInputs).forEach(([layer, input]) => {
      if (input) sceneController.setLayerVisibility(layer, input.checked);
    });
    const intensityValue = Number(milkyIntensity?.value);
    sceneController.setMilkyWayIntensity((Number.isFinite(intensityValue) ? intensityValue : 72) / 100);
    sceneController.setNightVision(nightVision);
    sceneController.setHeadingKnown(false);
    needsResize = true;
    modelDirty = true;
    return true;
  }

  function fallbackOrientationFromEvent(event, sampleTime) {
    const sample = parseOrientationEvent(event);
    if (!sample) return false;
    if (sample.rank < fallbackSourceRank && sampleTime - fallbackLastHighRankTime < 1200) return false;
    if (sample.rank > 1) fallbackLastHighRankTime = sampleTime;
    const angle = screenAngle();
    const unanchoredPose = orientationPoseFromSample(
      sample,
      angle,
      fallbackNorthOffset,
      fallbackOrientation?.heading || manualHeading,
    );
    const unanchoredHeading = unanchoredPose.heading;
    if (sample.source === "relative") {
      if (fallbackSource !== "relative") {
        if (fallbackHeadingKnown && fallbackOrientation) {
          fallbackRelativeAnchor = signedDegrees(fallbackOrientation.heading - unanchoredHeading);
          fallbackRelativeAnchorKnown = true;
        } else {
          fallbackRelativeAnchor = 0;
          fallbackRelativeAnchorKnown = false;
        }
      }
      fallbackHeadingKnown = fallbackUserCalibrated || fallbackRelativeAnchorKnown;
    } else {
      fallbackRelativeAnchor = 0;
      fallbackRelativeAnchorKnown = false;
      fallbackHeadingKnown = true;
    }
    const pose = orientationPoseFromSample(
      sample,
      angle,
      fallbackNorthOffset + fallbackRelativeAnchor,
      fallbackOrientation?.heading || manualHeading,
    );
    fallbackOrientation = { ...pose, source: sample.source };
    fallbackSource = sample.source;
    fallbackSourceRank = sample.rank;
    return true;
  }

  function onOrientation(event) {
    const now = globalThis.performance?.now?.() || Date.now();
    const result = orientationTracker?.ingest(event, screenAngle(), now);
    const fallbackAccepted = fallbackOrientationFromEvent(event, now);
    if (!result?.accepted && !fallbackAccepted) return;
    receivedOrientation = true;
    sensorTimedOut = false;
    globalThis.clearTimeout(orientationTimer);
    refreshSessionStatus();
  }

  function removeOrientationListeners() {
    globalThis.window?.removeEventListener?.("deviceorientationabsolute", onOrientation, true);
    globalThis.window?.removeEventListener?.("deviceorientation", onOrientation, true);
    globalThis.window?.removeEventListener?.("orientationchange", onScreenOrientationChange);
    globalThis.screen?.orientation?.removeEventListener?.("change", onScreenOrientationChange);
  }

  function addOrientationListeners() {
    globalThis.window?.addEventListener?.("deviceorientationabsolute", onOrientation, true);
    globalThis.window?.addEventListener?.("deviceorientation", onOrientation, true);
    globalThis.window?.addEventListener?.("orientationchange", onScreenOrientationChange);
    globalThis.screen?.orientation?.addEventListener?.("change", onScreenOrientationChange);
  }

  function onScreenOrientationChange() {
    orientationTracker?.refreshScreenAngle(screenAngle());
    needsResize = true;
  }

  function cameraIsActive() {
    return Boolean(stream && !cameraMuted && cameraTrack?.readyState !== "ended");
  }

  function removeCameraTrackListeners() {
    cameraTrack?.removeEventListener?.("ended", onCameraTrackEnded);
    cameraTrack?.removeEventListener?.("mute", onCameraTrackMuted);
    cameraTrack?.removeEventListener?.("unmute", onCameraTrackUnmuted);
  }

  function clearCameraStream({ stopTracks = false } = {}) {
    removeCameraTrackListeners();
    if (stopTracks) stream?.getTracks?.().forEach((track) => track.stop());
    stream = null;
    cameraTrack = null;
    cameraMuted = false;
    if (video) {
      video.pause?.();
      video.srcObject = null;
    }
    needsResize = true;
  }

  function attachCameraStream(media) {
    stream = media;
    cameraTrack = media?.getVideoTracks?.()[0] || media?.getTracks?.()[0] || null;
    cameraMuted = Boolean(cameraTrack?.muted);
    cameraTrack?.addEventListener?.("ended", onCameraTrackEnded);
    cameraTrack?.addEventListener?.("mute", onCameraTrackMuted);
    cameraTrack?.addEventListener?.("unmute", onCameraTrackUnmuted);
    if (video) video.srcObject = media;
  }

  function onCameraTrackEnded(event) {
    if (event?.target && event.target !== cameraTrack) return;
    clearCameraStream();
    cameraNotice = "caméra interrompue";
    refreshSessionStatus();
  }

  function onCameraTrackMuted(event) {
    if (event?.target && event.target !== cameraTrack) return;
    cameraMuted = true;
    needsResize = true;
    refreshSessionStatus();
  }

  function onCameraTrackUnmuted(event) {
    if (event?.target && event.target !== cameraTrack) return;
    cameraMuted = false;
    cameraNotice = "";
    needsResize = true;
    refreshSessionStatus();
  }

  function mediaFacingMode(media) {
    const track = media?.getVideoTracks?.()[0] || media?.getTracks?.()[0];
    return track?.getSettings?.().facingMode || null;
  }

  function stop() {
    sessionGeneration += 1;
    started = false;
    receivedOrientation = false;
    sensorPermission = false;
    sensorTimedOut = false;
    fallbackOrientation = null;
    fallbackNorthOffset = 0;
    fallbackHeadingKnown = false;
    fallbackUserCalibrated = false;
    fallbackRelativeAnchor = 0;
    fallbackRelativeAnchorKnown = false;
    fallbackSource = "none";
    fallbackSourceRank = 0;
    fallbackLastHighRankTime = 0;
    fallbackSkyCache = null;
    lastSkySignature = "";
    modelDirty = true;
    lastFrameTime = 0;
    lastHudTime = 0;
    manualHeading = 0;
    manualAltitude = 18;
    manualHeadingKnown = false;
    cameraNotice = "";
    pointerId = null;
    globalThis.clearTimeout(orientationTimer);
    globalThis.cancelAnimationFrame?.(frame);
    removeOrientationListeners();
    clearCameraStream({ stopTracks: true });
    sceneController?.dispose();
    sceneController = null;
    orientationTracker?.reset();
    orientationTracker = null;
    offscreenProjector = null;
    renderMode = "idle";
    setFallbackControlState(false);
    setHidden(threeCanvas, true);
    setHidden(fallbackCanvas, true);
    setHidden(coreIndicator, true);
    setHidden(milkyIndicator, true);
    setHidden(reticleTarget, true);
    setHidden(controls, true);
    setHidden(calibrationPanel, true);
    setCalibrationBackgroundInert(false);
    calibrationTrigger = null;
    controlsToggle?.setAttribute?.("aria-expanded", "false");
    if (startButton) {
      startButton.disabled = false;
      startButton.hidden = false;
    }
    consent?.classList?.remove("is-compact");
    stage?.classList?.remove("is-night-vision");
    nightVision = false;
    nightVisionButton?.setAttribute?.("aria-pressed", "false");
    setRenderBadge("EN ATTENTE", "idle");
    if (directionLabel) {
      directionLabel.dataset.headingKnown = "false";
      directionLabel.textContent = "CAP RELATIF";
      directionLabel.title = "Définissez le nord pour obtenir un cap cardinal";
    }
    setStatus("La caméra et l’orientation restent désactivées jusqu’à votre accord.");
  }

  async function start() {
    const generation = ++sessionGeneration;
    let acquiredMedia = null;
    let frontCameraRejected = false;
    if (startButton) startButton.disabled = true;
    setStatus("Préparation de la caméra, du ciel 3D et des capteurs…");
    try {
      const cameraRequest = globalThis.isSecureContext && globalThis.navigator?.mediaDevices?.getUserMedia
        ? globalThis.navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: "environment" } },
          audio: false,
        })
        : Promise.resolve(null);
      const [orientationResult, mediaResult, threeResult] = await Promise.allSettled([
        requestOrientationPermission(),
        cameraRequest,
        initializeThree(generation),
      ]);
      acquiredMedia = mediaResult.status === "fulfilled" ? mediaResult.value : null;
      cameraNotice = mediaResult.status === "rejected" ? "caméra indisponible ou refusée" : "";
      if (acquiredMedia && mediaFacingMode(acquiredMedia) === "user") {
        acquiredMedia.getTracks?.().forEach((track) => track.stop());
        acquiredMedia = null;
        frontCameraRejected = true;
        cameraNotice = "caméra avant écartée";
      }
      if (generation !== sessionGeneration || !dialog.open) {
        acquiredMedia?.getTracks?.().forEach((track) => track.stop());
        return;
      }
      sensorPermission = orientationResult.status === "fulfilled" && orientationResult.value === "granted";
      if (acquiredMedia && video) {
        attachCameraStream(acquiredMedia);
        try {
          await video.play();
        } catch {
          clearCameraStream({ stopTracks: true });
          cameraNotice = "caméra impossible à démarrer";
        }
      }
      if (generation !== sessionGeneration || !dialog.open) {
        if (stream === acquiredMedia) clearCameraStream({ stopTracks: true });
        else acquiredMedia?.getTracks?.().forEach((track) => track.stop());
        return;
      }
      if (threeResult.status !== "fulfilled" || !threeResult.value) {
        switchToCanvas("WebGL2/Three.js indisponible · mode Canvas de secours actif.");
      }
      started = true;
      if (startButton) startButton.hidden = true;
      consent?.classList?.add("is-compact");
      if (sensorPermission) {
        addOrientationListeners();
        orientationTimer = globalThis.setTimeout(() => {
          if (generation === sessionGeneration && dialog.open && !receivedOrientation) {
            sensorTimedOut = true;
            refreshSessionStatus();
          }
        }, 2200);
      }
      if (!frontCameraRejected && cameraIsActive()) cameraNotice = "";
      refreshSessionStatus();
      if (!stream && video) video.removeAttribute?.("src");
      needsResize = true;
      globalThis.cancelAnimationFrame?.(frame);
      frame = globalThis.requestAnimationFrame(animate);
    } catch (error) {
      if (stream === acquiredMedia) clearCameraStream({ stopTracks: true });
      else acquiredMedia?.getTracks?.().forEach((track) => track.stop());
      if (generation !== sessionGeneration || !dialog.open) return;
      switchToCanvas("Une erreur a activé le viewer Canvas de secours.");
      started = true;
      if (startButton) startButton.hidden = true;
      consent?.classList?.add("is-compact");
      frame = globalThis.requestAnimationFrame(animate);
      onError?.(error);
    }
  }

  function open() {
    stop();
    sync();
    if (dialog.showModal) dialog.showModal();
  }

  function toggleControls() {
    if (!controls) return;
    controls.hidden = !controls.hidden;
    controlsToggle?.setAttribute?.("aria-expanded", String(!controls.hidden));
  }

  function openCalibration() {
    calibrationTrigger = globalThis.document?.activeElement || calibrateButton;
    setCalibrationBackgroundInert(true);
    setHidden(calibrationPanel, false);
    setHidden(controls, true);
    controlsToggle?.setAttribute?.("aria-expanded", "false");
    globalThis.queueMicrotask?.(() => setNorthButton?.focus?.());
  }

  function closeCalibration({ restoreFocus = true } = {}) {
    setHidden(calibrationPanel, true);
    setCalibrationBackgroundInert(false);
    setHidden(controls, false);
    controlsToggle?.setAttribute?.("aria-expanded", "true");
    const focusTarget = calibrationTrigger || calibrateButton;
    calibrationTrigger = null;
    if (restoreFocus) globalThis.queueMicrotask?.(() => focusTarget?.focus?.());
  }

  function setCalibrationBackgroundInert(value) {
    [header, coreCard, visibilityNote, consent, controls, timeTravel].forEach((element) => {
      if (element) element.inert = Boolean(value);
    });
  }

  function calibrateFallbackNorth() {
    if (!fallbackOrientation) return { calibrated: false, reason: "missing-orientation" };
    if (!fallbackOrientation.calibratable) return { calibrated: false, reason: "vertical" };
    fallbackNorthOffset = signedDegrees(fallbackNorthOffset - fallbackOrientation.heading);
    fallbackOrientation.heading = 0;
    fallbackUserCalibrated = true;
    fallbackHeadingKnown = true;
    return { calibrated: true };
  }

  function applyNorthCalibration() {
    if (renderMode === "three" && orientationTracker?.hasOrientation) {
      const result = orientationTracker.setNorth();
      if (!result.calibrated) {
        setStatus(result.reason === "vertical"
          ? "Visez près de l’horizon avant de définir le nord."
          : "Aucune orientation disponible · utilisez le viewer tactile.", "error");
        return;
      }
      calibrateFallbackNorth();
      setStatus("Nord calibré pour cette session.", "ready");
    } else if (fallbackOrientation) {
      const result = calibrateFallbackNorth();
      if (!result.calibrated) {
        setStatus("Visez près de l’horizon avant de définir le nord.", "error");
        return;
      }
      setStatus("Nord calibré pour cette session Canvas.", "ready");
    } else {
      if (Math.cos(manualAltitude * DEG2RAD) <= .22) {
        setStatus("Visez près de l’horizon avant de définir le nord.", "error");
        return;
      }
      manualHeading = 0;
      manualHeadingKnown = true;
      setStatus("Nord défini pour l’exploration tactile.", "ready");
    }
    updateHeadingPresentation(activeFallbackPose());
    closeCalibration();
  }

  function toggleNightVision() {
    nightVision = !nightVision;
    stage?.classList?.toggle("is-night-vision", nightVision);
    nightVisionButton?.setAttribute?.("aria-pressed", String(nightVision));
    sceneController?.setNightVision(nightVision);
  }

  function onPointerDown(event) {
    if (!started || orientationTracker?.hasOrientation || fallbackOrientation) return;
    if (calibrationPanel && !calibrationPanel.hidden) return;
    if (event.target?.closest?.("button, input, label, form, .ar-controls, .ar-time-travel, .ar-calibration-panel")) return;
    pointerId = event.pointerId;
    pointerX = event.clientX;
    pointerY = event.clientY;
    stage?.setPointerCapture?.(pointerId);
  }

  function onPointerMove(event) {
    if (event.pointerId !== pointerId) return;
    const deltaX = event.clientX - pointerX;
    const deltaY = event.clientY - pointerY;
    pointerX = event.clientX;
    pointerY = event.clientY;
    manualHeading = normalizeDegrees(manualHeading - deltaX * .18);
    manualAltitude = Math.max(-80, Math.min(88, manualAltitude + deltaY * .15));
    fallbackOrientation = null;
  }

  function onPointerUp(event) {
    if (event.pointerId !== pointerId) return;
    stage?.releasePointerCapture?.(pointerId);
    pointerId = null;
  }

  startButton?.addEventListener?.("click", start);
  timeInput?.addEventListener?.("change", () => {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(timeInput.value);
    if (match) onMomentChange?.({ dateKey: match[1], timeKey: match[2] });
  });
  nowButton?.addEventListener?.("click", () => onBackToNow?.());
  controlsToggle?.addEventListener?.("click", toggleControls);
  calibrateButton?.addEventListener?.("click", openCalibration);
  setNorthButton?.addEventListener?.("click", applyNorthCalibration);
  calibrationCancel?.addEventListener?.("click", () => closeCalibration());
  calibrationPanel?.addEventListener?.("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeCalibration();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [setNorthButton, calibrationCancel].filter(Boolean);
    const activeIndex = focusable.indexOf(globalThis.document?.activeElement);
    const nextIndex = event.shiftKey
      ? activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1
      : activeIndex < 0 || activeIndex === focusable.length - 1 ? 0 : activeIndex + 1;
    event.preventDefault?.();
    focusable[nextIndex]?.focus?.();
  });
  nightVisionButton?.addEventListener?.("click", toggleNightVision);
  exitButton?.addEventListener?.("click", () => dialog.close?.());
  Object.entries(layerInputs).forEach(([layer, input]) => input?.addEventListener?.("change", () => {
    sceneController?.setLayerVisibility(layer, input.checked);
  }));
  milkyIntensity?.addEventListener?.("input", () => {
    const value = (Number(milkyIntensity.value) || 0) / 100;
    milkyIntensity.style?.setProperty?.("--range-progress", `${value * 100}%`);
    sceneController?.setMilkyWayIntensity(value);
  });
  fovRange?.addEventListener?.("input", () => {
    const progress = (Number(fovRange.value) - 42) / (86 - 42) * 100;
    fovRange.style?.setProperty?.("--range-progress", `${progress}%`);
    sceneController?.setFov(Number(fovRange.value));
    needsResize = true;
  });
  stage?.addEventListener?.("pointerdown", onPointerDown);
  stage?.addEventListener?.("pointermove", onPointerMove);
  stage?.addEventListener?.("pointerup", onPointerUp);
  stage?.addEventListener?.("pointercancel", onPointerUp);
  video?.addEventListener?.("loadedmetadata", () => { needsResize = true; });
  globalThis.window?.addEventListener?.("resize", () => { needsResize = true; });
  globalThis.document?.addEventListener?.("visibilitychange", () => {
    if (!started) return;
    if (globalThis.document.hidden) globalThis.cancelAnimationFrame?.(frame);
    else {
      lastFrameTime = 0;
      frame = globalThis.requestAnimationFrame(animate);
    }
  });
  dialog.addEventListener("close", stop);
  dialog.addEventListener("cancel", stop);

  return {
    open,
    stop,
    sync,
    getDiagnostics: () => ({
      renderMode,
      orientationSource: orientationTracker?.source || fallbackOrientation?.source || "manual",
      screenAngle: screenAngle(),
      fov: Number(fovRange?.value) || 66,
      cameraActive: cameraIsActive(),
      cameraMuted,
      headingKnown: activeHeadingKnown(),
      calibrated: orientationTracker?.isCalibrated || fallbackUserCalibrated || manualHeadingKnown,
    }),
  };
}
