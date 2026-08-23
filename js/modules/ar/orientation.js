const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SOURCE_HOLD_MS = 1200;
const DEAD_ZONE_RADIANS = .2 * DEG2RAD;

export function normalizeDegrees(value) {
  return ((value % 360) + 360) % 360;
}

export function signedDegrees(value) {
  const normalized = normalizeDegrees(value);
  return normalized > 180 ? normalized - 360 : normalized;
}

export function normalizeScreenAngle(value) {
  const normalized = normalizeDegrees(Number(value) || 0);
  return Math.round(normalized / 90) * 90 % 360;
}

function finiteOrientationValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseOrientationEvent(event) {
  const compassHeading = finiteOrientationValue(event?.webkitCompassHeading);
  const alpha = finiteOrientationValue(event?.alpha);
  const beta = finiteOrientationValue(event?.beta);
  const gamma = finiteOrientationValue(event?.gamma);
  if ((compassHeading === null && alpha === null) || beta === null || gamma === null) return null;
  const compassAccuracy = finiteOrientationValue(event?.webkitCompassAccuracy);
  const isAbsolute = compassHeading !== null
    || event?.absolute === true
    || event?.type === "deviceorientationabsolute";
  const source = compassHeading !== null ? "compass" : isAbsolute ? "absolute" : "relative";
  return {
    alpha: compassHeading !== null ? normalizeDegrees(360 - compassHeading) : normalizeDegrees(alpha),
    beta,
    gamma,
    compassHeading,
    compassAccuracy,
    source,
    rank: source === "compass" ? 3 : source === "absolute" ? 2 : 1,
    isAbsolute,
  };
}

export function horizontalVector(altitude, azimuth, radius = 1) {
  const altitudeRadians = altitude * DEG2RAD;
  const azimuthRadians = azimuth * DEG2RAD;
  const horizontalRadius = Math.cos(altitudeRadians) * radius;
  return [
    horizontalRadius * Math.sin(azimuthRadians),
    Math.sin(altitudeRadians) * radius,
    -horizontalRadius * Math.cos(azimuthRadians),
  ];
}

function multiplyQuaternion(left, right) {
  const [lx, ly, lz, lw] = left;
  const [rx, ry, rz, rw] = right;
  return [
    lx * rw + lw * rx + ly * rz - lz * ry,
    ly * rw + lw * ry + lz * rx - lx * rz,
    lz * rw + lw * rz + lx * ry - ly * rx,
    lw * rw - lx * rx - ly * ry - lz * rz,
  ];
}

function axisQuaternion(axis, angle) {
  const halfAngle = angle / 2;
  const sine = Math.sin(halfAngle);
  return [axis[0] * sine, axis[1] * sine, axis[2] * sine, Math.cos(halfAngle)];
}

function pureQuaternionFromSample(sample, screenAngle = 0, northOffset = 0) {
  const x = sample.beta * DEG2RAD / 2;
  const y = sample.alpha * DEG2RAD / 2;
  const z = -sample.gamma * DEG2RAD / 2;
  const c1 = Math.cos(x);
  const c2 = Math.cos(y);
  const c3 = Math.cos(z);
  const s1 = Math.sin(x);
  const s2 = Math.sin(y);
  const s3 = Math.sin(z);
  let quaternion = [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 - s1 * s2 * c3,
    c1 * c2 * c3 + s1 * s2 * s3,
  ];
  quaternion = multiplyQuaternion(quaternion, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
  quaternion = multiplyQuaternion(
    quaternion,
    axisQuaternion([0, 0, 1], -normalizeScreenAngle(screenAngle) * DEG2RAD),
  );
  return multiplyQuaternion(axisQuaternion([0, 1, 0], -northOffset * DEG2RAD), quaternion);
}

export function orientationPoseFromSample(sample, screenAngle = 0, northOffset = 0, previousHeading = 0) {
  const [qx, qy, qz, qw] = pureQuaternionFromSample(sample, screenAngle, northOffset);
  const vector = [0, 0, -1];
  const quaternionVector = [qx, qy, qz];
  const cross = (left, right) => [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0],
  ];
  const firstCross = cross(quaternionVector, vector);
  const secondCross = cross(quaternionVector, firstCross);
  const forward = vector.map((value, index) => value + 2 * (qw * firstCross[index] + secondCross[index]));
  const length = Math.hypot(...forward) || 1;
  const normalizedForward = forward.map((value) => value / length);
  const horizontalLength = Math.hypot(normalizedForward[0], normalizedForward[2]);
  return {
    heading: horizontalLength > 1e-4
      ? normalizeDegrees(Math.atan2(normalizedForward[0], -normalizedForward[2]) * RAD2DEG)
      : normalizeDegrees(previousHeading),
    altitude: Math.asin(Math.max(-1, Math.min(1, normalizedForward[1]))) * RAD2DEG,
    calibratable: horizontalLength > .22,
    forward: normalizedForward,
  };
}

export function createOrientationMath(THREE) {
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const backCamera = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const screenQuaternion = new THREE.Quaternion();
  const northQuaternion = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const forward = new THREE.Vector3();

  function quaternionFromSample(sample, screenAngle = 0, northOffset = 0, target = new THREE.Quaternion()) {
    euler.set(sample.beta * DEG2RAD, sample.alpha * DEG2RAD, -sample.gamma * DEG2RAD, "YXZ");
    target.setFromEuler(euler);
    target.multiply(backCamera);
    target.multiply(screenQuaternion.setFromAxisAngle(zAxis, -normalizeScreenAngle(screenAngle) * DEG2RAD));
    target.premultiply(northQuaternion.setFromAxisAngle(yAxis, -northOffset * DEG2RAD));
    return target.normalize();
  }

  function headingAltitude(quaternion, previousHeading = 0) {
    forward.set(0, 0, -1).applyQuaternion(quaternion).normalize();
    const horizontalLength = Math.hypot(forward.x, forward.z);
    return {
      heading: horizontalLength > 1e-4
        ? normalizeDegrees(Math.atan2(forward.x, -forward.z) * RAD2DEG)
        : normalizeDegrees(previousHeading),
      altitude: Math.asin(Math.max(-1, Math.min(1, forward.y))) * RAD2DEG,
      calibratable: horizontalLength > .22,
      forward,
    };
  }

  return { quaternionFromSample, headingAltitude };
}

function smoothstep(edge0, edge1, value) {
  const x = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return x * x * (3 - 2 * x);
}

export class AdaptiveQuaternionFilter {
  constructor(THREE) {
    this.THREE = THREE;
    this.current = new THREE.Quaternion();
    this.target = new THREE.Quaternion();
    this.previousRaw = new THREE.Quaternion();
    this.pendingJump = new THREE.Quaternion();
    this.candidate = new THREE.Quaternion();
    this.initialized = false;
    this.hasPreviousRaw = false;
    this.hasPendingJump = false;
    this.lastSampleTime = 0;
    this.rawSpeed = 0;
  }

  reset(quaternion = null) {
    this.initialized = Boolean(quaternion);
    this.hasPreviousRaw = Boolean(quaternion);
    this.hasPendingJump = false;
    this.lastSampleTime = 0;
    this.rawSpeed = 0;
    if (quaternion) {
      this.current.copy(quaternion).normalize();
      this.target.copy(quaternion).normalize();
      this.previousRaw.copy(quaternion).normalize();
    }
  }

  setTarget(quaternion, sampleTime = globalThis.performance?.now?.() || Date.now(), force = false) {
    const candidate = this.candidate.copy(quaternion).normalize();
    if (!this.initialized) {
      this.reset(candidate);
      this.lastSampleTime = sampleTime;
      return true;
    }
    const elapsed = Math.max(1, sampleTime - this.lastSampleTime) / 1000;
    const rawAngle = this.hasPreviousRaw ? this.previousRaw.angleTo(candidate) : 0;
    this.rawSpeed = rawAngle * RAD2DEG / elapsed;
    const looksLikeSpike = rawAngle > 40 * DEG2RAD && this.rawSpeed > 720;
    if (looksLikeSpike && !force) {
      if (!this.hasPendingJump || this.pendingJump.angleTo(candidate) > 22 * DEG2RAD) {
        this.pendingJump.copy(candidate);
        this.hasPendingJump = true;
        this.lastSampleTime = sampleTime;
        return false;
      }
    }
    this.hasPendingJump = false;
    this.target.copy(candidate);
    this.previousRaw.copy(candidate);
    this.hasPreviousRaw = true;
    this.lastSampleTime = sampleTime;
    return true;
  }

  update(output, deltaSeconds) {
    if (!this.initialized) return false;
    const delta = Math.max(1 / 240, Math.min(.05, Number(deltaSeconds) || 1 / 60));
    let dot = this.current.dot(this.target);
    if (dot < 0) {
      this.target.set(-this.target.x, -this.target.y, -this.target.z, -this.target.w);
      dot = -dot;
    }
    const angle = 2 * Math.acos(Math.max(0, Math.min(1, dot)));
    if (angle > DEAD_ZONE_RADIANS) {
      const errorDegrees = angle * RAD2DEG;
      const motion = Math.max(
        smoothstep(3, 90, this.rawSpeed),
        smoothstep(.8, 15, errorDegrees),
      );
      const tau = .2 + (.045 - .2) * motion;
      const gain = (1 - Math.exp(-delta / tau)) * (angle - DEAD_ZONE_RADIANS) / angle;
      this.current.slerp(this.target, Math.max(0, Math.min(1, gain))).normalize();
    }
    output.copy(this.current);
    return true;
  }
}

export function createDeviceOrientationTracker(THREE) {
  const math = createOrientationMath(THREE);
  const filter = new AdaptiveQuaternionFilter(THREE);
  const rawQuaternion = new THREE.Quaternion();
  const uncalibratedQuaternion = new THREE.Quaternion();
  const calibrationBySource = new Map();
  const calibrationSamplesBySource = new Map();
  let relativeAnchor = 0;
  let relativeEpoch = 0;
  let lastSample = null;
  let lastScreenAngle = 0;
  let activeRank = 0;
  let activeSource = "none";
  let lastHighRankTime = 0;
  let lastHeading = 0;
  let headingKnown = false;
  let relativeAnchorKnown = false;

  function sourceCalibrationKey(sample) {
    return sample.source === "relative" ? `relative-${relativeEpoch}` : sample.source;
  }

  function sourceOffset(sample) {
    return calibrationBySource.get(sourceCalibrationKey(sample)) || 0;
  }

  function recordCalibrationSample(sample, currentScreenAngle) {
    math.quaternionFromSample(sample, currentScreenAngle, 0, uncalibratedQuaternion);
    const pose = math.headingAltitude(uncalibratedQuaternion, lastHeading);
    if (!pose.calibratable) return;
    const key = sourceCalibrationKey(sample);
    const headings = calibrationSamplesBySource.get(key) || [];
    headings.push(pose.heading);
    if (headings.length > 20) headings.shift();
    calibrationSamplesBySource.set(key, headings);
  }

  function buildTarget(sample, screenAngle) {
    let offset = sourceOffset(sample);
    math.quaternionFromSample(sample, screenAngle, offset, rawQuaternion);
    if (sample.source === "relative") {
      if (activeSource !== "relative") {
        if (headingKnown) {
          const currentPose = math.headingAltitude(filter.current, lastHeading);
          const relativePose = math.headingAltitude(rawQuaternion, currentPose.heading);
          relativeAnchor = signedDegrees(currentPose.heading - relativePose.heading);
          relativeAnchorKnown = true;
        } else {
          relativeAnchor = 0;
          relativeAnchorKnown = false;
        }
      }
      offset += relativeAnchor;
      math.quaternionFromSample(sample, screenAngle, offset, rawQuaternion);
    } else {
      relativeAnchor = 0;
      relativeAnchorKnown = false;
    }
    return rawQuaternion;
  }

  function ingest(event, screenAngle = 0, sampleTime = globalThis.performance?.now?.() || Date.now()) {
    const sample = parseOrientationEvent(event);
    if (!sample) return { accepted: false, reason: "invalid" };
    if (sample.rank < activeRank && sampleTime - lastHighRankTime < SOURCE_HOLD_MS) {
      return { accepted: false, reason: "lower-priority" };
    }
    if (sample.rank > 1) lastHighRankTime = sampleTime;
    if (activeSource === "relative" && sample.source !== "relative") relativeEpoch += 1;
    lastSample = sample;
    lastScreenAngle = normalizeScreenAngle(screenAngle);
    recordCalibrationSample(sample, lastScreenAngle);
    buildTarget(sample, lastScreenAngle);
    const accepted = filter.setTarget(rawQuaternion, sampleTime);
    activeRank = sample.rank;
    activeSource = sample.source;
    headingKnown = sample.source !== "relative"
      || calibrationBySource.has(sourceCalibrationKey(sample))
      || relativeAnchorKnown;
    return { accepted, sample, source: activeSource, headingKnown };
  }

  function updateCamera(camera, deltaSeconds) {
    if (!filter.update(camera.quaternion, deltaSeconds)) return null;
    const pose = math.headingAltitude(camera.quaternion, lastHeading);
    lastHeading = pose.heading;
    return pose;
  }

  function refreshScreenAngle(screenAngle) {
    if (!lastSample) return false;
    lastScreenAngle = normalizeScreenAngle(screenAngle);
    buildTarget(lastSample, lastScreenAngle);
    filter.setTarget(rawQuaternion, globalThis.performance?.now?.() || Date.now(), true);
    return true;
  }

  function setNorth() {
    if (!lastSample) return { calibrated: false, reason: "missing-orientation" };
    math.quaternionFromSample(lastSample, lastScreenAngle, 0, uncalibratedQuaternion);
    const pose = math.headingAltitude(uncalibratedQuaternion, lastHeading);
    if (!pose.calibratable) return { calibrated: false, reason: "vertical" };
    const headings = calibrationSamplesBySource.get(sourceCalibrationKey(lastSample)) || [pose.heading];
    const meanHeading = normalizeDegrees(Math.atan2(
      headings.reduce((sum, heading) => sum + Math.sin(heading * DEG2RAD), 0),
      headings.reduce((sum, heading) => sum + Math.cos(heading * DEG2RAD), 0),
    ) * RAD2DEG);
    const offset = signedDegrees(-meanHeading);
    calibrationBySource.set(sourceCalibrationKey(lastSample), offset);
    relativeAnchor = 0;
    relativeAnchorKnown = false;
    buildTarget(lastSample, lastScreenAngle);
    filter.setTarget(rawQuaternion, globalThis.performance?.now?.() || Date.now(), true);
    headingKnown = true;
    return { calibrated: true, offset, source: lastSample.source };
  }

  function resetCalibration() {
    if (!lastSample) return;
    calibrationBySource.delete(sourceCalibrationKey(lastSample));
    relativeAnchor = 0;
    relativeAnchorKnown = false;
    buildTarget(lastSample, lastScreenAngle);
    filter.setTarget(rawQuaternion, globalThis.performance?.now?.() || Date.now(), true);
    headingKnown = lastSample.source !== "relative";
  }

  function reset() {
    filter.reset();
    lastSample = null;
    activeRank = 0;
    activeSource = "none";
    relativeAnchor = 0;
    relativeAnchorKnown = false;
    relativeEpoch = 0;
    lastHighRankTime = 0;
    lastHeading = 0;
    headingKnown = false;
    calibrationBySource.clear();
    calibrationSamplesBySource.clear();
  }

  return {
    ingest,
    updateCamera,
    refreshScreenAngle,
    setNorth,
    resetCalibration,
    reset,
    get source() { return activeSource; },
    get hasOrientation() { return Boolean(lastSample); },
    get compassAccuracy() { return lastSample?.compassAccuracy ?? null; },
    get isAbsolute() { return Boolean(lastSample?.isAbsolute); },
    get isCalibrated() { return Boolean(lastSample && calibrationBySource.has(sourceCalibrationKey(lastSample))); },
    get headingKnown() { return headingKnown; },
  };
}
