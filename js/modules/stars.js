import { clamp } from "../utils/math.js";

let starsPromise;

export function loadStars() {
  if (!starsPromise) {
    const url = new URL("../../data/bright-stars.json", import.meta.url);
    starsPromise = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error("Catalogue d’étoiles indisponible.");
        return response.json();
      })
      .then((stars) => stars.map(prepareStar));
  }
  return starsPromise;
}

function prepareStar(star) {
  const A = globalThis.Astronomy;
  const hourToRad = A?.HOUR2RAD || Math.PI / 12;
  const degreeToRad = A?.DEG2RAD || Math.PI / 180;
  const ra = star.ra * hourToRad;
  const dec = star.dec * degreeToRad;
  const cosDec = Math.cos(dec);
  return { ...star, x: cosDec * Math.cos(ra), y: cosDec * Math.sin(ra), z: Math.sin(dec) };
}

export function horizontalStars(stars, date, location) {
  const A = globalThis.Astronomy;
  if (!A?.Rotation_EQJ_HOR) return [];
  const observer = new A.Observer(location.latitude, location.longitude, Number(location.elevation) || 0);
  const rotation = A.Rotation_EQJ_HOR(date, observer).rot;
  return stars.map((star) => {
    const north = rotation[0][0] * star.x + rotation[1][0] * star.y + rotation[2][0] * star.z;
    const west = rotation[0][1] * star.x + rotation[1][1] * star.y + rotation[2][1] * star.z;
    const up = rotation[0][2] * star.x + rotation[1][2] * star.y + rotation[2][2] * star.z;
    return {
      ...star,
      altitude: Math.asin(clamp(up, -1, 1)) * A.RAD2DEG,
      azimuth: (Math.atan2(-west, north) * A.RAD2DEG + 360) % 360,
    };
  });
}

export function spectralColor(spectral = "") {
  const type = spectral.trim().charAt(0).toUpperCase();
  return ({ O: "#b8c7ff", B: "#c7d3ff", A: "#e4e9ff", F: "#fff8ed", G: "#fff0cc", K: "#ffd19b", M: "#ffad88" })[type] || "#eef2ff";
}
