// Life for the harbor world: bird flocks, sunset clouds and sea animals.
// buildLife(shared) returns { group, update(dt, camera, energy, calm), fishJump(x, z),
// setQuality(q) }.
// Everything is instanced, so each kind of thing is a single draw call:
//   birds (all five flocks share one mesh), clouds (one mesh of camera-facing puffs),
//   dolphins, the whale, fish, splash drops and splash rings.
// Nothing tries to cover the whole city. Flocks and animals are kept close to the
// camera and moved ahead of it when it travels away, and the cloud field wraps
// around the camera like a tiled floor, so there is always something in view.
// The group must stay at the world origin (the shaders work in world space).
import * as THREE from "three";

const SUN_DIR = new THREE.Vector3(-0.85, 0.07, 0.53).normalize();
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;

// Shared scratch objects for turning a position and a heading into an instance matrix
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _s = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

// Point the model's +Z (its nose) along fwd, keep its back up, then roll it around the nose
function orient(mesh, i, pos, fwd, roll, scale) {
  _z.copy(fwd).normalize();
  _x.crossVectors(UP, _z);
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
  _x.normalize();
  _y.crossVectors(_z, _x);
  _m.makeBasis(_x, _y, _z);
  _q.setFromRotationMatrix(_m);
  _qr.setFromAxisAngle(AXIS_Z, roll);
  _q.multiply(_qr);
  _m.compose(pos, _q, _s.setScalar(scale));
  mesh.setMatrixAt(i, _m);
}

// Merge several geometries into one plain (non-indexed) geometry with positions and normals
function merge(list) {
  const pos = [], nor = [];
  for (let g of list) {
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}


// =====================================================================
// Birds: five flocks in one instanced mesh
// =====================================================================

// A small bird made of flat triangles: body, keel, tail fan and two wings with an elbow.
// x = right, y = up, z = forward (the beak). Per vertex: "wing" is how far out along
// the wing the point is (0 body, 1 tip) and "bend" marks the elbow (+1) and tip (-1)
// so gulls can hold the classic M-shaped wing while gliding.
function birdGeometry() {
  const P = [], W = [], B = [];
  const tri = (...pts) => pts.forEach((v) => { P.push(v[0], v[1], v[2]); W.push(v[3]); B.push(v[4]); });
  const nose = [0, 0, 0.55, 0, 0], tail = [0, 0, -0.42, 0, 0], keel = [0, 0.08, 0.05, 0, 0];
  tri(nose, [-0.1, 0, 0.02, 0, 0], tail);
  tri(nose, tail, [0.1, 0, 0.02, 0, 0]);
  tri(nose, keel, tail);
  tri([0, 0, -0.28, 0, 0], [-0.17, 0, -0.62, 0, 0], [0.17, 0, -0.62, 0, 0]);
  for (const s of [-1, 1]) {
    const rootF = [0.08 * s, 0, 0.17, 0, 0], rootB = [0.08 * s, 0, -0.14, 0, 0];
    const elbowF = [0.72 * s, 0, 0.13, 0.45, 1], elbowB = [0.68 * s, 0, -0.17, 0.45, 1];
    const tip = [1.6 * s, 0, -0.32, 1, -1];
    tri(rootF, elbowF, rootB);
    tri(rootB, elbowF, elbowB);
    tri(elbowF, tip, elbowB);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute("wing", new THREE.Float32BufferAttribute(W, 1));
  geo.setAttribute("bend", new THREE.Float32BufferAttribute(B, 1));
  return geo;
}

// The flocks. tint = color, tips = how dark the wing tips are, flap = wingbeat speed,
// glide = how much of the time it glides instead of flapping, bend = gull wing shape
const FLOCKS = [
  // Four gull groups, each circling its own spot near the camera, so there are gulls on both sides
  { kind: "gulls", n: 14, tint: [0.92, 0.88, 0.83], tips: 0.85, flap: 6.5, glide: 0.85, bend: 1, scale: 0.5 },
  { kind: "gulls", n: 12, tint: [0.88, 0.85, 0.81], tips: 0.85, flap: 6.5, glide: 0.85, bend: 1, scale: 0.5 },
  { kind: "gulls", n: 12, tint: [0.9, 0.87, 0.82], tips: 0.85, flap: 6.5, glide: 0.85, bend: 1, scale: 0.5 },
  { kind: "gulls", n: 10, tint: [0.86, 0.84, 0.8], tips: 0.85, flap: 6.5, glide: 0.85, bend: 1, scale: 0.5 },
  { kind: "murmuration", n: 380, tint: [0.1, 0.08, 0.07], tips: 0, flap: 24, glide: 0.15, bend: 0, scale: 0.32 },
  { kind: "darters", n: 50, tint: [0.16, 0.12, 0.1], tips: 0, flap: 17, glide: 0.35, bend: 0, scale: 0.24 },
  { kind: "geese", n: 27, tint: [0.2, 0.17, 0.14], tips: 0.3, flap: 4.5, glide: 0, bend: 0.25, scale: 0.95 },
  // Far flocks: 1 to 3 km away, they stay put while the camera travels, so there are always
  // birds out on the horizon. Bigger birds and wider flocks so they still read from that far.
  { kind: "murmuration", far: true, n: 220, size: 1.8, phase: 40, tint: [0.12, 0.1, 0.09], tips: 0, flap: 24, glide: 0.15, bend: 0, scale: 0.9 },
  { kind: "murmuration", far: true, n: 200, size: 1.5, phase: 95, tint: [0.12, 0.1, 0.09], tips: 0, flap: 24, glide: 0.15, bend: 0, scale: 0.9 },
  { kind: "gulls", far: true, n: 16, tint: [0.9, 0.87, 0.82], tips: 0.85, flap: 6.5, glide: 0.85, bend: 1, scale: 1.3 },
  { kind: "gulls", far: true, n: 16, tint: [0.88, 0.85, 0.81], tips: 0.85, flap: 6.5, glide: 0.85, bend: 1, scale: 1.3 },
];

function buildBirds(shared, clock) {
  const total = FLOCKS.reduce((sum, f) => sum + f.n, 0);
  const geo = birdGeometry();
  const tint = new Float32Array(total * 3), look = new Float32Array(total * 4);
  let start = 0;
  FLOCKS.forEach((f) => {
    f.start = start;
    for (let i = 0; i < f.n; i++) {
      const k = start + i, shade = rand(0.9, 1.05);
      tint.set(f.tint.map((c) => c * shade), k * 3);
      // look = wingbeat speed, glide amount, gull bend, random phase
      look.set([f.flap * rand(0.85, 1.15), f.glide, f.bend, rand(0, 6.28)], k * 4);
    }
    start += f.n;
  });
  geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 3));
  geo.setAttribute("aLook", new THREE.InstancedBufferAttribute(look, 4));
  const tips = new Float32Array(total);
  FLOCKS.forEach((f) => tips.fill(f.tips, f.start, f.start + f.n));
  geo.setAttribute("aTips", new THREE.InstancedBufferAttribute(tips, 1));

  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: `attribute float wing, bend, aTips; attribute vec3 aTint; attribute vec4 aLook;
      uniform float uClock, uEnergy; varying vec3 vColor;
      #include <fog_pars_vertex>
      void main(){
        vec3 p = position;
        // Gliders flap in short bursts, then hold the wings still
        float burst = smoothstep(-0.2, 0.5, sin(uClock * 0.45 + aLook.w * 3.0));
        float amp = mix(1.0, burst, aLook.y);
        float beat = sin(uClock * aLook.x * (1.0 + uEnergy * 0.3) + aLook.w);
        p.y += wing * abs(p.x) * beat * amp * 0.75;
        // Gull wing: elbow raised, tip dropped (strongest while gliding)
        p.y += bend * aLook.z * 0.12 * (1.0 - amp * 0.6) + wing * 0.06 * aLook.z;
        vColor = mix(aTint, vec3(0.08, 0.07, 0.07), aTips * smoothstep(0.75, 1.0, wing));
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 vColor;
      #include <fog_pars_fragment>
      void main(){ gl_FragColor = vec4(vColor, 1.0);
        #include <fog_fragment>
      }`,
  });
  material.uniforms.uClock = clock;
  material.uniforms.uEnergy = shared.uEnergy;
  const mesh = new THREE.InstancedMesh(geo, material, total);
  mesh.frustumCulled = false;

  // Each flock remembers an anchor point in the world. When the camera gets too far from
  // it (or leaves it well behind), the anchor jumps to a fresh spot ahead of the camera.
  const place = (anchor, view, minD, maxD, spread, limit) => {
    const dx = anchor.x - view.pos.x, dz = anchor.z - view.pos.z;
    const behind = dx * view.fwd.x + dz * view.fwd.z < -limit * 0.5;
    if (anchor.ready && Math.hypot(dx, dz) < limit && !behind) return false;
    const d = rand(minD, maxD), side = rand(-spread, spread);
    anchor.x = view.pos.x + view.fwd.x * d + view.right.x * side;
    anchor.z = view.pos.z + view.fwd.z * d + view.right.z * side;
    anchor.ready = true;
    return true;
  };

  const v = new THREE.Vector3(), fwd = new THREE.Vector3(), c = new THREE.Vector3();

  // Gulls: each bird soars in its own lazy circle near the water, banking into the turn
  const gullFlocks = FLOCKS.filter((f) => f.kind === "gulls").map((f) => ({
    f, anchor: { x: 0, z: 0, ready: false }, dir: Math.random() < 0.5 ? -1 : 1,
    birds: Array.from({ length: f.n }, () => ({
      ox: rand(-25, 25), oz: rand(-25, 25), r: rand(9, 30) * (f.far ? 2 : 1), a: rand(0, 6.28), h: rand(7, 32) * (f.far ? 1.8 : 1), speed: rand(6, 9),
    })),
  }));
  const updateGulls = (g, dt, view) => {
    // Near groups circle 50 to 160 m ahead; far groups 0.9 to 2.4 km out, and they stay put longer
    const moved = g.f.far ? place(g.anchor, view, 900, 2400, 1400, 3500) : place(g.anchor, view, 50, 160, 90, 420);
    if (moved) g.birds.forEach((b) => { b.a = rand(0, 6.28); });
    const t = clock.value;
    g.birds.forEach((b, i) => {
      b.a += (b.speed / b.r) * dt * g.dir;
      v.set(g.anchor.x + b.ox + Math.cos(b.a) * b.r, b.h + Math.sin(t * 0.3 + b.a) * 3, g.anchor.z + b.oz + Math.sin(b.a) * b.r);
      fwd.set(-Math.sin(b.a) * g.dir, Math.cos(t * 0.3 + b.a) * 0.08, Math.cos(b.a) * g.dir);
      const bank = Math.atan((b.speed * b.speed) / (b.r * 9.8)) * g.dir;
      orient(mesh, g.f.start + i, v, fwd, bank, g.f.scale);
    });
  };

  // Murmuration: every starling has a fixed spot inside a unit ball. The ball is stretched,
  // twisted and rippled over time, so the whole cloud of birds keeps morphing.
  const murms = FLOCKS.filter((f) => f.kind === "murmuration").map((f) => ({
    f, anchor: { x: 0, z: 0, ready: false }, y: 90,
    birds: Array.from({ length: f.n }, () => {
      const p = new THREE.Vector3().randomDirection().multiplyScalar(Math.cbrt(Math.random()) * (f.size || 1));
      return { p, prev: new THREE.Vector3(), w: rand(0, 6.28), fresh: true };
    }),
  }));
  const murmPoint = (b, t, out) => {
    const sx = 55 + 30 * Math.sin(t * 0.11), sy = 13 + 8 * Math.sin(t * 0.15 + 1), sz = 22 + 14 * Math.cos(t * 0.09);
    let x = b.p.x * sx, y = b.p.y * sy, z = b.p.z * sz;
    // twist around the vertical axis, more at the ends of the flock
    const tw = x * 0.012 * Math.sin(t * 0.07);
    const cx = Math.cos(tw), sn = Math.sin(tw);
    const twistedX = x * cx - z * sn;
    z = x * sn + z * cx;
    x = twistedX;
    // travelling ripples
    y += Math.sin(x * 0.06 + t * 0.9) * 8;
    z += Math.cos(x * 0.04 + t * 0.6) * 10;
    // slowly turn the whole flock and let it wander
    const h = t * 0.05, ch = Math.cos(h), sh = Math.sin(h);
    out.set(x * ch - z * sh, y, x * sh + z * ch);
    out.x += Math.sin(t * 0.05) * 70 + Math.sin(t * 2.1 + b.w) * 0.6;
    out.z += Math.cos(t * 0.04) * 70;
    out.y += Math.sin(t * 0.13) * 12;
    return out;
  };
  const updateMurm = (murm, dt, view) => {
    const alt = Math.min(view.pos.y, 1500);
    const moved = murm.f.far
      ? place(murm.anchor, view, 1200 + alt * 0.5, 2800 + alt * 0.5, 1600, 4500 + alt)
      : place(murm.anchor, view, 160 + alt * 0.5, 260 + alt * 0.5, 120, 900 + alt);
    if (moved) murm.birds.forEach((b) => { b.fresh = true; });
    murm.y = lerp(murm.y, (murm.f.far ? 140 : 80) + alt * 0.45, Math.min(1, dt * 0.5));
    // Each flock runs its own time offset, so the far ones do not move in step with the near one
    const t = clock.value + (murm.f.phase || 0);
    const mf = murm.f;
    murm.birds.forEach((b, i) => {
      murmPoint(b, t, v);
      v.x += murm.anchor.x; v.z += murm.anchor.z; v.y += murm.y;
      if (b.fresh) { murmPoint(b, t - 0.1, b.prev); b.prev.x += murm.anchor.x; b.prev.z += murm.anchor.z; b.prev.y += murm.y; b.fresh = false; }
      fwd.subVectors(v, b.prev);
      if (fwd.lengthSq() < 1e-6) fwd.set(1, 0, 0);
      if (dt > 0) b.prev.copy(v);
      orient(mesh, mf.start + i, v, fwd, 0, mf.scale);
    });
  };

  // Darters: a small fast flock that chases a looping leader path. Each bird follows the
  // same path a little behind the others, so the flock streams and snakes like swifts.
  const df = FLOCKS.find((f) => f.kind === "darters");
  const dart = {
    anchor: { x: 0, z: 0, ready: false },
    birds: Array.from({ length: df.n }, () => ({ lag: rand(0, 0.9), off: new THREE.Vector3(rand(-3, 3), rand(-2, 2), rand(-3, 3)) })),
  };
  const dartPath = (t, out) => out.set(
    Math.sin(t * 0.31) * 70 + Math.sin(t * 0.73) * 25,
    Math.sin(t * 0.5) * 8,
    Math.cos(t * 0.27) * 60 + Math.sin(t * 0.9) * 20);
  const updateDart = (dt, view) => {
    place(dart.anchor, view, 80, 180, 80, 500);
    const t = clock.value, baseY = 26 + Math.min(view.pos.y, 400) * 0.3;
    dart.birds.forEach((b, i) => {
      dartPath(t - b.lag, v);
      dartPath(t - b.lag - 0.05, c);
      fwd.subVectors(v, c);
      v.add(b.off);
      v.x += dart.anchor.x; v.z += dart.anchor.z; v.y += baseY;
      orient(mesh, df.start + i, v, fwd, Math.sin(t * 1.3 + b.lag * 5) * 0.4, df.scale);
    });
  };

  // Geese: a V of 13 crossing the sky high up, in a straight line at a steady speed.
  // Once the V is far from the camera it starts a new crossing in front of it.
  const gf = FLOCKS.find((f) => f.kind === "geese");
  const geese = { lead: new THREE.Vector3(), dir: new THREE.Vector3(), ready: false };
  const updateGeese = (dt, view) => {
    const dx = geese.lead.x - view.pos.x, dz = geese.lead.z - view.pos.z;
    if (!geese.ready || Math.hypot(dx, dz) > 3200) {
      const side = Math.random() < 0.5 ? -1 : 1, d = rand(700, 1300);
      geese.dir.copy(view.right).multiplyScalar(side).addScaledVector(view.fwd, rand(-0.4, 0.4)).normalize();
      geese.lead.set(view.pos.x + view.fwd.x * d, 0, view.pos.z + view.fwd.z * d).addScaledVector(geese.dir, -rand(600, 1000));
      geese.lead.y = Math.min(2200, Math.max(220, view.pos.y + rand(120, 260)));
      geese.ready = true;
    }
    geese.lead.addScaledVector(geese.dir, 16 * dt);
    c.crossVectors(UP, geese.dir).normalize();
    const t = clock.value;
    for (let i = 0; i < gf.n; i++) {
      const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      v.copy(geese.lead).addScaledVector(geese.dir, -rank * 3.6).addScaledVector(c, side * rank * 2.9);
      v.y += Math.sin(t * 0.8 + i) * 0.4 - rank * 0.2;
      orient(mesh, gf.start + i, v, geese.dir, 0, gf.scale);
    }
  };

  // Slow machines show fewer birds: a fixed random share of them is hidden (keep = 1, 0.7 or 0.45)
  let keep = 1;
  const birdLuck = Float32Array.from({ length: total }, () => Math.random());
  const setQuality = (q) => { keep = [1, 0.7, 0.45][q] ?? 1; };
  const update = (dt, view) => {
    gullFlocks.forEach((g) => updateGulls(g, dt, view));
    murms.forEach((m) => updateMurm(m, dt, view));
    updateDart(dt, view);
    updateGeese(dt, view);
    if (keep < 1) for (let i = 0; i < total; i++) if (birdLuck[i] > keep) mesh.setMatrixAt(i, HIDDEN);
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, update, setQuality };
}

// =====================================================================
// Clouds: camera-facing puffs with a noise shader, lit by the low sun
// =====================================================================

const CLOUD_COUNT = 110;
const FIELD = 56000; // the cloud field is a 56 km square that wraps around the camera

function buildClouds(clock) {
  // Lay out each cloud as a flattened heap of puffs with a flat base
  const clouds = [], puffs = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const big = Math.random() < 0.2; // a few large heaps among the small ones
    const w = big ? rand(1800, 3200) : rand(500, 1600), d = w * rand(0.45, 0.9), h = big ? rand(400, 700) : rand(180, 480);
    const cloud = { x: rand(-FIELD / 2, FIELD / 2), z: rand(-FIELD / 2, FIELD / 2), base: rand(600, 2500 - h), h, wx: 0, wz: 0 };
    clouds.push(cloud);
    const n = Math.round(7 + w / 150);
    for (let j = 0; j < n; j++) {
      const u = rand(-0.5, 0.5), s = rand(-0.5, 0.5);
      const edge = Math.min(1, Math.hypot(u * 2, s * 2));
      const y = h * rand(0.15, 0.75) * (1 - edge * edge * 0.55);
      const size = h * rand(0.55, 0.95) * (1 - edge * 0.35) + w * 0.06;
      // the puff's direction from the cloud's middle, used to light the heap as a whole
      const nrm = new THREE.Vector3(u * 2, (y / h) * 2 - 0.6, s * 2).normalize();
      puffs.push({ cloud, ox: u * w * 0.85, oy: y, oz: s * d * 0.85, size, seed: Math.random(), nrm, dist: 0 });
    }
  }
  const count = puffs.length;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  geo.setAttribute("uv", quad.attributes.uv);
  const center = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const info = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const nrm = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  [center, info, nrm].forEach((a) => a.setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("aCenter", center);
  geo.setAttribute("aInfo", info);
  geo.setAttribute("aNrm", nrm);
  geo.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uSun: { value: SUN_DIR }, uField: { value: FIELD },
      uLit: { value: new THREE.Color("#ffe6c4") }, uShade: { value: new THREE.Color("#a394b4") },
      uSunCol: { value: new THREE.Color("#ffd58a") }, uSky: { value: new THREE.Color("#d9b998") },
    }]),
    vertexShader: `attribute vec3 aCenter, aNrm; attribute vec4 aInfo; // size, seed, cloud base, cloud height
      uniform float uField; varying vec2 vUv; varying vec3 vWorld, vNrm; varying float vSeed, vBase, vH, vFade;
      #include <fog_pars_vertex>
      void main(){
        // Billboard: spread the quad along the camera's right and up directions
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 world = aCenter + (right * position.x + up * position.y) * aInfo.x;
        // Fade puffs the camera is inside of, and puffs near the edge of the wrapping field
        float near = smoothstep(aInfo.x * 0.5, aInfo.x * 1.8, distance(cameraPosition, aCenter));
        float edge = 1.0 - smoothstep(uField * 0.36, uField * 0.48, length(aCenter.xz - cameraPosition.xz));
        vFade = near * edge;
        vUv = uv; vWorld = world; vNrm = aNrm; vSeed = aInfo.y; vBase = aInfo.z; vH = aInfo.w;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform vec3 uSun, uLit, uShade, uSunCol, uSky; uniform float uClock;
      varying vec2 vUv; varying vec3 vWorld, vNrm; varying float vSeed, vBase, vH, vFade;
      #include <fog_pars_fragment>
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
      void main(){
        vec2 uv = vUv * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0) discard;
        // Rotate the noise per puff so neighbours never look alike
        float a = vSeed * 6.283; vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * uv;
        vec2 p = q * 1.7 + vSeed * 37.0 + uClock * 0.012;
        float n = fbm(p);
        // Round puff with a cauliflower edge eaten away by the noise
        float dens = smoothstep(0.0, 0.42, (1.0 - r2) * (0.4 + n * 1.1) - 0.15);
        // Flat cloud bottom
        dens *= smoothstep(vBase - 0.05 * vH, vBase + 0.22 * vH, vWorld.y);
        if (dens < 0.01) discard;
        // Fake a 3D normal: the puff seen as a ball, blended with where the puff sits in the heap
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 toCam = normalize(cameraPosition - vWorld);
        // Self shadow: sample the noise again a step toward the sun (in the puff's own 2D space).
        // Where the noise is denser on the sun side, this spot is shaded by the lumps in front of it.
        vec2 sunUv = mat2(cos(a), -sin(a), sin(a), cos(a)) * vec2(dot(uSun, right), dot(uSun, up));
        float shadow = clamp((fbm(p + sunUv * 0.3) - n) * 1.4, -0.2, 0.2);
        vec3 ball = right * uv.x + up * uv.y + toCam * sqrt(1.0 - r2);
        vec3 N = normalize(vNrm * 1.1 + ball * 0.9 + vec3(0.0, 0.3, 0.0));
        float lit = clamp(dot(N, uSun) * 0.6 + 0.5 - shadow, 0.0, 1.0);
        float h = clamp((vWorld.y - vBase) / vH, 0.0, 1.0);
        lit *= mix(0.62, 1.12, h) * (0.9 + 0.16 * n);
        vec3 col = mix(uShade, uLit, clamp(lit, 0.0, 1.0));
        col = mix(col, uSky, 0.12);
        // Silver lining: thin edges glow when you look toward the sun
        float glow = pow(max(dot(-toCam, uSun), 0.0), 5.0);
        col += uSunCol * glow * (1.0 - dens) * 0.8;
        #ifdef USE_FOG
          // Clouds are big and far, so they get only half the scene fog or they would vanish
          col = mix(col, fogColor, smoothstep(fogNear, fogFar, vFogDepth * 0.5));
        #endif
        gl_FragColor = vec4(col, dens * 0.92 * vFade);
      }`,
  });
  material.uniforms.uClock = clock;
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  const order = puffs.map((_, i) => i);
  const wrap = (d) => ((((d + FIELD / 2) % FIELD) + FIELD) % FIELD) - FIELD / 2;
  const update = (dt, camera) => {
    const cam = camera.position;
    // Drift with a light breeze, then wrap each whole cloud into the square around the camera
    clouds.forEach((c) => {
      c.x += 3 * dt; c.z += 1.2 * dt;
      c.wx = cam.x + wrap(c.x - cam.x);
      c.wz = cam.z + wrap(c.z - cam.z);
    });
    // Sort far to near so the see-through puffs blend in the right order
    puffs.forEach((p) => {
      const dx = p.cloud.wx + p.ox - cam.x, dy = p.cloud.base + p.oy - cam.y, dz = p.cloud.wz + p.oz - cam.z;
      p.dist = dx * dx + dy * dy + dz * dz;
    });
    order.sort((a, b) => puffs[b].dist - puffs[a].dist);
    // Write the puffs into the buffers in that order (straight into the arrays, so no small
    // temporary arrays are made for every puff on every frame)
    const ca = center.array, ia = info.array, na = nrm.array;
    order.forEach((idx, k) => {
      const p = puffs[idx];
      ca[k * 3] = p.cloud.wx + p.ox; ca[k * 3 + 1] = p.cloud.base + p.oy; ca[k * 3 + 2] = p.cloud.wz + p.oz;
      ia[k * 4] = p.size; ia[k * 4 + 1] = p.seed; ia[k * 4 + 2] = p.cloud.base; ia[k * 4 + 3] = p.cloud.h;
      na[k * 3] = p.nrm.x; na[k * 3 + 1] = p.nrm.y; na[k * 3 + 2] = p.nrm.z;
    });
    center.needsUpdate = info.needsUpdate = nrm.needsUpdate = true;
  };
  return { mesh, update };
}

// =====================================================================
// Sea life: dolphins, a whale, jumping fish, splash drops and rings
// =====================================================================

// A whale or dolphin body: a lathe (spun profile) along +Z plus flat fins.
// profile = [position from tail 0 to nose 1, radius], both as fractions of the length.
function finPlate(points, thick, vertical) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b))), { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  // vertical fins: shape (z, y); flat fins: shape (x, z)
  if (vertical) g.rotateY(-Math.PI / 2); else g.rotateX(Math.PI / 2);
  return g;
}
function bodyGeometry(o) {
  const L = o.length;
  const body = new THREE.LatheGeometry(o.profile.map(([t, r]) => new THREE.Vector2(r * L, t * L)), o.segments);
  body.rotateX(Math.PI / 2);
  body.translate(0, 0, -L / 2);
  body.scale(o.squash, 1, 1);
  const s = (pts) => pts.map(([a, b]) => [a * L, b * L]);
  const parts = [body];
  let pecFrom = -1; // first vertex of the pectoral fins, so they can get their own color
  if (o.dorsal) parts.push(finPlate(s(o.dorsal), L * 0.012, true).translate(0, o.dorsalY * L, 0));
  if (o.tailFin) parts.push(finPlate(s(o.tailFin), L * 0.02, true));
  if (o.flukes) parts.push(finPlate(s(o.flukes), L * 0.012, false));
  if (o.pec) {
    pecFrom = parts.reduce((sum, g) => sum + (g.index ? g.index.count : g.attributes.position.count), 0);
    for (const side of [-1, 1]) {
      const fin = finPlate(s(o.pec.map(([x, z]) => [x * side, z])), L * 0.012, false);
      fin.rotateZ(side * o.pecDroop).translate(side * o.pecAt[0] * L, o.pecAt[1] * L, o.pecAt[2] * L);
      parts.push(fin);
    }
  }
  const geo = merge(parts);
  // Countershading: dark back, pale belly (from each vertex's normal)
  const n = geo.attributes.normal.array, col = new Float32Array(n.length);
  const back = new THREE.Color(o.back), belly = new THREE.Color(o.belly), tmp = new THREE.Color();
  for (let i = 0; i < n.length; i += 3) {
    tmp.copy(belly).lerp(back, THREE.MathUtils.smoothstep(n[i + 1], -0.45, 0.25));
    if (o.pecColor && pecFrom >= 0 && i / 3 >= pecFrom) tmp.set(o.pecColor).multiplyScalar(n[i + 1] > 0 ? 0.8 : 1);
    col.set([tmp.r, tmp.g, tmp.b], i);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

const DOLPHIN = {
  length: 2.5, segments: 14, squash: 0.85, back: "#3b4650", belly: "#c9c6bf",
  profile: [[0, 0], [0.03, 0.022], [0.12, 0.04], [0.3, 0.085], [0.5, 0.11], [0.65, 0.105], [0.78, 0.085], [0.86, 0.058], [0.9, 0.032], [0.93, 0.022], [0.99, 0.015], [1, 0]],
  dorsal: [[0.12, 0], [-0.02, 0.08], [-0.11, 0.155], [-0.06, 0.09], [-0.07, 0]], dorsalY: 0.085,
  flukes: [[0, -0.46], [0.1, -0.47], [0.22, -0.51], [0.25, -0.56], [0.14, -0.54], [0.04, -0.535], [0, -0.515], [-0.04, -0.535], [-0.14, -0.54], [-0.25, -0.56], [-0.22, -0.51], [-0.1, -0.47]],
  pec: [[0, 0.03], [0.12, -0.04], [0.14, -0.08], [0, -0.03]], pecAt: [0.07, -0.06, 0.2], pecDroop: 0.5,
};
const WHALE = {
  length: 13, segments: 16, squash: 0.92, back: "#2b333b", belly: "#a9a7a2",
  profile: [[0, 0], [0.03, 0.02], [0.15, 0.04], [0.35, 0.09], [0.55, 0.115], [0.72, 0.11], [0.85, 0.095], [0.94, 0.075], [0.985, 0.045], [1, 0]],
  dorsal: [[0.04, 0], [-0.03, 0.03], [-0.05, 0.035], [-0.04, 0]], dorsalY: 0.075,
  flukes: [[0, -0.45], [0.1, -0.47], [0.19, -0.52], [0.2, -0.57], [0.12, -0.55], [0.04, -0.54], [0, -0.52], [-0.04, -0.54], [-0.12, -0.55], [-0.2, -0.57], [-0.19, -0.52], [-0.1, -0.47]],
  pec: [[0, 0.04], [0.12, -0.02], [0.26, -0.12], [0.33, -0.2], [0.31, -0.22], [0.2, -0.15], [0.08, -0.07], [0, -0.04]], pecAt: [0.08, -0.07, 0.24], pecDroop: 0.3,
  pecColor: "#cfcbc2",
};
const FISH = {
  length: 0.45, segments: 8, squash: 0.6, back: "#5d6f76", belly: "#e6e3da",
  profile: [[0, 0], [0.08, 0.03], [0.3, 0.09], [0.6, 0.11], [0.85, 0.08], [1, 0]],
  tailFin: [[-0.46, 0], [-0.62, 0.14], [-0.57, 0], [-0.62, -0.14]],
};
// The big fish that leaps when a visitor clicks the water: a tuna-like body, 1 m long here and
// scaled up when it jumps, with a tall forked tail and a swept dorsal fin
const BIG_FISH = {
  length: 1, segments: 14, squash: 0.7, back: "#2d4a63", belly: "#dfe4e2",
  profile: [[0, 0], [0.06, 0.025], [0.2, 0.07], [0.45, 0.13], [0.65, 0.135], [0.82, 0.11], [0.94, 0.07], [1, 0]],
  tailFin: [[-0.44, 0], [-0.6, 0.24], [-0.55, 0.02], [-0.55, -0.02], [-0.6, -0.24]],
  dorsal: [[0.12, 0], [0.02, 0.1], [-0.08, 0.13], [-0.04, 0.05], [-0.06, 0]], dorsalY: 0.12,
};

function buildSea() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 });
  const make = (geo, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.frustumCulled = false;
    for (let i = 0; i < n; i++) m.setMatrixAt(i, HIDDEN);
    group.add(m);
    return m;
  };
  const dolphinGeo = bodyGeometry(DOLPHIN), whaleGeo = bodyGeometry(WHALE), fishGeo = bodyGeometry(FISH);
  const dolphinMesh = make(dolphinGeo, 8), whaleMesh = make(whaleGeo, 1), fishMesh = make(fishGeo, 8);
  const bigGeo = bodyGeometry(BIG_FISH), bigMesh = make(bigGeo, 1);

  // ---- Splash drops: a pool of points thrown up and pulled down by gravity ----
  const DROPS = 1400;
  const dropPos = new Float32Array(DROPS * 3), dropVel = new Float32Array(DROPS * 3);
  const dropLife = new Float32Array(DROPS), dropMax = new Float32Array(DROPS).fill(1);
  const dropSize = new Float32Array(DROPS), dropAlpha = new Float32Array(DROPS);
  const dropGeo = new THREE.BufferGeometry();
  dropGeo.setAttribute("position", new THREE.BufferAttribute(dropPos, 3).setUsage(THREE.DynamicDrawUsage));
  dropGeo.setAttribute("aSize", new THREE.BufferAttribute(dropSize, 1).setUsage(THREE.DynamicDrawUsage));
  dropGeo.setAttribute("aAlpha", new THREE.BufferAttribute(dropAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const dropMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uPx: { value: 800 } }]),
    vertexShader: `attribute float aSize, aAlpha; uniform float uPx; varying float vA;
      #include <fog_pars_vertex>
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = max(1.5, aSize * uPx / max(1.0, -mvPosition.z)) * step(0.001, aAlpha);
        vA = aAlpha;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying float vA;
      #include <fog_pars_fragment>
      void main(){
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(1.0, 0.97, 0.91, smoothstep(0.5, 0.3, d) * vA);
        #include <fog_fragment>
      }`,
  });
  const drops = new THREE.Points(dropGeo, dropMat);
  drops.frustumCulled = false;
  group.add(drops);
  let nextDrop = 0;
  // Throw n drops up from a point on the water; size and speed scale with the animal
  const splash = (x, z, n, speed, size, spread) => {
    for (let k = 0; k < n; k++) {
      const i = nextDrop; nextDrop = (nextDrop + 1) % DROPS;
      const a = rand(0, 6.28), out = rand(0.2, 1) * speed * 0.45;
      dropPos.set([x + Math.cos(a) * spread * Math.random(), 0.3, z + Math.sin(a) * spread * Math.random()], i * 3);
      dropVel.set([Math.cos(a) * out, rand(0.5, 1) * speed, Math.sin(a) * out], i * 3);
      dropMax[i] = rand(0.7, 1.3) * (0.3 + speed * 0.12);
      dropLife[i] = dropMax[i];
      dropSize[i] = size * rand(0.5, 1.2);
    }
    ring(x, z, spread + 0.4, speed);
  };

  // ---- Splash rings: flat quads on the water with a ring drawn by the shader ----
  const RINGS = 40;
  const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const ringAge = new THREE.InstancedBufferAttribute(new Float32Array(RINGS).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
  ringGeo.setAttribute("aAge", ringAge);
  const ringMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: `attribute float aAge; varying float vAge; varying vec2 vUv;
      #include <fog_pars_vertex>
      void main(){ vAge = aAge; vUv = uv * 2.0 - 1.0;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying float vAge; varying vec2 vUv;
      #include <fog_pars_fragment>
      void main(){
        float r = length(vUv);
        float band = exp(-pow((r - 0.82) * 9.0, 2.0)) + 0.6 * exp(-pow((r - 0.5) * 12.0, 2.0)) + 0.5 * (1.0 - smoothstep(0.0, 0.35, r)) * (1.0 - vAge);
        gl_FragColor = vec4(0.97, 0.95, 0.9, band * (1.0 - vAge) * 0.45);
        #include <fog_fragment>
      }`,
  });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, RINGS);
  rings.frustumCulled = false;
  group.add(rings);
  const ringList = Array.from({ length: RINGS }, () => ({ x: 0, z: 0, r0: 1, grow: 1, age: 1, life: 1 }));
  let nextRing = 0;
  const ring = (x, z, r0, speed) => {
    const r = ringList[nextRing]; nextRing = (nextRing + 1) % RINGS;
    Object.assign(r, { x, z, r0, grow: speed * 0.45, age: 0, life: 1.5 + speed * 0.25 });
  };

  // ---- Dolphins: a pod surfaces ahead of the camera and arcs through a few leaps ----
  const dolphins = Array.from({ length: 8 }, () => ({ on: false, t: 0, delay: 0, leaps: 0, base: new THREE.Vector3(), dir: new THREE.Vector3(), h: 1.5, lastS: -1 }));
  const LEAP = 1.15, CYCLE = 2.1, LEAP_LEN = 6.5;
  const startPod = (view) => {
    const d = rand(45, 170), side = rand(-55, 55);
    const cx = view.pos.x + view.fwd.x * d + view.right.x * side, cz = view.pos.z + view.fwd.z * d + view.right.z * side;
    // Swim mostly across the view so the arcs are seen side-on
    const dir = new THREE.Vector3().copy(view.right).multiplyScalar(Math.random() < 0.5 ? -1 : 1).addScaledVector(view.fwd, rand(-0.6, 0.6)).normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x);
    const n = Math.round(rand(3, 5));
    for (let j = 0; j < n; j++) {
      const dol = dolphins.find((x) => !x.on);
      if (!dol) break;
      dol.on = true; dol.t = 0; dol.delay = j * rand(0.2, 0.5); dol.leaps = Math.round(rand(3, 5)); dol.lastS = -1;
      dol.h = rand(1.2, 2.1); dol.dir.copy(dir);
      dol.base.set(cx, 0, cz).addScaledVector(perp, (j - n / 2) * rand(2, 3.5)).addScaledVector(dir, rand(-3, 3));
    }
  };
  const v = new THREE.Vector3(), fwd = new THREE.Vector3();
  const updateDolphins = (dt, view) => {
    dolphins.forEach((dol, i) => {
      if (!dol.on) return;
      dol.t += dt;
      const t = dol.t - dol.delay, k = Math.floor(t / CYCLE), local = t - k * CYCLE;
      const far = Math.hypot(dol.base.x - view.pos.x, dol.base.z - view.pos.z) > 900;
      if (k >= dol.leaps || far) { dol.on = false; dolphinMesh.setMatrixAt(i, HIDDEN); return; }
      if (t < 0 || local > LEAP) { dolphinMesh.setMatrixAt(i, HIDDEN); dol.lastS = -1; return; }
      // s runs a little past 0 and 1 so the dolphin starts and ends under the water
      const s = lerp(-0.15, 1.15, local / LEAP);
      v.copy(dol.base).addScaledVector(dol.dir, k * LEAP_LEN * 1.8 + s * LEAP_LEN);
      v.y = 4 * dol.h * s * (1 - s);
      const slope = (4 * dol.h * (1 - 2 * s)) / LEAP_LEN;
      fwd.copy(dol.dir).setY(slope);
      orient(dolphinMesh, i, v, fwd, Math.sin(k * 2.3 + i) * 0.25, 1);
      if (dol.lastS < 0 && s >= 0) splash(v.x, v.z, 30, 3, 0.09, 0.35);
      if (dol.lastS < 1 && s >= 1) splash(v.x, v.z, 60, 4.5, 0.11, 0.5);
      dol.lastS = s;
    });
  };

  // ---- Whale: now and then, far off, a full breach or a slow tail fluke ----
  const whale = { on: false, t: 0, type: "breach", pos: new THREE.Vector3(), dir: new THREE.Vector3(), splashed: [] };
  const KEYS = {
    // times in seconds, center height, pitch (nose up, radians), roll
    breach: { t: [0, 1.3, 2.3, 3.6], y: [-10, 2.5, 1.0, -7], pitch: [1.35, 1.15, 0.35, -0.35], roll: [0, 0.6, 1.4, 1.7], move: 9 },
    fluke: { t: [0, 1.8, 3.6, 6.0], y: [-10, -4.0, -4.3, -11], pitch: [-1.25, -1.32, -1.38, -1.45], roll: [0, 0, 0.05, 0.1], move: 4 },
  };
  // Splashes at fixed moments: breaking the surface, and the crash back down
  // (each is [time, drops, speed, drop size, spread])
  const MARKS = {
    breach: [[0.55, 160, 8, 0.32, 3], [2.6, 320, 10, 0.4, 6]],
    fluke: [[1.0, 50, 3.5, 0.2, 2.5], [4.6, 80, 4, 0.22, 3]],
  };
  const key = (arr, times, t) => {
    let i = 0;
    while (i < times.length - 2 && t > times[i + 1]) i++;
    const f = THREE.MathUtils.clamp((t - times[i]) / (times[i + 1] - times[i]), 0, 1);
    return lerp(arr[i], arr[i + 1], f);
  };
  const startWhale = (view) => {
    const d = rand(280, 600), side = rand(-220, 220);
    whale.pos.set(view.pos.x + view.fwd.x * d + view.right.x * side, 0, view.pos.z + view.fwd.z * d + view.right.z * side);
    whale.dir.copy(view.right).multiplyScalar(Math.random() < 0.5 ? -1 : 1).addScaledVector(view.fwd, rand(-0.5, 0.5)).normalize();
    whale.type = Math.random() < 0.55 ? "breach" : "fluke";
    whale.on = true; whale.t = 0; whale.splashed = [];
  };
  const updateWhale = (dt) => {
    if (!whale.on) return;
    whale.t += dt;
    const K = KEYS[whale.type], end = K.t[K.t.length - 1];
    if (whale.t > end) { whale.on = false; whaleMesh.setMatrixAt(0, HIDDEN); return; }
    const y = key(K.y, K.t, whale.t), pitch = key(K.pitch, K.t, whale.t), roll = key(K.roll, K.t, whale.t);
    v.copy(whale.pos).addScaledVector(whale.dir, (whale.t / end) * K.move);
    v.y = y;
    fwd.copy(whale.dir).multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
    orient(whaleMesh, 0, v, fwd, roll, 1);
    MARKS[whale.type].forEach(([at, n, speed, size, spread], j) => {
      if (whale.t >= at && !whale.splashed[j]) { whale.splashed[j] = true; splash(v.x, v.z, n, speed, size, spread); }
    });
  };

  // ---- Fish: little silver jumps close to the boat ----
  const fish = Array.from({ length: 8 }, () => ({ on: false, t: 0, base: new THREE.Vector3(), dir: new THREE.Vector3(), len: 1, h: 0.5, dur: 0.5, lastS: -1 }));
  const startFish = (view) => {
    const f = fish.find((x) => !x.on);
    if (!f) return;
    const d = rand(14, 60), side = rand(-30, 30);
    f.base.set(view.pos.x + view.fwd.x * d + view.right.x * side, 0, view.pos.z + view.fwd.z * d + view.right.z * side);
    const a = rand(0, 6.28);
    f.dir.set(Math.cos(a), 0, Math.sin(a));
    Object.assign(f, { on: true, t: 0, len: rand(0.9, 1.6), h: rand(0.6, 1.0), dur: rand(0.45, 0.65), lastS: -1 });
  };
  const updateFish = (dt) => {
    fish.forEach((f, i) => {
      if (!f.on) return;
      f.t += dt;
      const s = lerp(-0.1, 1.1, f.t / f.dur);
      if (s > 1.1) { f.on = false; fishMesh.setMatrixAt(i, HIDDEN); return; }
      v.copy(f.base).addScaledVector(f.dir, s * f.len);
      v.y = 4 * f.h * s * (1 - s) + 0.3;
      fwd.copy(f.dir).setY((4 * f.h * (1 - 2 * s)) / f.len);
      orient(fishMesh, i, v, fwd, 0, 1);
      if (f.lastS < 0 && s >= 0) splash(v.x, v.z, 8, 1.8, 0.04, 0.08);
      if (f.lastS < 1 && s >= 1) splash(v.x, v.z, 12, 2.2, 0.045, 0.1);
      f.lastS = s;
    });
  };

  // ---- Big fish: leaps out where the visitor clicked, arcs across the view and dives back in ----
  const big = { on: false, t: 0, base: new THREE.Vector3(), dir: new THREE.Vector3(), len: 4, lastS: -1 };
  const BIG_TIME = 1.7;
  const jumpAt = (x, z, view) => {
    // About 2.5 m up close (a big striped bass), growing with distance so a click far out from a
    // high view still shows something; it used to start at 8 m, which looked huge next to the ripples
    const dist = Math.hypot(x - view.pos.x, z - view.pos.z, view.pos.y);
    big.len = THREE.MathUtils.clamp(dist * 0.02, 2.5, 40);
    // Leap across the view (seen side-on), starting a little before the clicked spot so the
    // top of the arc lands right where the visitor clicked
    big.dir.copy(view.right).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
    big.base.set(x, 0, z).addScaledVector(big.dir, -big.len * 1.6);
    Object.assign(big, { on: true, t: 0, lastS: -1 });
  };
  const updateBig = (dt) => {
    if (!big.on) return;
    big.t += dt;
    const s = lerp(-0.2, 1.2, big.t / BIG_TIME);
    if (s > 1.2) { big.on = false; bigMesh.setMatrixAt(0, HIDDEN); return; }
    // A parabola: travels 3.2 body lengths and rises 1.5 body lengths at the top
    const run = big.len * 3.2, rise = big.len * 1.5;
    v.copy(big.base).addScaledVector(big.dir, s * run);
    v.y = 4 * rise * s * (1 - s);
    fwd.copy(big.dir).setY((4 * rise * (1 - 2 * s)) / run);
    // A slow twist in the air, and the body scaled from 1 m to the jump size
    orient(bigMesh, 0, v, fwd, Math.sin(big.t * 2.2) * 0.35, big.len);
    const k = big.len / 6;
    if (big.lastS < 0 && s >= 0) splash(v.x, v.z, 90, 4 + k, 0.12 * k, 0.6 * k);
    if (big.lastS < 1 && s >= 1) splash(v.x, v.z, 160, 5 + k, 0.14 * k, 0.8 * k);
    big.lastS = s;
  };

  // ---- The sea scheduler: only runs when the camera is low over the water ----
  const timers = { pod: 1.5, whale: 4, fish: 0.6 };
  const instanced = [dolphinMesh, whaleMesh, fishMesh, bigMesh, rings];
  let shown = false;
  const update = (dt, view, energy) => {
    const low = view.pos.y < (shown ? 130 : 120); // small gap so it does not flicker at the edge
    // A clicked fish jump plays even from the high views
    if (!low && !big.on) {
      if (shown) { group.visible = false; shown = false; }
      return;
    }
    if (!shown) { group.visible = true; shown = true; }
    if (low) {
      const busy = 1 + energy * 0.6;
      timers.pod -= dt * busy; timers.whale -= dt * busy; timers.fish -= dt * busy;
      if (timers.pod < 0) { startPod(view); timers.pod = rand(7, 13); }
      if (timers.whale < 0 && !whale.on) { startWhale(view); timers.whale = rand(16, 30); }
      if (timers.fish < 0) { startFish(view); timers.fish = rand(0.8, 2.5); }
      updateDolphins(dt, view);
      updateWhale(dt);
      updateFish(dt);
    }
    updateBig(dt);

    // Drops: fly, fall, fade, and die when they land back in the water
    for (let i = 0; i < DROPS; i++) {
      if (dropLife[i] <= 0) { dropAlpha[i] = 0; continue; }
      dropLife[i] -= dt;
      dropVel[i * 3 + 1] -= 9.8 * dt;
      dropPos[i * 3] += dropVel[i * 3] * dt;
      dropPos[i * 3 + 1] += dropVel[i * 3 + 1] * dt;
      dropPos[i * 3 + 2] += dropVel[i * 3 + 2] * dt;
      if (dropPos[i * 3 + 1] < 0 && dropVel[i * 3 + 1] < 0) dropLife[i] = 0;
      dropAlpha[i] = Math.max(0, Math.min(1, (dropLife[i] / dropMax[i]) * 1.5)) * 0.85;
    }
    dropGeo.attributes.position.needsUpdate = dropGeo.attributes.aSize.needsUpdate = dropGeo.attributes.aAlpha.needsUpdate = true;

    // Rings: grow and fade; a dead ring is scaled to nothing
    ringList.forEach((r, i) => {
      if (dt > 0 && r.age < 1) r.age = Math.min(1, r.age + dt / r.life);
      ringAge.array[i] = r.age;
      if (r.age >= 1) { rings.setMatrixAt(i, HIDDEN); return; }
      const size = r.r0 + r.age * r.grow * 1.3;
      _m.makeScale(size, 1, size).setPosition(r.x, 0.45, r.z);
      rings.setMatrixAt(i, _m);
    });
    ringAge.needsUpdate = true;
    instanced.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
  };

  const setScreen = (pxPerUnit) => { dropMat.uniforms.uPx.value = pxPerUnit; };
  return { group, update, setScreen, jumpAt };
}

// =====================================================================
// Put it all together
// =====================================================================
export function buildLife(shared) {
  const group = new THREE.Group();
  group.name = "life";
  // Our own clock: it only moves when motion is allowed, so "calm" freezes everything
  const clock = { value: 0 };
  const birds = buildBirds(shared, clock);
  const clouds = buildClouds(clock);
  const sea = buildSea();
  group.add(birds.mesh, clouds.mesh, sea.group);

  const view = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3() };
  const update = (dt, camera, energy = 0, calm = false) => {
    // The camera's position plus its forward and right directions flattened onto the water
    camera.updateMatrixWorld();
    camera.getWorldDirection(view.fwd);
    view.fwd.y = 0;
    if (view.fwd.lengthSq() < 1e-4) view.fwd.set(0, 0, -1);
    view.fwd.normalize();
    view.right.crossVectors(view.fwd, UP).normalize();
    view.pos.copy(camera.position);
    // Splash drop size in pixels per meter at 1 m away
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    sea.setScreen(h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov || 45) / 2)));

    const step = calm ? 0 : Math.min(dt, 0.1);
    clock.value += step;
    // Even when calm we still run the updates with a zero step, so flocks and clouds
    // keep their place around a moving camera without animating
    birds.update(step, view);
    clouds.update(step, camera);
    sea.update(step, view, energy);
  };

  // A visitor clicked the water at (x, z): a big fish leaps there
  const fishJump = (x, z) => sea.jumpAt(x, z, view);

  return { group, update, fishJump, setQuality: birds.setQuality };
}
