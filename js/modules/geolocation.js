const ERROR_MESSAGES = {
  1: "Vous avez refusé l’accès à votre position. Vous pouvez choisir un point sur la carte.",
  2: "Votre position est temporairement indisponible. Essayez la carte ou la recherche.",
  3: "La localisation a pris trop de temps. Réessayez ou recherchez un lieu.",
};

export function locateUser(options = {}) {
  if (!("geolocation" in navigator)) {
    return Promise.reject(new Error("La géolocalisation n’est pas disponible sur cet appareil."));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
        elevation: Number.isFinite(coords.altitude) ? coords.altitude : 0,
        accuracy: coords.accuracy,
        source: "geolocation",
        label: "Ma position",
      }),
      (error) => {
        const wrapped = new Error(ERROR_MESSAGES[error.code] || "Une erreur de localisation est survenue.");
        wrapped.code = error.code;
        reject(wrapped);
      },
      {
        enableHighAccuracy: true,
        timeout: options.timeout ?? 12000,
        maximumAge: options.maximumAge ?? 5 * 60 * 1000,
      },
    );
  });
}

export function validateCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error("La latitude doit être comprise entre −90 et 90 degrés.");
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error("La longitude doit être comprise entre −180 et 180 degrés.");
  }
  return { latitude: lat, longitude: lon, elevation: 0, source: "manual" };
}
