let constellationsPromise;

export function loadConstellations() {
  if (!constellationsPromise) {
    const url = new URL("../../data/constellations.json", import.meta.url);
    constellationsPromise = fetch(url).then((response) => {
      if (!response.ok) throw new Error("Tracés de constellations indisponibles.");
      return response.json();
    });
  }
  return constellationsPromise;
}

export function constellationSegments(constellations, starsById) {
  return constellations.flatMap((constellation) => constellation.lines.map(([fromId, toId]) => ({
    constellation,
    from: starsById.get(String(fromId)),
    to: starsById.get(String(toId)),
  })).filter((line) => line.from && line.to));
}
