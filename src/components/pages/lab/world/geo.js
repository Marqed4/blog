// Small shared helpers for the 3D world, so each file does not carry its own copy:
// the map formula (real latitude and longitude to scene meters), the seeded random number
// makers, a point-in-polygon test, and the Brooklyn Bridge deck sizes that the bridge model,
// the cars and the people all have to agree on.

// ---- Map: the origin is the Statue of Liberty, +X is east, +Z is south, units are meters
export const LAT0 = 40.68925;
export const LON0 = -74.0445;
export function toXZ(lat, lon) {
  return { x: (lon - LON0) * 111320 * Math.cos((LAT0 * Math.PI) / 180), z: -(lat - LAT0) * 110540 };
}

// ---- The land mesh's own height: the ground, parks, people, the bridge ramp and the kaiju's feet
// on land all have to agree on it
export const LAND_Y = 1.2;

// ---- Seeded random numbers: the same seed gives the same numbers on every visit
// mulberry32: a small, fast generator with good spread
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Park-Miller: the older "multiply by 16807" generator. Kept because the boats use it, and
// switching would repaint their containers in different colors.
export function parkMiller(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---- Is the point (x, z) inside a polygon given as a list of [x, z]? (ray casting: count how
// many edges a line going right from the point crosses; an odd count means inside)
export function pointInPolygon(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    // Plain index reads: this runs millions of times while the trees are placed, and they are
    // much faster than destructuring
    const xi = polygon[i][0], zi = polygon[i][1];
    const xj = polygon[j][0], zj = polygon[j][1];
    const crosses = (zi > z) !== (zj > z);
    if (crosses && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ---- Brooklyn Bridge deck (meters). x along the bridge is measured from midspan.
export const BRIDGE = {
  manhattanTower: toXZ(40.707267, -73.998339),
  brooklynTower: toXZ(40.704102, -73.994359),
  half: 486.3 / 2, // midspan to each tower center
  side: 283, // tower center to anchorage face
  roadTower: 36.35, // roadway height at the towers
  roadMid: 40.3, // roadway height at midspan (the deck is cambered up)
  roadAnchor: 31, // roadway height where it reaches the anchorages
};

// Roadway height at distance x from midspan: a curve up to midspan between the towers, then a
// straight slope down to the anchorages
export function bridgeRoadY(x) {
  const ax = Math.abs(x);
  if (ax <= BRIDGE.half) return BRIDGE.roadTower + (BRIDGE.roadMid - BRIDGE.roadTower) * (1 - (ax / BRIDGE.half) ** 2);
  const t = Math.min((ax - BRIDGE.half) / BRIDGE.side, 1);
  return BRIDGE.roadTower + (BRIDGE.roadAnchor - BRIDGE.roadTower) * t;
}

// ---- Load a JSON data file once and share it. Several parts of the world read the same files
// (the trees and the people both read the Central Park files), and React's development mode
// mounts the world twice, so without this each file was downloaded 2 to 4 times. The promise is
// kept per address; if a download fails it is forgotten, so the next caller can try again.
const jsonCache = new Map();
export function loadJSON(url) {
  if (!jsonCache.has(url)) {
    const promise = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.json();
    });
    promise.catch(() => jsonCache.delete(url));
    jsonCache.set(url, promise);
  }
  return jsonCache.get(url);
}
