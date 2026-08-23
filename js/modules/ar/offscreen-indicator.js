function arrowForDirection(x, y) {
  const arrows = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"];
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  return arrows[(sector + 8) % 8];
}

export function createOffscreenProjector(THREE) {
  const world = new THREE.Vector3();
  const cameraSpace = new THREE.Vector3();
  const projected = new THREE.Vector3();

  return function projectOffscreen(position, camera, width, height, {
    padding = 58,
    safeArea = .7,
  } = {}) {
    world.fromArray(position);
    cameraSpace.copy(world).applyMatrix4(camera.matrixWorldInverse);
    projected.copy(world).project(camera);
    const inFront = cameraSpace.z < 0;
    const inFrustum = inFront
      && Math.abs(projected.x) <= 1
      && Math.abs(projected.y) <= 1
      && projected.z >= -1
      && projected.z <= 1;
    const edgeAmount = Math.max(Math.abs(projected.x), Math.abs(projected.y));
    if (inFrustum && edgeAmount < safeArea) {
      return {
        show: false,
        inView: true,
        opacity: 0,
        x: width * (.5 + projected.x * .5),
        y: height * (.5 - projected.y * .5),
        arrow: "",
        separation: 0,
      };
    }

    let directionX;
    let directionY;
    if (inFront && Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
      directionX = projected.x;
      directionY = -projected.y;
    } else {
      directionX = cameraSpace.x;
      directionY = -cameraSpace.y;
    }
    if (Math.abs(directionX) + Math.abs(directionY) < 1e-6) directionX = 1;
    const halfWidth = Math.max(1, width / 2 - padding);
    const halfHeight = Math.max(1, height / 2 - padding);
    const scaleX = Math.abs(directionX) > 1e-6 ? halfWidth / Math.abs(directionX) : Infinity;
    const scaleY = Math.abs(directionY) > 1e-6 ? halfHeight / Math.abs(directionY) : Infinity;
    const scale = Math.min(scaleX, scaleY);
    const length = Math.max(1e-6, cameraSpace.length());
    const separation = Math.acos(Math.max(-1, Math.min(1, -cameraSpace.z / length))) * 180 / Math.PI;
    return {
      show: true,
      inView: inFrustum,
      opacity: inFrustum ? Math.max(.25, Math.min(1, (edgeAmount - safeArea) / (1 - safeArea))) : 1,
      x: width / 2 + directionX * scale,
      y: height / 2 + directionY * scale,
      arrow: arrowForDirection(directionX, directionY),
      separation,
    };
  };
}
