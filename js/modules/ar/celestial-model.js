import { constellationSegments } from "../constellations.js";
import { galacticCoordinatesToHorizontal, galacticCorePosition } from "../milky-way.js";
import { horizontalStars, spectralColor } from "../stars.js";
import { horizontalVector } from "./orientation.js";

export const CELESTIAL_RADIUS = 100;
const MILKY_PARTICLE_COUNT = 1050;
const DUST_PARTICLE_COUNT = 220;
const RIBBON_STEP = 4;
const RIBBON_ROWS = 7;

function seededRandom(seed = 0x4c4f4f4b) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let mixed = value;
    mixed = Math.imul(mixed ^ mixed >>> 15, mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ mixed >>> 7, mixed | 61);
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
}

function gaussian(random) {
  const first = Math.max(1e-7, random());
  const second = random();
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second);
}

function galacticCoreWeight(longitude) {
  const distance = Math.min(Math.abs(longitude), Math.abs(360 - longitude));
  return Math.exp(-Math.pow(distance / 42, 2));
}

function galacticWarp(longitude) {
  const radians = longitude * Math.PI / 180;
  return 1.35 * Math.sin(radians * 3.1 + .7) + .65 * Math.sin(radians * 8.4 - .4);
}

function createMilkyParticleCoordinates() {
  const random = seededRandom();
  return Array.from({ length: MILKY_PARTICLE_COUNT }, (_, index) => {
    const longitude = random() * 360;
    const coreWeight = galacticCoreWeight(longitude);
    const spread = 4.2 + random() * 3.8 + coreWeight * 2.5;
    const latitude = Math.max(-20, Math.min(20, gaussian(random) * spread + galacticWarp(longitude) * .45));
    const edgeFade = Math.exp(-Math.pow(Math.abs(latitude) / 14, 1.55));
    const cloud = .55 + .45 * Math.sin((longitude + index * 13.7) * Math.PI / 29);
    return {
      longitude,
      latitude,
      family: "milky-particle",
      brightness: Math.max(.08, Math.min(1, (.2 + random() * .5 + coreWeight * .55) * edgeFade * (.72 + .28 * cloud))),
      size: 10 + random() * 21 + coreWeight * (6 + random() * 10),
      warmth: Math.max(0, Math.min(1, coreWeight * .85 + random() * .15)),
    };
  });
}

function createDustCoordinates() {
  const random = seededRandom(0x534b5957);
  return Array.from({ length: DUST_PARTICLE_COUNT }, (_, index) => {
    const longitude = random() * 360;
    const coreWeight = galacticCoreWeight(longitude);
    const lane = galacticWarp(longitude) + Math.sin(longitude * Math.PI / 23) * 1.2;
    return {
      longitude,
      latitude: lane + gaussian(random) * (1.1 + coreWeight * 1.4),
      family: "dust",
      opacity: .022 + random() * .04 + coreWeight * .035,
      size: 22 + random() * 33 + coreWeight * 16,
      index,
    };
  });
}

function createRibbonCoordinates() {
  const coordinates = [];
  const columns = 360 / RIBBON_STEP + 1;
  for (let column = 0; column < columns; column += 1) {
    const longitude = column * RIBBON_STEP;
    const styleLongitude = longitude % 360;
    const coreWeight = galacticCoreWeight(styleLongitude);
    const radians = styleLongitude * Math.PI / 180;
    const width = 12.5
      + 2.1 * Math.sin(radians * 2.8 + .2)
      + 1.2 * Math.sin(radians * 7.2 - 1.1)
      + coreWeight * 3.2;
    for (let row = 0; row < RIBBON_ROWS; row += 1) {
      const across = row / (RIBBON_ROWS - 1) * 2 - 1;
      const profile = Math.exp(-Math.pow(Math.abs(across) * 1.68, 2));
      const irregularity = .82 + .18 * Math.sin(radians * 6.1 + row * 1.7);
      coordinates.push({
        longitude,
        latitude: across * width,
        family: "ribbon",
        column,
        row,
        opacity: (.018 + .12 * profile) * (.7 + coreWeight * .8) * irregularity,
      });
    }
  }
  return { coordinates, columns };
}

function createGuideCoordinates() {
  const coordinates = [];
  for (let longitude = 0; longitude < 360; longitude += RIBBON_STEP) {
    coordinates.push({ longitude, latitude: 0, family: "guide" });
  }
  return coordinates;
}

const MILKY_PARTICLES = createMilkyParticleCoordinates();
const DUST_PARTICLES = createDustCoordinates();
const RIBBON = createRibbonCoordinates();
const GUIDE = createGuideCoordinates();

function worldPosition(horizontal, radius = CELESTIAL_RADIUS) {
  return horizontalVector(horizontal.altitude, horizontal.azimuth, radius);
}

function colorFromHex(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255];
}

function constellationLabels(constellations, starsById) {
  return constellations.map((constellation) => {
    const identifiers = new Set(constellation.lines.flat().map(String));
    const positions = [...identifiers].map((identifier) => starsById.get(identifier)?.position).filter(Boolean);
    if (!positions.length) return null;
    const average = positions.reduce((sum, position) => [
      sum[0] + position[0],
      sum[1] + position[1],
      sum[2] + position[2],
    ], [0, 0, 0]);
    const length = Math.hypot(...average);
    if (length < 1e-4) return null;
    return {
      id: constellation.id,
      name: constellation.name,
      position: average.map((value) => value / length * (CELESTIAL_RADIUS - 2)),
    };
  }).filter(Boolean);
}

function buildRibbon(projected) {
  const positions = projected.map((point) => worldPosition(point));
  const opacities = projected.map((point) => Math.max(0, Math.min(.3, point.opacity)));
  const indices = [];
  for (let column = 0; column < RIBBON.columns - 1; column += 1) {
    for (let row = 0; row < RIBBON_ROWS - 1; row += 1) {
      const current = column * RIBBON_ROWS + row;
      const next = current + RIBBON_ROWS;
      indices.push(current, next, current + 1, next, next + 1, current + 1);
    }
  }
  return { positions, opacities, indices };
}

export function buildCelestialModel({
  date,
  location,
  stars = [],
  constellations = [],
  planets = [],
} = {}) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime()) || !location) {
    throw new Error("Le ciel AR nécessite un lieu et un instant valides.");
  }
  const allGalacticCoordinates = [
    ...MILKY_PARTICLES,
    ...DUST_PARTICLES,
    ...RIBBON.coordinates,
    ...GUIDE,
  ];
  const projectedGalactic = galacticCoordinatesToHorizontal(date, location, allGalacticCoordinates);
  let cursor = 0;
  const milkyParticles = projectedGalactic.slice(cursor, cursor += MILKY_PARTICLES.length).map((point) => ({
    position: worldPosition(point),
    altitude: point.altitude,
    brightness: point.brightness,
    size: point.size,
    color: [
      .63 + .34 * point.warmth,
      .74 + .1 * point.warmth,
      .98 - .32 * point.warmth,
    ],
  }));
  const dust = projectedGalactic.slice(cursor, cursor += DUST_PARTICLES.length).map((point) => ({
    position: worldPosition(point, CELESTIAL_RADIUS - .35),
    altitude: point.altitude,
    opacity: point.opacity,
    size: point.size,
  }));
  const ribbon = buildRibbon(projectedGalactic.slice(cursor, cursor += RIBBON.coordinates.length));
  const guide = projectedGalactic.slice(cursor, cursor + GUIDE.length).map((point) => ({
    ...point,
    position: worldPosition(point, CELESTIAL_RADIUS - .6),
  }));

  const projectedStars = horizontalStars(stars, date, location).map((star) => ({
    ...star,
    position: worldPosition(star, CELESTIAL_RADIUS - 1.2),
    color: colorFromHex(spectralColor(star.spectral)),
    size: Math.max(2.4, Math.min(9.5, 7.7 - star.mag * 1.25)),
  }));
  const starsById = new Map(projectedStars.map((star) => [String(star.id), star]));
  const segments = constellationSegments(constellations, starsById).map(({ constellation, from, to }) => ({
    constellationId: constellation.id,
    from: from.position,
    to: to.position,
  }));
  const coreHorizontal = galacticCorePosition(date, location);
  const core = {
    name: "Galactic Core",
    ...coreHorizontal,
    position: worldPosition(coreHorizontal, CELESTIAL_RADIUS - 2.1),
  };
  const planetTargets = planets
    .filter((planet) => planet.body !== "Sun"
      && Number.isFinite(planet.altitude)
      && Number.isFinite(planet.azimuth)
      && (planet.nakedEye || planet.body === "Moon"))
    .map((planet) => {
      const horizontal = {
        ...planet,
        altitude: Number.isFinite(planet.geometricAltitude) ? planet.geometricAltitude : planet.altitude,
      };
      return {
        name: planet.name,
        type: "planet",
        magnitude: planet.magnitude,
        position: worldPosition(horizontal, CELESTIAL_RADIUS - 1.6),
        color: planet.body === "Moon" ? [1, .92, .72] : [.96, .78, .48],
        size: planet.body === "Moon" ? 10 : Math.max(4.5, Math.min(9, 7 - (Number(planet.magnitude) || 0) * .45)),
      };
    });
  return {
    date,
    location,
    radius: CELESTIAL_RADIUS,
    core,
    milkyWay: { particles: milkyParticles, dust, ribbon, guide },
    stars: projectedStars,
    planets: planetTargets,
    constellations: {
      segments,
      labels: constellationLabels(constellations, starsById),
    },
    targets: [
      { name: core.name, type: "core", position: core.position },
      ...projectedStars.filter((star) => star.mag <= 1.35).map((star) => ({
        name: star.name,
        type: "star",
        magnitude: star.mag,
        position: star.position,
      })),
      ...planetTargets,
    ],
  };
}
