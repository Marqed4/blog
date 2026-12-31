// The NYC skyline for the harbor world: real building footprints and roof heights from
// NYC Open Data (built in city-worker.js), the shoreline as flat land, and a shader that
// gives every building a sunset look without any texture downloads:
//   - a material per building (limestone, brick, concrete, or glass for most tall towers)
//   - a window grid from the wall's own meters (3.6 m floors), some windows lit warm
//   - the low sun on the faces turned toward it, cool sky light on the others
//   - glass reflects the sunset sky and catches the sun
//   - darker toward the street, and the scene's haze over distance
import * as THREE from "three";
import { loadJSON, LAND_Y } from "./geo.js";

// ---- Kaiju damage (Element 3D button): buildings collapse into low rubble piles.
// A building is wrecked if its center is near a point of the kaiju's trail (where it walked) or
// inside a blast (where its breath hit). Each blast and trail point has the time it happened, so
// buildings fall over about 1.5 s instead of popping. uWreck (0..1) scales everything, so the
// city can rise back when the event ends. uWreckBox is a rectangle around all the damage, so
// the many buildings far away skip the loops entirely.
const WRECK_TRAIL = 96; // trail points (x, z, time): its feet every 20 m walked, and its tail as it sweeps
const WRECK_BLASTS = 48; // breath hits (x, z, radius, time); the oldest is replaced when full (the big breath adds 16)
const vertexShader = `
  attribute vec2 seed;
  attribute vec2 center;
  uniform vec3 uTrail[${WRECK_TRAIL}];
  uniform vec4 uBlasts[${WRECK_BLASTS}];
  uniform vec4 uWreckBox;
  uniform float uWreck, uWreckClock, uTrailR;
  varying vec3 vWorld; varying vec2 vUv; varying vec2 vSeed; varying float vRuin;
  #include <fog_pars_vertex>
  float hashV(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main(){
    vUv = uv; vSeed = seed;
    vec3 p = position;
    vRuin = 0.0;
    if (uWreck > 0.001 && center.x > uWreckBox.x && center.x < uWreckBox.z && center.y > uWreckBox.y && center.y < uWreckBox.w) {
      float ruin = 0.0;
      for (int i = 0; i < ${WRECK_TRAIL}; i++) {
        vec3 tp = uTrail[i];
        if (tp.z < 0.0) continue;
        float d = length(center - tp.xy);
        ruin = max(ruin, smoothstep(uTrailR, uTrailR * 0.55, d) * clamp((uWreckClock - tp.z) / 1.5, 0.0, 1.0));
      }
      for (int i = 0; i < ${WRECK_BLASTS}; i++) {
        vec4 b = uBlasts[i];
        if (b.w < 0.0) continue;
        float d = length(center - b.xy);
        ruin = max(ruin, smoothstep(b.z, b.z * 0.5, d) * clamp((uWreckClock - b.w) / 1.5, 0.0, 1.0));
      }
      ruin *= uWreck;
      vRuin = ruin;
      // Fall: everything above a low rubble height drops to it; on the way down the building
      // leans and slides a little, so it reads as toppling, not shrinking
      float rubble = 1.2 + 2.0 + 6.0 * hashV(center);
      float lean = ruin * (1.0 - ruin) * 4.0 * clamp(p.y / 80.0, 0.0, 1.0);
      p.x += (hashV(center + 3.1) - 0.5) * 30.0 * lean;
      p.z += (hashV(center + 7.7) - 0.5) * 30.0 * lean;
      p.y = mix(p.y, min(p.y, rubble), ruin);
    }
    vec4 w = modelMatrix * vec4(p, 1.0);
    vWorld = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const fragmentShader = `
  uniform vec3 sunDir, sunCol, skyTop, skyHor, ambSky; uniform float uTime, litBoost;
  varying vec3 vWorld; varying vec2 vUv; varying vec2 vSeed; varying float vRuin;
  #include <fog_pars_fragment>
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    // Flat face normal from screen derivatives, turned to face the camera
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    vec3 v = normalize(cameraPosition - vWorld);
    if (dot(n, v) < 0.0) n = -n;
    float roof = step(0.7, n.y);
    float sd = vSeed.x, h = vSeed.y;

    // Material per building
    bool glass = h > 70.0 ? sd > 0.25 : sd > 0.86;
    vec3 base = sd < 0.25 ? vec3(0.66, 0.56, 0.45)       // limestone
              : sd < 0.6 ? vec3(0.55, 0.3, 0.22)         // brick
              : sd < 0.86 ? vec3(0.5, 0.49, 0.47)        // concrete
              : vec3(0.3, 0.36, 0.42);                    // glass
    if (glass) base = mix(vec3(0.22, 0.28, 0.34), vec3(0.36, 0.38, 0.4), fract(sd * 13.7));
    base *= 0.85 + 0.3 * fract(sd * 91.3);

    // Window grid: columns and floors in meters, softened when far away so it never shimmers
    vec2 cellSize = glass ? vec2(1.6, 3.6) : vec2(3.0, 3.6);
    vec2 g = vUv / cellSize;
    vec2 cell = floor(g), f = fract(g);
    float blur = clamp(max(fwidth(g.x), fwidth(g.y)) * 1.5, 0.0, 1.0);
    float win = glass ? 1.0 - smoothstep(0.92, 0.98, f.y) * 0.8
                      : step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.86);
    win = mix(win, glass ? 0.85 : 0.42, blur);
    win *= step(4.0, vUv.y) * (1.0 - roof);                   // no windows at street level or on roofs
    float lit = step(hash(cell + sd * 517.0), 0.02 + litBoost) * win;
    // Far away single windows are smaller than a pixel, and their plain average turns a tower into
    // a flat orange wall. So the far view uses a coarser grid instead (each cell 4 by 4 windows):
    // some cells are lit as one point of light, which still reads as windows from across the
    // harbor. Only at the very far end does that grid blur into an average too.
    vec2 g4 = g / 4.0;
    vec2 f4 = fract(g4);
    float blur4 = clamp(max(fwidth(g4.x), fwidth(g4.y)) * 1.5, 0.0, 1.0);
    float spot = step(0.3, f4.x) * step(f4.x, 0.7) * step(0.35, f4.y) * step(f4.y, 0.75);
    float far = step(hash(floor(g4) + sd * 91.0), 0.02 + litBoost) * mix(spot, 0.16, blur4);
    lit = mix(lit, far * step(4.0, vUv.y) * (1.0 - roof), blur);

    // Light: the sun on the faces turned toward it, plus the sky's fill light (set by the time of
    // day: warm at sunset, dim blue at night), weaker on faces that point down; darker near the street
    float sun = max(dot(n, sunDir), 0.0);
    vec3 amb = ambSky * mix(0.45, 1.0, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)) * 0.6;
    float ao = mix(0.45, 1.0, smoothstep(0.0, 40.0, vWorld.y));
    vec3 wallCol = glass ? base : mix(base, base * 0.35, win * 0.7); // window glass is darker than the wall
    vec3 c = wallCol * (amb * 0.55 + sunCol * sun * 0.95) * ao;

    // Glass and window panes reflect the sky and the sun
    vec3 r = reflect(-v, n);
    vec3 skyc = mix(skyHor, skyTop, smoothstep(0.0, 0.5, r.y));
    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    float refl = (glass ? 0.55 : 0.25 * win) * (0.35 + 0.65 * fres) * (1.0 - roof);
    c = mix(c, skyc * 0.9, refl);
    c += sunCol * pow(max(dot(r, sunDir), 0.0), 180.0) * 2.2 * refl;

    // Lit windows glow warm
    c += vec3(1.0, 0.72, 0.38) * lit * (0.9 + 0.3 * hash(cell + 3.0));

    // Roofs: dark tar and gravel
    c = mix(c, vec3(0.2, 0.19, 0.18) * (amb + sunCol * sun * 0.6), roof);

    // Wrecked buildings: scorched dark rubble with embers glowing and flickering in the cracks
    if (vRuin > 0.001) {
      c = mix(c, vec3(0.07, 0.06, 0.05) * (amb + sunCol * sun * 0.5), vRuin * 0.85);
      float ember = step(0.86, hash(floor(vWorld.xz * 0.7) + floor(uTime * 3.0)));
      c += vec3(1.0, 0.38, 0.08) * ember * vRuin * (0.6 + 0.4 * sin(uTime * 9.0 + vWorld.x));
    }

    gl_FragColor = vec4(c, 1.0);
    #include <fog_fragment>
  }`;

// ---- Controls for the kaiju damage, used by world.js:
//   tick(dt)          advance the damage clock (call every frame while there is damage)
//   trail(x, z, key)  the kaiju (its feet, or a point on its tail) is here; each key adds a point
//                     every 20 m it moves
//   blast(x, z, r)    its breath hit here, wreck everything within r meters
//   setAmount(a)      0..1, how wrecked the city looks (1 during the attack, fade to 0 to rebuild)
//   reset()           forget all damage (after the city has risen back)
function makeWreck(material) {
  const u = material.uniforms;
  let nextTrail = 0, nextBlast = 0;
  // Where each key (feet, tail points) last added a trail point
  const lastTrail = {};
  // Grow the damage rectangle to include (x, z) plus a margin
  const grow = (x, z, r) => {
    const box = u.uWreckBox.value;
    if (box.x === 0 && box.z === 0) box.set(x - r, z - r, x + r, z + r);
    else box.set(Math.min(box.x, x - r), Math.min(box.y, z - r), Math.max(box.z, x + r), Math.max(box.w, z + r));
  };
  return {
    tick: (dt) => { u.uWreckClock.value += dt; },
    trail: (x, z, key = "feet") => {
      const last = lastTrail[key];
      if (last && Math.hypot(x - last[0], z - last[1]) < 20) return;
      lastTrail[key] = [x, z];
      u.uTrail.value[nextTrail % WRECK_TRAIL].set(x, z, u.uWreckClock.value);
      nextTrail++;
      grow(x, z, u.uTrailR.value);
    },
    blast: (x, z, r) => {
      u.uBlasts.value[nextBlast % WRECK_BLASTS].set(x, z, r, u.uWreckClock.value);
      nextBlast++;
      grow(x, z, r);
    },
    setAmount: (a) => { u.uWreck.value = a; },
    reset: () => {
      u.uTrail.value.forEach((v) => v.set(0, 0, -1));
      u.uBlasts.value.forEach((v) => v.set(0, 0, 0, -1));
      u.uWreckBox.value.set(0, 0, 0, 0);
      u.uWreck.value = 0;
      nextTrail = 0;
      nextBlast = 0;
      for (const k in lastTrail) delete lastTrail[k];
    },
  };
}

// The buildings are worked out in a background thread (city-worker.js) from two big files:
// buildings.json (every building in the harbor core) and tall.json (buildings over 50 ft in the
// rest of the city, so the high views show all five boroughs). The finished arrays are kept here,
// so if the world is built again (React mounts it twice while developing) the work and the
// downloads are not repeated.
let buildingsPromise = null;
function buildBuildings() {
  if (!buildingsPromise) {
    buildingsPromise = new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./city-worker.js", import.meta.url));
      worker.onmessage = ({ data }) => {
        worker.terminate();
        // The worker reports a failed download as { error } (see city-worker.js), so the world can
        // carry on without buildings and a later visit to the page tries again
        if (data.error) { buildingsPromise = null; reject(new Error(data.error)); } else resolve(data);
      };
      worker.onerror = (e) => { worker.terminate(); buildingsPromise = null; reject(e); };
      worker.postMessage({ urls: ["/world/nyc/buildings.json", "/world/nyc/tall.json"].map((u) => new URL(u, window.location.origin).href) });
    });
  }
  return buildingsPromise;
}

export function buildCity({ sunDir, sunCol, skyTop, skyHor, shared }) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      sunDir: { value: sunDir }, sunCol: { value: sunCol }, skyTop: { value: skyTop }, skyHor: { value: skyHor },
      litBoost: { value: 0 }, ambSky: { value: new THREE.Color("#ffe9d0") },
    }]),
    vertexShader, fragmentShader,
  });
  // Kaiju damage uniforms (see the vertex shader): empty to start (time -1 means unused)
  material.uniforms.uTrail = { value: Array.from({ length: WRECK_TRAIL }, () => new THREE.Vector3(0, 0, -1)) };
  material.uniforms.uBlasts = { value: Array.from({ length: WRECK_BLASTS }, () => new THREE.Vector4(0, 0, 0, -1)) };
  material.uniforms.uWreckBox = { value: new THREE.Vector4(0, 0, 0, 0) };
  material.uniforms.uWreck = { value: 0 };
  material.uniforms.uWreckClock = { value: 0 };
  material.uniforms.uTrailR = { value: 55 };
  material.uniforms.uTime = shared.uTime;
  material.uniforms.sunDir.value = sunDir;

  // Land: all five boroughs as flat ground just above the water, painted with every one of
  // the city's ~1.08 million building footprints (ground.webp), so the high views show the
  // whole street grid. The map covers a fixed square in local meters (ground.json).
  // The 1.8 MB version (4k) loads first everywhere, so the first view is not waiting on the full
  // 4.8 MB map; on big screens the sharp map replaces it once the city is built (see below)
  const loadGround = (url) => {
    const t = new THREE.TextureLoader().load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const ground = loadGround("/world/nyc/ground-4k.webp");
  // The low sun barely lights flat ground, so the map also glows a little on its own (emissive),
  // warm like the haze, which keeps the street grid readable from high up
  const landMat = new THREE.MeshLambertMaterial({ map: ground, color: "#ffffff", emissive: "#f3d2b0", emissiveMap: ground, emissiveIntensity: 0.75 });
  // What this returns; land is filled in once the ground has loaded (the world uses it to tell
  // a click on the water from a click on land)
  const out = { group, material, ready: null, land: null, wreck: makeWreck(material) };
  out.ready = Promise.all([
    Promise.all([loadJSON("/world/nyc/land_all.json"), loadJSON("/world/nyc/ground.json")]).then(([rings, box]) => {
      const shapes = rings.map((ring) => new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))));
      const geo = new THREE.ShapeGeometry(shapes);
      geo.rotateX(-Math.PI / 2); // shape (x, -z) in the XY plane -> ground (x, z) in the XZ plane
      // Map coordinates: where each ground point falls on the footprint map
      const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        uv[i * 2] = (p.getX(i) - box.minX) / (box.maxX - box.minX);
        uv[i * 2 + 1] = 1 - (p.getZ(i) - box.minZ) / (box.maxZ - box.minZ);
      }
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      const land = new THREE.Mesh(geo, landMat);
      land.position.y = LAND_Y;
      group.add(land);
      out.land = land;
    }),
    buildBuildings().then((data) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(data.pos, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(data.uv, 2));
      geo.setAttribute("seed", new THREE.BufferAttribute(data.seed, 2));
      geo.setAttribute("center", new THREE.BufferAttribute(data.center, 2));
      geo.setIndex(new THREE.BufferAttribute(data.index, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      group.add(mesh);
      return data.count;
    }),
  ]);
  // Big screens: swap in the sharp ground map once everything else has loaded
  if (window.innerWidth >= 900) {
    out.ready.then(() => {
      const sharp = new THREE.TextureLoader().load("/world/nyc/ground.webp", () => {
        sharp.colorSpace = THREE.SRGBColorSpace;
        sharp.anisotropy = 8;
        landMat.map = sharp;
        landMat.emissiveMap = sharp;
        landMat.needsUpdate = true;
        ground.dispose();
      });
    }).catch(() => {});
  }
  return out;
}
