// Central Park's trees: one InstancedMesh of simple cone-ish crowns on short trunks,
// scattered inside the real park boundary (public/world/nyc/central_park.json, OSM
// data, see the file's own "source" field for the credit line). Built as new files
// only, world.js wires this in (see Bobbert's split), this file never touches it.
//
// Exported:
//   buildTrees(options) -> { group, ready, setQuality(q) }
//     group: a THREE.Group, empty until ready resolves, then holds the InstancedMesh.
//     ready: a Promise that resolves once the mesh is built and added to the group.
//     setQuality(q): q is 0 (full), 1 (reduced, ~60%) or 2 (low, ~30%), cuts mesh.count.
//   generateForest(parkData, seed, maxCount): pure, no THREE, used by the node test.
//   pointInPolygon(x, z, polygon): pure, no THREE, used by the node test (the shared one
//     from geo.js, passed through so the test can still import it from here).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, pointInPolygon, loadJSON, LAND_Y } from "./geo.js";

export { pointInPolygon };

const PARK_DATA_URL = "/world/nyc/central_park.json";
const PATHS_URL = "/world/nyc/central_park_paths.json";
const MAX_INSTANCES = 15000;
const QUALITY_FACTOR = { 0: 1, 1: 0.6, 2: 0.3 };

// The forest uses the seeded mulberry32 generator from geo.js, so the same seed always lays
// out the same forest: no Math.random anywhere in generation.

// Inside the park boundary and outside every hole (water, lawn, ballfield). Each hole
// is { kind, name, points }; kind lets the scene draw water/grass differently per hole,
// trees only care that any hole at all blocks a tree.
function insidePark(x, z, parkData) {
  if (!pointInPolygon(x, z, parkData.boundary)) return false;
  for (const hole of parkData.holes) {
    // Quick reject first: a point outside a hole's bounding box cannot be inside the hole, so the
    // full point-in-polygon test only runs for the few holes right around the point
    const box = hole.box || (hole.box = boxOf(hole.points));
    if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue;
    if (pointInPolygon(x, z, hole.points)) return false;
  }
  return true;
}

// The smallest axis-aligned rectangle around a polygon (a list of [x, z])
function boxOf(points) {
  const box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const [x, z] of points) {
    if (x < box.minX) box.minX = x;
    if (x > box.maxX) box.maxX = x;
    if (z < box.minZ) box.minZ = z;
    if (z > box.maxZ) box.maxZ = z;
  }
  return box;
}

// Keeps trees off the park's walking paths (central_park_paths.json, from OpenStreetMap), so the
// paths show as open lanes and the people walking them are not hidden under the leaves.
// The path segments are sorted into a grid of 25 m squares, so each tree only checks the few
// segments near it. Returns a function: is (x, z) closer than PATH_CLEAR meters to a path?
const PATH_CLEAR = 7;
const GRID = 25;
function makePathCheck(paths) {
  const grid = new Map();
  const key = (gx, gz) => `${gx},${gz}`;
  paths.forEach((line) => {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const seg = [line[i], line[i + 1], line[i + 2], line[i + 3]];
      const x0 = Math.floor((Math.min(seg[0], seg[2]) - PATH_CLEAR) / GRID), x1 = Math.floor((Math.max(seg[0], seg[2]) + PATH_CLEAR) / GRID);
      const z0 = Math.floor((Math.min(seg[1], seg[3]) - PATH_CLEAR) / GRID), z1 = Math.floor((Math.max(seg[1], seg[3]) + PATH_CLEAR) / GRID);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const k = key(gx, gz);
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(seg);
        }
      }
    }
  });
  return (x, z) => {
    const segs = grid.get(key(Math.floor(x / GRID), Math.floor(z / GRID)));
    if (!segs) return false;
    return segs.some(([ax, az, bx, bz]) => {
      // Distance from the point to the segment, using the closest point along it
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, (dx * dx) + (dz * dz))));
      const px = ax + (t * dx) - x, pz = az + (t * dz) - z;
      return (px * px) + (pz * pz) < PATH_CLEAR * PATH_CLEAR;
    });
  };
}

// Scatters up to maxCount trees inside the park, skipping holes. Pure function (no
// THREE, no fetch), so the node test can call it directly on the real park data.
// Each tree: { x, z, rotation, heightScale, radialScale, kind, tint }.
// kind: "bare" (~40%, December branches), "evergreen" (~15%), "green" (~45%, mixed
// late-fall greens). tint: 0..1, used to vary the shade within its kind.
// Random points are thrown into the boundary's bounding box and the ones that miss are
// thrown away; it stops after maxCount * 25 tries in total, so it always ends.
export function generateForest(parkData, seed, maxCount = MAX_INSTANCES) {
  const rand = mulberry32(seed);
  const nearPath = parkData.paths ? makePathCheck(parkData.paths) : () => false;
  const xs = parkData.boundary.map((p) => p[0]);
  const zs = parkData.boundary.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const trees = [];
  const maxAttempts = maxCount * 25;
  let attempts = 0;
  while (trees.length < maxCount && attempts < maxAttempts) {
    attempts += 1;
    const x = minX + rand() * (maxX - minX);
    const z = minZ + rand() * (maxZ - minZ);
    if (!insidePark(x, z, parkData)) continue;
    // The kind roll is drawn before the path check on purpose: moving it would shift every
    // later random number and lay out a different forest
    const roll = rand();
    if (nearPath(x, z)) continue;
    const kind = roll < 0.4 ? "bare" : roll < 0.55 ? "evergreen" : "green";
    trees.push({
      x,
      z,
      rotation: rand() * Math.PI * 2,
      heightScale: 12 + rand() * 13, // real height in meters, 12 to 25
      radialScale: 0.85 + rand() * 0.3,
      kind,
      tint: rand(),
    });
  }
  return trees;
}

// One tree's color for its kind + tint (0..1 within the kind), written into the color "out".
export function colorFor(kind, tint, out) {
  if (kind === "bare") {
    // Grey-brown bare branches, a December silhouette, not foliage.
    return out.setHSL(0.08 + tint * 0.03, 0.18 + tint * 0.1, 0.32 + tint * 0.12);
  }
  if (kind === "evergreen") {
    return out.setHSL(0.33 + tint * 0.03, 0.45 + tint * 0.15, 0.16 + tint * 0.08);
  }
  // Mixed late-fall green/olive, a range of warmth and brightness
  return out.setHSL(0.24 + tint * 0.12, 0.35 + tint * 0.25, 0.26 + tint * 0.14);
}

// One shared low-poly tree: a cylinder trunk (brown vertex color) plus an icosahedron
// crown (white vertex color, so instanceColor below fully controls the crown's actual
// shade per tree). Detail 0 icosahedron, camera altitude over the park (300-700m per
// the TOUR) means silhouettes matter far more than trunk or crown detail.
const BASE_TRUNK_HEIGHT = 6;
const BASE_CROWN_RADIUS = 6;
export const BASE_TOTAL_HEIGHT = BASE_TRUNK_HEIGHT + BASE_CROWN_RADIUS * 1.3;

// Exported so the node test can read the real triangle count straight from the
// library, instead of guessing it by hand.
export function buildTreeGeometry() {
  const toNonIndexed = (g) => (g.index ? g.toNonIndexed() : g);
  // Give every vertex of a part the same vertex color
  const paint = (g, color) => {
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i += 1) {
      color.toArray(colors, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  };
  const trunk = toNonIndexed(new THREE.CylinderGeometry(0.35, 0.55, BASE_TRUNK_HEIGHT, 5));
  trunk.translate(0, BASE_TRUNK_HEIGHT / 2, 0);
  paint(trunk, new THREE.Color(0.32, 0.22, 0.14));

  const crown = toNonIndexed(new THREE.IcosahedronGeometry(BASE_CROWN_RADIUS, 0));
  crown.translate(0, BASE_TRUNK_HEIGHT + BASE_CROWN_RADIUS * 0.7, 0);
  paint(crown, new THREE.Color(1, 1, 1));

  return mergeGeometries([trunk, crown], false);
}

// The park's open ground, drawn as flat shapes just above the land so they show from the air:
// lakes and the Reservoir as dark glossy water, the Great Lawn and Sheep Meadow as winter grass,
// and the ballfields as worn grass with dusty infields. Flat (no waves), so they never dip under
// the land; drawn slightly in front of it so they do not flicker from high up.
const SURFACES = {
  water: { y: 1.7, material: () => new THREE.MeshLambertMaterial({ color: "#4a7584", polygonOffset: true, polygonOffsetFactor: -4 }) },
  lawn: { y: 1.5, material: () => new THREE.MeshLambertMaterial({ color: "#6f7a4a", polygonOffset: true, polygonOffsetFactor: -2 }) },
  ballfield: { y: 1.55, material: () => new THREE.MeshLambertMaterial({ color: "#7d7a52", polygonOffset: true, polygonOffsetFactor: -3 }) },
};
function buildParkSurfaces(parkData) {
  const out = [];
  for (const [kind, look] of Object.entries(SURFACES)) {
    // ShapeGeometry works in a flat XY plane, so each ring is drawn as (x, -z), then laid down flat
    const shapes = (parkData.holes || [])
      .filter((h) => h.kind === kind && h.points && h.points.length > 2)
      .map((h) => new THREE.Shape(h.points.map(([x, z]) => new THREE.Vector2(x, -z))));
    if (!shapes.length) continue;
    const geo = new THREE.ShapeGeometry(shapes);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, look.material());
    mesh.position.y = look.y;
    mesh.name = `central-park-${kind}`;
    out.push(mesh);
  }
  return out;
}

// Builds the group right away (empty), kicks off the async fetch + instance build,
// resolves "ready" once the mesh is in the group. setQuality can be called any time;
// if the mesh is not built yet it just remembers the choice for when it is.
export function buildTrees(options = {}) {
  const group = new THREE.Group();
  group.name = "central-park-trees";
  let mesh = null;
  let pendingQuality = 0;
  let total = 0;

  const setQuality = (q) => {
    pendingQuality = q;
    if (!mesh) return;
    const factor = QUALITY_FACTOR[q] ?? 1;
    mesh.count = Math.max(1, Math.round(total * factor));
  };

  const ready = (async () => {
    // A copy of the shared park data, so adding the paths below never changes what other files see
    const parkData = { ...(await loadJSON(options.dataUrl || PARK_DATA_URL)) };
    // The walking paths, so trees leave them open (optional: without them trees go anywhere)
    try {
      parkData.paths = (await loadJSON(PATHS_URL)).paths;
    } catch {
      // No paths file: the forest just covers the paths too
    }
    const seed = options.seed ?? 20261225;
    const maxCount = options.maxCount ?? MAX_INSTANCES;
    const trees = generateForest(parkData, seed, maxCount);
    total = trees.length;

    const geometry = buildTreeGeometry();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, fog: true });
    mesh = new THREE.InstancedMesh(geometry, material, total);
    mesh.name = "central-park-trees-mesh";

    // Scratch objects, reused for every tree
    const matrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < total; i += 1) {
      const t = trees[i];
      quat.setFromAxisAngle(up, t.rotation);
      const yScale = t.heightScale / BASE_TOTAL_HEIGHT;
      scale.set(t.radialScale, yScale, t.radialScale);
      matrix.compose(pos.set(t.x, LAND_Y, t.z), quat, scale);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, colorFor(t.kind, t.tint, color));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    setQuality(pendingQuality);
    group.add(mesh);
    buildParkSurfaces(parkData).forEach((m) => group.add(m));
  })();

  return { group, ready, setQuality };
}
