// Statue of Liberty for the harbor world. The model (statue, granite pedestal and the 11 point
// star of Fort Wood) was built from scratch in Blender and saved as a small Draco compressed GLB.
// Real sizes from the National Park Service "Statue Statistics" page: copper figure 46 m heel to torch,
// pedestal 27 m on a 20 m foundation, about 93 m from the ground to the torch. The model is already in
// meters, so it is not scaled here. It stands at the world origin and faces southeast toward the Narrows.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { loadJSON, mulberry32, pointInPolygon } from "./geo.js";
import { buildTreeGeometry, BASE_TOTAL_HEIGHT } from "./trees.js";

const MODEL_URL = "/world/models/liberty.glb";
const DRACO_PATH = "/world/draco/";

// Compass bearing the statue faces (0 = north, 90 = east). NPS only says "southeast", so this is approximate.
const FACING_BEARING = 128;
// Liberty Island ground sits a little above the water (water is y = 0)
const GROUND_Y = 2.5;

export function loadLiberty() {
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_PATH);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  return new Promise((resolve, reject) => {
    loader.load(
      MODEL_URL,
      (gltf) => {
        const group = new THREE.Group();
        group.name = "liberty";
        group.add(gltf.scene);

        // The model faces +Z. Turning by (180 - bearing) points it along (sin b, 0, -cos b).
        group.rotation.y = THREE.MathUtils.degToRad(180 - FACING_BEARING);
        group.position.set(0, GROUND_Y, 0);

        gltf.scene.traverse((obj) => {
          if (!obj.isMesh) return;
          // Keep the torch flame bright even when the scene is dark
          if (obj.material && obj.material.name === "Flame") obj.material.toneMapped = false;
        });

        draco.dispose();
        // The statue plus the island around the fort (added when its outline has loaded), so the
        // statue stands on a real island instead of a dark slab
        const outer = new THREE.Group();
        outer.add(group);
        dressIsland().then((island) => outer.add(island)).catch(() => {});
        resolve(outer);
      },
      undefined,
      (err) => {
        draco.dispose();
        reject(err);
      }
    );
  });
}

// ---- Liberty Island around the model: the real island outline (land_all.json, the ring nearest
// the statue), covered with lawn, edged with a light granite seawall that goes down into the water
// (the model's own island block is dark and looked like a floating slab), and planted with trees
// outside the fort's star walls (which reach about 61 m from the statue).
const LAWN_Y = GROUND_Y + 0.05;
const FORT_R = 68;
function dressIsland() {
  return loadJSON("/world/nyc/land_all.json").then((rings) => {
    // The island: the ring whose closest point is nearest the statue
    let ring = null, best = Infinity;
    for (const r of rings) {
      const d = Math.min(...r.map(([x, z]) => Math.hypot(x, z)));
      if (d < best) { best = d; ring = r; }
    }
    const island = new THREE.Group();
    island.name = "liberty-island";
    if (!ring || best > 300) return island;

    // Lawn: the outline as a flat shape just above the model's ground
    const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    const lawnGeo = new THREE.ShapeGeometry(shape);
    lawnGeo.rotateX(-Math.PI / 2);
    const lawn = new THREE.Mesh(lawnGeo, new THREE.MeshLambertMaterial({ color: "#77954f", polygonOffset: true, polygonOffsetFactor: -2 }));
    lawn.position.y = LAWN_Y;
    island.add(lawn);

    // Seawall: a band of wall quads along the outline, from below the water up past the lawn
    const wall = [];
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i];
      const [x1, z1] = ring[(i + 1) % ring.length];
      wall.push(x0, -2, z0, x1, -2, z1, x1, LAWN_Y + 0.6, z1, x0, -2, z0, x1, LAWN_Y + 0.6, z1, x0, LAWN_Y + 0.6, z0);
    }
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wall, 3));
    wallGeo.computeVertexNormals();
    island.add(new THREE.Mesh(wallGeo, new THREE.MeshLambertMaterial({ color: "#d2c8b4", emissive: "#3a352c", side: THREE.DoubleSide })));

    // Trees: seeded spots inside the outline, at least 8 m from the shore, outside the fort
    const rand = mulberry32(1886); // the year the statue was dedicated
    const spots = [];
    for (let tries = 0; tries < 4000 && spots.length < 140; tries++) {
      const x = -280 + rand() * 450, z = -210 + rand() * 300;
      if (Math.hypot(x, z) < FORT_R || !pointInPolygon(x, z, ring)) continue;
      // keep off the shore: all four points 8 m away must be on the island too
      if (![[8, 0], [-8, 0], [0, 8], [0, -8]].every(([dx, dz]) => pointInPolygon(x + dx, z + dz, ring))) continue;
      spots.push([x, z, rand()]);
    }
    const trees = new THREE.InstancedMesh(buildTreeGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), scale = new THREE.Vector3(), at = new THREE.Vector3(), color = new THREE.Color();
    spots.forEach(([x, z, r], i) => {
      const h = 8 + r * 6; // 8 to 14 m tall, smaller than Central Park's
      const wide = 0.55 + r * 0.25;
      scale.set(wide, h / BASE_TOTAL_HEIGHT, wide);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r * 6.28);
      m.compose(at.set(x, LAWN_Y, z), q, scale);
      trees.setMatrixAt(i, m);
      trees.setColorAt(i, color.setHSL(0.24 + r * 0.06, 0.35, 0.22 + r * 0.08));
    });
    island.add(trees);
    return island;
  });
}
