const DEFAULT_HORIZONTAL_FOV = 66;
const MAX_PIXEL_RATIO = 1.5;

export function isReticleTargetVisible(target, layerState) {
  if (!target || !layerState?.labels) return false;
  if (target.type === "star" || target.type === "planet") return Boolean(layerState.stars);
  return true;
}

function disposeMaterial(material) {
  if (!material) return;
  const textures = new Set();
  Object.values(material).forEach((value) => {
    if (value?.isTexture) textures.add(value);
  });
  Object.values(material.uniforms || {}).forEach((uniform) => {
    if (uniform?.value?.isTexture) textures.add(uniform.value);
  });
  textures.forEach((texture) => texture.dispose());
  material.dispose?.();
}

function clearGroup(group) {
  const children = [...group.children];
  children.forEach((child) => {
    child.traverse?.((object) => {
      object.geometry?.dispose?.();
      if (Array.isArray(object.material)) object.material.forEach(disposeMaterial);
      else disposeMaterial(object.material);
    });
    group.remove(child);
  });
}

function flattenPositions(items, field = "position") {
  return new Float32Array(items.flatMap((item) => item[field]));
}

function createPointMaterial(THREE, { milkyWay = false, dust = false } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: dust ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: 1 },
      uIntensity: { value: 1 },
      uNight: { value: 0 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aOpacity;
      attribute vec3 aColor;
      varying vec3 vColor;
      varying float vOpacity;
      uniform float uPixelRatio;
      void main() {
        vColor = aColor;
        vOpacity = aOpacity * smoothstep(-2.0, 3.5, position.y);
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vOpacity;
      uniform float uIntensity;
      uniform float uNight;
      void main() {
        float distanceToCenter = length(gl_PointCoord - vec2(.5));
        float softness = ${milkyWay || dust ? "1.0 - smoothstep(.03, .5, distanceToCenter)" : "1.0 - smoothstep(.22, .5, distanceToCenter)"};
        if (softness <= .002) discard;
        vec3 nightColor = vec3(max(vColor.r, max(vColor.g, vColor.b)) * .72, .015, .008);
        vec3 colorOut = mix(vColor, nightColor, uNight);
        gl_FragColor = vec4(colorOut, softness * vOpacity * uIntensity);
      }
    `,
  });
}

function createRibbonMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 1 },
      uNight: { value: 0 },
    },
    vertexShader: `
      attribute float aOpacity;
      varying float vOpacity;
      void main() {
        vOpacity = aOpacity * smoothstep(-2.0, 4.5, position.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying float vOpacity;
      uniform float uIntensity;
      uniform float uNight;
      void main() {
        vec3 dayColor = vec3(.55, .66, .92);
        vec3 nightColor = vec3(.64, .035, .018);
        gl_FragColor = vec4(mix(dayColor, nightColor, uNight), vOpacity * uIntensity);
      }
    `,
  });
}

function textCanvas(documentRef, text, { accent = false, marker = false } = {}) {
  const canvas = documentRef.createElement("canvas");
  canvas.width = marker ? 128 : 384;
  canvas.height = marker ? 128 : 80;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (marker) {
    context.strokeStyle = "rgba(244, 238, 221, .94)";
    context.lineWidth = 4;
    context.beginPath();
    context.arc(64, 64, 35, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = "rgba(244, 238, 221, .96)";
    context.beginPath();
    context.arc(64, 64, 5, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(244, 238, 221, .55)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(64, 12);
    context.lineTo(64, 31);
    context.moveTo(64, 97);
    context.lineTo(64, 116);
    context.moveTo(12, 64);
    context.lineTo(31, 64);
    context.moveTo(97, 64);
    context.lineTo(116, 64);
    context.stroke();
    return canvas;
  }
  context.font = `${accent ? 700 : 600} ${accent ? 30 : 25}px Inter, system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.shadowColor = "rgba(0,0,0,.9)";
  context.shadowBlur = 8;
  context.lineWidth = 5;
  context.strokeStyle = "rgba(2,4,9,.85)";
  context.strokeText(text.toUpperCase(), canvas.width / 2, canvas.height / 2);
  context.fillStyle = accent ? "#f5e8c8" : "#dce5ff";
  context.fillText(text.toUpperCase(), canvas.width / 2, canvas.height / 2);
  return canvas;
}

function createSprite(THREE, documentRef, text, position, {
  scale = 10,
  accent = false,
  marker = false,
  ownerLayer = "labels",
  aboveHorizon = true,
} = {}) {
  const texture = new THREE.CanvasTexture(textCanvas(documentRef, text, { accent, marker }));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
  material.userData.normalColor = 0xffffff;
  material.userData.nightColor = 0xa8382b;
  const sprite = new THREE.Sprite(material);
  sprite.position.fromArray(position);
  sprite.scale.set(marker ? scale : scale * 3.7, marker ? scale : scale * .78, 1);
  sprite.renderOrder = 4;
  sprite.userData.ownerLayer = ownerLayer;
  sprite.userData.aboveHorizon = aboveHorizon;
  return sprite;
}

function addPointCloud(THREE, group, items, { milkyWay = false, dust = false, renderOrder = 1 } = {}) {
  if (!items.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(flattenPositions(items), 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(items.map((item) => item.size)), 1));
  geometry.setAttribute("aOpacity", new THREE.BufferAttribute(new Float32Array(items.map((item) => (
    dust ? item.opacity : milkyWay ? item.brightness * .34 : Math.max(.38, Math.min(1, 1.08 - (item.mag || 0) * .08))
  ))), 1));
  const colors = dust ? new Float32Array(items.length * 3).fill(.015) : new Float32Array(items.flatMap((item) => item.color));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  const material = createPointMaterial(THREE, { milkyWay, dust });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = renderOrder;
  points.frustumCulled = false;
  group.add(points);
  return points;
}

function addRibbon(THREE, group, ribbon) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ribbon.positions.flat()), 3));
  geometry.setAttribute("aOpacity", new THREE.BufferAttribute(new Float32Array(ribbon.opacities), 1));
  geometry.setIndex(ribbon.indices);
  const mesh = new THREE.Mesh(geometry, createRibbonMaterial(THREE));
  mesh.renderOrder = 0;
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}

function colorMaterial(THREE, color, nightColor, options = {}) {
  const material = new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false, ...options });
  material.userData.normalColor = color;
  material.userData.nightColor = nightColor;
  return material;
}

function constellationMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { uNight: { value: 0 } },
    vertexShader: `
      varying float vHeight;
      void main() {
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying float vHeight;
      uniform float uNight;
      void main() {
        if (vHeight < 0.0) discard;
        vec3 colorOut = mix(vec3(.62, .72, .94), vec3(.56, .10, .075), uNight);
        gl_FragColor = vec4(colorOut, .44);
      }
    `,
  });
}

export function createCelestialScene(THREE, {
  canvas,
  context,
  documentRef = globalThis.document,
  onContextLost,
} = {}) {
  if (!canvas || !context) throw new Error("Contexte WebGL2 indisponible.");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: false,
    depth: true,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 240);
  camera.position.set(0, 0, 0);
  camera.rotation.order = "YXZ";
  const groups = {
    milkyWay: new THREE.Group(),
    stars: new THREE.Group(),
    constellations: new THREE.Group(),
    core: new THREE.Group(),
    horizon: new THREE.Group(),
    modelLabels: new THREE.Group(),
    directionLabels: new THREE.Group(),
  };
  Object.entries(groups).forEach(([name, group]) => {
    group.name = name;
    scene.add(group);
  });
  const layerState = { milkyWay: true, stars: true, constellations: false, horizon: true, labels: true };
  const forward = new THREE.Vector3();
  const targetVector = new THREE.Vector3();
  let model = null;
  let horizontalFov = DEFAULT_HORIZONTAL_FOV;
  let milkyWayIntensity = .72;
  let nightVision = false;
  let headingKnown = false;
  let disposed = false;

  function buildHorizon() {
    const points = [];
    for (let index = 0; index < 128; index += 1) {
      const angle = index / 128 * Math.PI * 2;
      points.push(Math.sin(angle) * 98, 0, -Math.cos(angle) * 98);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points), 3));
    const line = new THREE.LineLoop(geometry, colorMaterial(THREE, 0x9db4df, 0x8e3029, { opacity: .42 }));
    line.renderOrder = 2;
    groups.horizon.add(line);
    const directions = [
      ["N", 0], ["NE", 45], ["E", 90], ["SE", 135],
      ["S", 180], ["SW", 225], ["W", 270], ["NW", 315],
    ];
    directions.forEach(([label, azimuth]) => {
      const radians = azimuth * Math.PI / 180;
      groups.directionLabels.add(createSprite(THREE, documentRef, label, [
        Math.sin(radians) * 96,
        2.1,
        -Math.cos(radians) * 96,
      ], { scale: label.length === 1 ? 4.4 : 3.7, accent: label.length === 1, ownerLayer: "horizon" }));
    });
  }

  function addConstellations(nextModel) {
    const positions = nextModel.constellations.segments.flatMap((segment) => [...segment.from, ...segment.to]);
    if (positions.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
      const lines = new THREE.LineSegments(geometry, constellationMaterial(THREE));
      lines.renderOrder = 2;
      groups.constellations.add(lines);
    }
    nextModel.constellations.labels.forEach((label) => {
      groups.modelLabels.add(createSprite(THREE, documentRef, label.name, label.position, {
        scale: 4.6,
        ownerLayer: "constellations",
        aboveHorizon: label.position[1] >= 0,
      }));
    });
  }

  function updateModel(nextModel) {
    model = nextModel;
    clearGroup(groups.milkyWay);
    clearGroup(groups.stars);
    clearGroup(groups.constellations);
    clearGroup(groups.core);
    clearGroup(groups.modelLabels);
    addRibbon(THREE, groups.milkyWay, nextModel.milkyWay.ribbon);
    addPointCloud(THREE, groups.milkyWay, nextModel.milkyWay.particles, { milkyWay: true, renderOrder: 1 });
    addPointCloud(THREE, groups.milkyWay, nextModel.milkyWay.dust, { dust: true, renderOrder: 1 });
    addPointCloud(THREE, groups.stars, nextModel.stars, { renderOrder: 3 });
    addPointCloud(THREE, groups.stars, nextModel.planets, { renderOrder: 3 });
    addConstellations(nextModel);
    groups.core.add(createSprite(THREE, documentRef, "", nextModel.core.position, {
      scale: 6.4,
      marker: true,
      ownerLayer: "core",
    }));
    groups.core.visible = nextModel.core.altitude >= 0;
    const coreLabelPosition = [...nextModel.core.position];
    coreLabelPosition[1] += 5;
    groups.modelLabels.add(createSprite(THREE, documentRef, "Galactic Core", coreLabelPosition, {
      scale: 5,
      accent: true,
      ownerLayer: "core",
      aboveHorizon: nextModel.core.altitude >= 0,
    }));
    applyLayerVisibility();
    setMilkyWayIntensity(milkyWayIntensity);
    setNightVision(nightVision);
  }

  function applyLabelVisibility(group, { requiresKnownHeading = false } = {}) {
    group.traverse((object) => {
      const owner = object.userData?.ownerLayer;
      if (!owner) return;
      object.visible = object.userData.aboveHorizon !== false
        && (!requiresKnownHeading || headingKnown)
        && layerState.labels
        && (owner === "core" || layerState[owner] !== false);
    });
  }

  function applyLayerVisibility() {
    groups.milkyWay.visible = layerState.milkyWay;
    groups.stars.visible = layerState.stars;
    groups.constellations.visible = layerState.constellations;
    groups.horizon.visible = layerState.horizon;
    applyLabelVisibility(groups.modelLabels);
    applyLabelVisibility(groups.directionLabels, { requiresKnownHeading: true });
  }

  function setLayerVisibility(layer, visible) {
    if (!(layer in layerState)) return;
    layerState[layer] = Boolean(visible);
    applyLayerVisibility();
  }

  function setHeadingKnown(value) {
    const nextValue = Boolean(value);
    if (headingKnown === nextValue) return;
    headingKnown = nextValue;
    applyLabelVisibility(groups.directionLabels, { requiresKnownHeading: true });
  }

  function setMilkyWayIntensity(value) {
    milkyWayIntensity = Math.max(0, Math.min(1, Number(value) || 0));
    groups.milkyWay.traverse((object) => {
      if (object.material?.uniforms?.uIntensity) {
        const isDust = object.material.blending === THREE.NormalBlending;
        object.material.uniforms.uIntensity.value = isDust ? milkyWayIntensity * .7 : milkyWayIntensity;
      }
    });
  }

  function setNightVision(active) {
    nightVision = Boolean(active);
    scene.traverse((object) => {
      const material = object.material;
      if (!material) return;
      if (material.uniforms?.uNight) material.uniforms.uNight.value = nightVision ? 1 : 0;
      if (material.userData?.normalColor !== undefined) {
        material.color.setHex(nightVision ? material.userData.nightColor : material.userData.normalColor);
      }
    });
  }

  function setFov(value) {
    horizontalFov = Math.max(42, Math.min(86, Number(value) || DEFAULT_HORIZONTAL_FOV));
  }

  function resize({ videoWidth = 0, videoHeight = 0 } = {}) {
    const rectangle = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rectangle.width));
    const height = Math.max(1, Math.round(rectangle.height));
    const viewportAspect = width / height;
    const sourceAspect = videoWidth > 0 && videoHeight > 0 ? videoWidth / videoHeight : 4 / 3;
    const horizontalRadians = horizontalFov * Math.PI / 180;
    const sourceVertical = 2 * Math.atan(Math.tan(horizontalRadians / 2) / sourceAspect);
    const visibleVertical = viewportAspect < sourceAspect
      ? sourceVertical
      : 2 * Math.atan(Math.tan(horizontalRadians / 2) / viewportAspect);
    camera.fov = visibleVertical * 180 / Math.PI;
    camera.aspect = viewportAspect;
    camera.updateProjectionMatrix();
    const pixelRatio = Math.min(MAX_PIXEL_RATIO, globalThis.devicePixelRatio || 1);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    scene.traverse((object) => {
      if (object.material?.uniforms?.uPixelRatio) object.material.uniforms.uPixelRatio.value = pixelRatio;
    });
    return { width, height };
  }

  function render() {
    if (disposed) return;
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  function reticleTarget(maximumAngleDegrees = 2.7) {
    if (!model || !layerState.labels) return null;
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const threshold = Math.cos(maximumAngleDegrees * Math.PI / 180);
    let best = null;
    let bestDot = threshold;
    model.targets.forEach((target) => {
      if (!isReticleTargetVisible(target, layerState)) return;
      targetVector.fromArray(target.position).normalize();
      if (targetVector.y < 0) return;
      const dot = forward.dot(targetVector);
      if (dot > bestDot) {
        bestDot = dot;
        best = target;
      }
    });
    return best ? { ...best, separation: Math.acos(Math.min(1, bestDot)) * 180 / Math.PI } : null;
  }

  function nearestMilkyWayDirection() {
    if (!model?.milkyWay.guide.length) return null;
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    let best = null;
    let bestDot = -2;
    model.milkyWay.guide.forEach((point) => {
      targetVector.fromArray(point.position).normalize();
      if (targetVector.y < 0) return;
      const dot = forward.dot(targetVector);
      if (dot > bestDot) {
        bestDot = dot;
        best = point;
      }
    });
    return best ? { ...best, separation: Math.acos(Math.max(-1, Math.min(1, bestDot))) * 180 / Math.PI } : null;
  }

  function contextLost(event) {
    event.preventDefault?.();
    onContextLost?.();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener("webglcontextlost", contextLost);
    Object.values(groups).forEach(clearGroup);
    renderer.dispose();
  }

  buildHorizon();
  applyLayerVisibility();
  canvas.addEventListener("webglcontextlost", contextLost, false);

  return {
    camera,
    renderer,
    scene,
    groups,
    updateModel,
    setLayerVisibility,
    setHeadingKnown,
    setMilkyWayIntensity,
    setNightVision,
    setFov,
    resize,
    render,
    reticleTarget,
    nearestMilkyWayDirection,
    dispose,
    get model() { return model; },
    get corePosition() { return model?.core?.position || null; },
    get layerState() { return { ...layerState }; },
  };
}
