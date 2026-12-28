// More greenery around the harbor: the smaller parks, gardens, lawns and woods of Lower
// Manhattan, the Brooklyn waterfront and Governors Island, planted the same way as Central Park
// (see trees.js) but from one file with many small pieces: public/world/nyc/parks.json.
// Each piece is { name, kind, area, trees, boundary, holes }. The file is OpenStreetMap data, already
// clipped to land and with Central Park, Liberty Island and the buildings cut out, so trees never
// grow through a roof. "trees" is how many to plant in that piece.
//
// buildGreenery(options) -> { group, ready, setQuality(q) }, the same shape as buildTrees.
import * as THREE from "three";
import { loadJSON, LAND_Y } from "./geo.js";
import { generateForest, buildTreeGeometry, colorFor, BASE_TOTAL_HEIGHT } from "./trees.js";

const DATA_URL = "/world/nyc/parks.json";
const QUALITY_FACTOR = { 0: 1, 1: 0.6, 2: 0.3 };
const SEED = 20261227;

// Flat grass under the trees, drawn just above the land so it shows from the air. Slightly
// greener than Central Park's lawns, and polygonOffset keeps it from flickering against the land.
function buildGrass(parks) {
  const shapes = parks.map((p) => {
    // ShapeGeometry works in a flat XY plane, so each point is drawn as (x, -z), then laid down flat
    const shape = new THREE.Shape(p.boundary.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const h of p.holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    return shape;
  });
  const geo = new THREE.ShapeGeometry(shapes);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: "#6d8442", polygonOffset: true, polygonOffsetFactor: -1.5 }));
  mesh.position.y = 1.35;
  mesh.name = "city-grass";
  return mesh;
}

export function buildGreenery(options = {}) {
  const group = new THREE.Group();
  group.name = "city-greenery";
  let mesh = null;
  let pendingQuality = 0;
  let total = 0;

  const setQuality = (q) => {
    pendingQuality = q;
    if (!mesh) return;
    mesh.count = Math.max(1, Math.round(total * (QUALITY_FACTOR[q] ?? 1)));
  };

  const ready = (async () => {
    const data = await loadJSON(options.dataUrl || DATA_URL);
    const parks = data.parks;
    // One forest per piece. Each piece gets its own seed, so adding a piece never moves the others' trees.
    const trees = [];
    parks.forEach((p, i) => {
      if (p.trees < 1) return;
      const park = { boundary: p.boundary, holes: p.holes.map((points) => ({ kind: "hole", points })) };
      for (const t of generateForest(park, SEED + i, p.trees)) trees.push(t);
    });
    total = trees.length;

    mesh = new THREE.InstancedMesh(buildTreeGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, fog: true }), Math.max(1, total));
    mesh.name = "city-greenery-trees";
    // Scratch objects, reused for every tree
    const matrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    trees.forEach((t, i) => {
      quat.setFromAxisAngle(up, t.rotation);
      // City park trees are a bit smaller than Central Park's: 9 to 20 m instead of 12 to 25
      const height = 9 + ((t.heightScale - 12) / 13) * 11;
      scale.set(t.radialScale, height / BASE_TOTAL_HEIGHT, t.radialScale);
      matrix.compose(pos.set(t.x, LAND_Y, t.z), quat, scale);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, colorFor(t.kind, t.tint, color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    setQuality(pendingQuality);
    group.add(buildGrass(parks));
    group.add(mesh);
  })();

  return { group, ready, setQuality };
}
