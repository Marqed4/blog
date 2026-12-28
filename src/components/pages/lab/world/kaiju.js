// The kaiju: the homepage "Element 3D" effect. A giant reptile monster (about 110 m tall) rises
// out of the harbor south of the Battery, wades ashore and stomps up through Lower Manhattan.
// Every few seconds the plates on its back light up from tail to head and it fires a blue
// atomic breath at the city, which blows up into fireballs, debris, fire and smoke.
// Fighter jets circle it and make missile runs, a news helicopter films from further back.
// When stop() is called it sinks back down where it stands and everything fades away.
//
// buildKaiju() returns { group, start(), stop(), update(dt, t, camera), setNight(n), active, pos }.
// update() also returns the "blasts" of this frame ({ x, z, r }) so world.js can wreck buildings.
//
// How it is built:
//   - the monster is a small tree of Groups (hips, legs, knees, torso, head, jaw, arms, tail
//     segments), like a simple skeleton. Each part is one merged mesh with a color per vertex.
//   - the plates and eyes share one glowing material; a "charge" value runs along them from
//     tail to head before each breath.
//   - all the effects are two particle pools (THREE.Points): one blended normally (smoke, fire,
//     spray) and one added on top (flashes, sparks, lights). Particles are reused in a ring.
//   - debris and jets are instanced meshes (one draw call each).
// Coordinates: meters, origin at the Statue of Liberty, +X east, +Z south, water at y = 0.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, LAND_Y } from "./geo.js";

// ---------- The event's numbers ----------
const EMERGE = [2250, -1180]; // where it comes up, in the harbor just off the Battery
const PATH = [[2400, -1600], [2560, -1900], [2720, -2200]]; // its walk, (x, z): up through the Financial District
const TALL = 200; // meters when fully risen (Lower Manhattan's towers are about 150 to 540 m)
const WALK_SPEED = 12; // meters per second, so it is ashore about 25 s after it starts
const STEP_TIME = 1.7; // seconds per footstep
const RISE_TIME = 6;
const LEAVE_TIME = 8;
const SHORE_Z = -1450; // north of this line (smaller z) counts as land
const WADE_Y = -7; // its feet stand this deep while it wades in the harbor
const JETS = 6;
const MISSILES = 12;
const FIRES = 14;
const DEBRIS = 160;

// ---------- Small helpers ----------

// Scratch objects for building (only used while the model is made)
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

// Smooth bumps: push each vertex by a smooth wave of its position. Two vertices at the same
// spot move the same way, so the seams stay closed.
function lumpy(geo, amt) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(
      i,
      x + amt * (Math.sin(y * 0.37 + z * 0.23) + 0.4 * Math.sin(z * 1.3 + y * 0.9)),
      y + amt * 0.6 * Math.sin(z * 0.41 + x * 0.29),
      z + amt * (Math.sin(x * 0.33 + y * 0.27) + 0.4 * Math.sin(x * 1.1 - y * 1.2))
    );
  }
  return geo;
}

// A tapered cylinder from point a to point b (radius r0 at a, r1 at b)
function limb(r0, r1, a, b, sides = 8) {
  _a.fromArray(a);
  _b.fromArray(b);
  _d.subVectors(_b, _a);
  const g = new THREE.CylinderGeometry(r1, r0, _d.length(), sides, 2);
  g.applyQuaternion(_q.setFromUnitVectors(UP, _d.normalize()));
  g.translate((_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2);
  return g;
}

// A squashed sphere (muscles, skull, belly)
function blob(rx, ry, rz, x, y, z, w = 8, h = 6) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

// A cone pointing along dir from its base at (x, y, z): teeth, claws and toes
function spike(r, h, x, y, z, dx, dy, dz) {
  const g = new THREE.ConeGeometry(r, h, 4);
  g.translate(0, h / 2, 0);
  _d.set(dx, dy, dz).normalize();
  g.applyQuaternion(_q.setFromUnitVectors(UP, _d));
  g.translate(x, y, z);
  return g;
}

// Give a geometry flat vertex colors, one shade per triangle, so the skin looks scaly.
// color: one hex color; belly: lighter color for triangles that face forward (+Z)
function paintScales(geo, rand, color, belly) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute("uv");
  g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  const out = new Float32Array(pos.count * 3);
  const base = new THREE.Color(color), front = new THREE.Color(belly || color), c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const nz = (nor.getZ(i) + nor.getZ(i + 1) + nor.getZ(i + 2)) / 3;
    c.copy(belly && nz > 0.45 ? front : base).multiplyScalar(0.7 + rand() * 0.6);
    for (let k = 0; k < 3; k++) c.toArray(out, (i + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

// Plain one-color paint for the machines (jets, helicopter)
function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute("uv");
  g.computeVertexNormals();
  const c = new THREE.Color(color), out = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < out.length; i += 3) c.toArray(out, i);
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

// A flat plate lying in the XZ plane (wings), outline given as [x, z] points
function slab(points, thick) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, thick / 2, 0);
  return g;
}

// A flat plate standing up in the ZY plane (tail fins), outline given as [z, y] points
function fin(points, thick) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

// Outline of one dorsal plate: a jagged leaf, u along the spine (-0.5..0.5), v outward (0..1)
const PLATE = [[-0.5, 0], [-0.42, 0.3], [-0.58, 0.42], [-0.3, 0.55], [-0.4, 0.72], [-0.12, 0.8], [0, 1],
  [0.12, 0.76], [0.34, 0.68], [0.22, 0.5], [0.44, 0.38], [0.3, 0.2], [0.5, 0]];

// One dorsal plate at pos, its length along the spine (toward the head) and pointing out.
// run (0 tail tip .. 1 head) is when the breath charge reaches it.
function dorsalPlate(h, w, pos, along, out, run) {
  const shape = new THREE.Shape(PLATE.map(([u, v]) => new THREE.Vector2((u - v * 0.35) * w, v * h)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.8, w * 0.12), bevelEnabled: false });
  g.deleteAttribute("uv");
  g.translate(0, -h * 0.12, -Math.max(0.8, w * 0.12) / 2); // sink the root into the skin
  const p = g.attributes.position;
  const glow = new Float32Array(p.count * 2), colors = new Float32Array(p.count * 3);
  const root = new THREE.Color("#3e464c"), tip = new THREE.Color("#b4c6d2"), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const v = Math.max(0, p.getY(i) / h);
    glow[i * 2] = run;
    glow[i * 2 + 1] = v;
    c.copy(root).lerp(tip, v).toArray(colors, i * 3);
  }
  g.setAttribute("aGlow", new THREE.BufferAttribute(glow, 2));
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // Turn it: shape x goes along the spine, shape y points out, the thickness goes sideways
  const x = along.clone().normalize();
  const side = new THREE.Vector3().crossVectors(x, out).normalize();
  const y = new THREE.Vector3().crossVectors(side, x).normalize();
  g.applyMatrix4(_m.makeBasis(x, y, side).setPosition(pos));
  return g;
}

// A glowing piece that is not a plate (eyes, the inside of the mouth)
function glowPiece(geo, color, run, tip) {
  const g = paint(geo, color);
  const glow = new Float32Array(g.attributes.position.count * 2);
  for (let i = 0; i < glow.length; i += 2) { glow[i] = run; glow[i + 1] = tip; }
  g.setAttribute("aGlow", new THREE.BufferAttribute(glow, 2));
  return g;
}

// A canvas texture made from a drawing function (no image files)
function canvasTexture(size, draw) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d"), size);
  return new THREE.CanvasTexture(c);
}

// Turn angle a toward angle b by at most step radians
function turnToward(a, b, step) {
  return a + Math.max(-step, Math.min(step, wrapAngle(b - a)));
}
function wrapAngle(d) {
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const ease = (x) => 1 - Math.pow(1 - x, 3);
const rnd = () => Math.random() * 2 - 1;
const groundAt = (z) => (z < SHORE_Z ? LAND_Y : 0);

// ---------- Particle pools ----------
// Kinds of particle. The first group is drawn normally, the second is added on top (glows).
const FIRE = 1, FIREBALL = 2, SMOKE = 3, SPRAY = 4, STEAM = 5, DUST = 6, TRAIL = 7;
const FLASH = 10, SPARK = 11, GLOW = 12;
const DRAG = new Float32Array(16), GRAV = new Float32Array(16), RISE = new Uint8Array(16);
DRAG[FIRE] = 1.2; DRAG[FIREBALL] = 1.4; DRAG[SMOKE] = 0.35; DRAG[SPRAY] = 0.25; DRAG[STEAM] = 0.4;
DRAG[DUST] = 0.6; DRAG[TRAIL] = 0.8; DRAG[SPARK] = 0.3; DRAG[GLOW] = 2;
GRAV[SPRAY] = 18; GRAV[SPARK] = 22;
RISE[SMOKE] = 1; RISE[STEAM] = 1; RISE[DUST] = 1; RISE[TRAIL] = 1; // these drift with the wind

const POINT_VERT = `attribute vec4 aColor; attribute float aSize; attribute float aRot;
  uniform float uScale;
  varying vec4 vColor; varying float vRot; varying float vDepth;
  void main() {
    vColor = aColor; vRot = aRot;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
    // size in meters, turned into pixels for this distance
    gl_PointSize = aColor.a > 0.003 ? aSize * uScale / max(vDepth, 1.0) : 0.0;
  }`;
const POINT_FRAG = `uniform sampler2D uMap; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
  varying vec4 vColor; varying float vRot; varying float vDepth;
  void main() {
    // spin the sprite so the puffs do not all look the same
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
    float a = texture2D(uMap, p).a * vColor.a;
    if (a < 0.004) discard;
    float fog = smoothstep(fogNear, fogFar, vDepth);
    #ifdef ADDITIVE
    gl_FragColor = vec4(vColor.rgb * (1.0 - fog), a);
    #else
    gl_FragColor = vec4(mix(vColor.rgb, fogColor, fog), a);
    #endif
  }`;

// A pool of max particles. The first "fixed" slots are lights placed by hand every frame
// (jet engines, nav lights, missiles); the rest are spawned and reused in a ring.
function makePool(max, fixed, additive, tex) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 4);
  const size = new Float32Array(max), rot = new Float32Array(max);
  const geo = new THREE.BufferGeometry();
  const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
  const aPos = attr(pos, 3), aCol = attr(col, 4), aSize = attr(size, 1), aRot = attr(rot, 1);
  geo.setAttribute("position", aPos);
  geo.setAttribute("aColor", aCol);
  geo.setAttribute("aSize", aSize);
  geo.setAttribute("aRot", aRot);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 800 } }]);
  uniforms.uMap = { value: tex };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, fog: true,
    transparent: true, depthWrite: false, defines: additive ? { ADDITIVE: 1 } : {},
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  mat.addEventListener("dispose", () => tex.dispose());
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = additive ? 3 : 2;
  // Pixels per meter at 1 m away, from the camera's zoom and the canvas height
  const screen = new THREE.Vector2();
  points.onBeforeRender = (renderer, scene, cam) => {
    renderer.getDrawingBufferSize(screen);
    uniforms.uScale.value = cam.projectionMatrix.elements[5] * screen.y * 0.5;
  };

  // What each particle is doing (kept on the CPU)
  const vel = new Float32Array(max * 3), base = new Float32Array(max * 3);
  const age = new Float32Array(max), life = new Float32Array(max);
  const s0 = new Float32Array(max), s1 = new Float32Array(max), spin = new Float32Array(max);
  const kind = new Uint8Array(max);
  let cursor = 0;
  const pool = { points, live: 0 };

  // Start one particle; it lives for `life` seconds and grows from size a to size b (meters)
  pool.spawn = (k, x, y, z, vx, vy, vz, lifeS, a, b, r, g, bl) => {
    const i = fixed + cursor;
    cursor = (cursor + 1) % (max - fixed);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    base[i * 3] = r; base[i * 3 + 1] = g; base[i * 3 + 2] = bl;
    age[i] = 0; life[i] = lifeS; s0[i] = a; s1[i] = b; kind[i] = k;
    rot[i] = Math.random() * 6.28;
    spin[i] = rnd() * 0.5;
    return i;
  };

  // Place one of the fixed lights (a = 0 hides it)
  pool.light = (i, x, y, z, s, r, g, b, a) => {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    col[i * 4] = r; col[i * 4 + 1] = g; col[i * 4 + 2] = b; col[i * 4 + 3] = a;
    size[i] = s;
  };

  pool.clear = () => {
    life.fill(0);
    col.fill(0);
    size.fill(0);
    pool.live = 0;
  };

  // Move every live particle and work out its color, alpha and size for this moment.
  // shade darkens smoke and spray at night.
  pool.update = (dt, shade) => {
    let live = 0;
    for (let i = fixed; i < max; i++) {
      if (life[i] <= 0) continue;
      age[i] += dt;
      if (age[i] >= life[i]) { life[i] = 0; col[i * 4 + 3] = 0; size[i] = 0; continue; }
      live++;
      const k = kind[i], f = age[i] / life[i], j = i * 3, c = i * 4;
      const drag = Math.max(0, 1 - DRAG[k] * dt);
      vel[j] *= drag; vel[j + 1] = vel[j + 1] * drag - GRAV[k] * dt; vel[j + 2] *= drag;
      if (RISE[k]) { vel[j] += 1.2 * dt; vel[j + 2] += 0.5 * dt; } // a light wind toward the east
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      rot[i] += spin[i] * dt;
      let r = base[j], g = base[j + 1], b = base[j + 2], a = 1, s = s0[i];
      if (k === FIRE) {
        // yellow white, then orange, then dark red as it burns out
        if (f < 0.3) { const u = f / 0.3; r = 1; g = 0.9 - 0.42 * u; b = 0.5 - 0.4 * u; }
        else { const u = (f - 0.3) / 0.7; r = 1 - 0.65 * u; g = 0.48 - 0.38 * u; b = 0.1 - 0.05 * u; }
        a = Math.min(1, age[i] * 8) * Math.pow(1 - f, 1.3);
        s = s0[i] * (1.1 - 0.6 * f);
      } else if (k === FIREBALL) {
        // a fireball: white hot, orange, dark red, then it turns into smoke
        if (f < 0.15) { const u = f / 0.15; r = 1; g = 0.95 - 0.35 * u; b = 0.75 - 0.57 * u; }
        else if (f < 0.55) { const u = (f - 0.15) / 0.4; r = 1 - 0.6 * u; g = 0.6 - 0.47 * u; b = 0.18 - 0.12 * u; }
        else { const u = Math.min(1, (f - 0.55) / 0.2); r = (0.4 - 0.26 * u) * (1 - u + u * shade); g = (0.13 - 0.01 * u) * (1 - u + u * shade); b = (0.06 + 0.06 * u) * (1 - u + u * shade); }
        a = f < 0.6 ? 1 : (1 - f) / 0.4;
        s = s0[i] + (s1[i] - s0[i]) * (1 - Math.pow(1 - f, 3));
      } else if (k === SMOKE || k === STEAM || k === DUST || k === TRAIL) {
        const peak = k === SMOKE ? 0.62 : k === STEAM ? 0.42 : 0.5;
        a = peak * Math.min(1, f * 5) * Math.pow(1 - f, 1.2);
        s = s0[i] + (s1[i] - s0[i]) * Math.sqrt(f);
        r *= shade; g *= shade; b *= shade;
      } else if (k === SPRAY) {
        a = 0.85 * Math.min(1, f * 10) * (1 - f);
        s = s0[i] + (s1[i] - s0[i]) * f;
        const w = 0.45 + 0.55 * shade;
        r *= w; g *= w; b *= w;
      } else if (k === FLASH) {
        a = (1 - f) * (1 - f);
        s = s0[i] + (s1[i] - s0[i]) * f;
      } else if (k === SPARK) {
        a = 1 - f;
      } else {
        a = (1 - f) * Math.min(1, f * 8);
        s = s0[i] + (s1[i] - s0[i]) * f;
      }
      col[c] = r; col[c + 1] = g; col[c + 2] = b; col[c + 3] = a;
      size[i] = s;
    }
    pool.live = live;
    aPos.needsUpdate = aCol.needsUpdate = aSize.needsUpdate = aRot.needsUpdate = true;
  };
  return pool;
}

export function buildKaiju() {
  const group = new THREE.Group();
  group.name = "kaiju";
  group.visible = false;
  const rand = mulberry32(1954);

  // ---------- Textures ----------
  // A soft round glow
  const glowTex = canvasTexture(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.2, "rgba(255,255,255,0.8)");
    gr.addColorStop(0.5, "rgba(255,255,255,0.25)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
  // A lumpy puff: a few soft blobs on top of each other
  const puffTex = canvasTexture(64, (g, s) => {
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9, d = i ? s * 0.15 : 0, r = s * (i ? 0.2 : 0.3);
      const x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,0.6)");
      gr.addColorStop(0.6, "rgba(255,255,255,0.3)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }
  });
  // A soft ring for shockwaves and splash rings
  const ringTex = canvasTexture(128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(0.62, "rgba(255,255,255,0)");
    gr.addColorStop(0.86, "rgba(255,255,255,0.9)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
  // White foam: many little blobs inside a circle that fades at the edge
  const foamTex = canvasTexture(128, (g, s) => {
    const r = mulberry32(7);
    for (let i = 0; i < 260; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * s * 0.46;
      const x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d, rr = 2 + r() * 7;
      g.fillStyle = `rgba(255,255,255,${(0.5 * (1 - d / (s * 0.5))).toFixed(2)})`;
      g.beginPath();
      g.arc(x, y, rr, 0, 6.28);
      g.fill();
    }
  });

  // ---------- Materials ----------
  // Skin: dark charcoal green, flat shaded scales, with a cool rim light where it curves away
  const rimU = { value: new THREE.Color(0.02, 0.05, 0.06) };
  const skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.05 });
  skinMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rimU;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\nfloat rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);\ntotalEmissiveRadiance += uRim * rimF;"
      );
  };
  // Plates and eyes: pale bone that glows blue. uCharge runs from 0 (tail tip) to 1 (head) and
  // lights every plate it has passed; uBoost is how bright the lit ones get.
  const glowU = { uCharge: { value: -1 }, uBoost: { value: 0 }, uBase: { value: 0.5 }, uTime: { value: 0 } };
  const plateMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, emissive: new THREE.Color("#5cc8ff") });
  plateMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, glowU);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aGlow;\nvarying vec2 vGlow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aGlow;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uCharge, uBoost, uBase, uTime;\nvarying vec2 vGlow;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float lit = 1.0 - smoothstep(uCharge - 0.1, uCharge, vGlow.x);
        float tip = 0.3 + 0.7 * vGlow.y;
        float shimmer = 0.85 + 0.15 * sin(uTime * 25.0 + vGlow.x * 60.0);
        totalEmissiveRadiance = emissive * tip * (uBase + uBoost * lit * shimmer);`
      );
  };

  // ---------- The monster's skeleton (Groups) and meshes ----------
  // root: the ground point under its feet, turned to its heading, scaled while it grows.
  // body: a fixed scale so the full-size model is TALL meters high.
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  group.add(root);
  const HIP = 41; // hip height (model meters), so the soles touch y = 0
  const hips = new THREE.Group();
  hips.position.y = HIP;
  body.add(hips);
  const addMesh = (parent, skinGeos, glowGeos) => {
    if (skinGeos && skinGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(skinGeos), skinMat);
      parent.add(m);
    }
    if (glowGeos && glowGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(glowGeos), plateMat);
      parent.add(m);
    }
  };
  const SKIN = "#2a332c", DARK = "#1c231f", BELLY = "#46443a", CLAW = "#bfb7a2";
  const sk = (g, color = SKIN, belly = null, bump = 0.8) => paintScales(lumpy(g, bump), rand, color, belly);

  // Torso: a spun body shape, thick at the hips, leaning its neck forward.
  // Profile is [radius, height] from below the hips (y -10) to the top of the neck (y 60).
  const TORSO = [[0.5, -11], [10, -9], [16, -3], [19, 6], [19.5, 16], [18, 28], [15, 38], [11.5, 46], [9, 53], [8, 58], [0.5, 61]];
  const radiusAt = (y) => {
    for (let i = 1; i < TORSO.length; i++) {
      if (y <= TORSO[i][1]) {
        const [r0, y0] = TORSO[i - 1], [r1, y1] = TORSO[i];
        return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
      }
    }
    return 0;
  };
  const neckShift = (y) => Math.max(0, y - 28) * 0.28; // the upper body bends forward
  const torso = new THREE.Group();
  torso.rotation.x = 0.22; // leans forward
  hips.add(torso);
  {
    const lathe = new THREE.LatheGeometry(TORSO.map(([r, y]) => new THREE.Vector2(r, y)), 12);
    const p = lathe.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * 0.85 + neckShift(p.getY(i)));
    const skin = [
      sk(lathe, SKIN, BELLY),
      sk(blob(13, 17, 9, 0, 14, 8), BELLY, null, 0.5), // belly
      sk(blob(8, 9, 6, 7, 33, 11), SKIN, BELLY, 0.5), // chest muscles
      sk(blob(8, 9, 6, -7, 33, 11), SKIN, BELLY, 0.5),
    ];
    // Three rows of plates down the back: a big middle row and two smaller side rows
    const glow = [];
    const N = 9;
    for (let k = 0; k < N; k++) {
      const y = 1 + k * 6.3, f = k / (N - 1);
      const zBack = -radiusAt(y) * 0.85 + neckShift(y);
      const slope = (-radiusAt(y + 1) * 0.85 + neckShift(y + 1)) - zBack;
      const along = new THREE.Vector3(0, 1, slope);
      const h = 9 + 9 * Math.sin(Math.min(1, f * 1.25) * Math.PI) * (1 - 0.3 * f);
      const run = 0.5 + 0.42 * f;
      glow.push(dorsalPlate(h, 7.5, new THREE.Vector3(0, y, zBack + 0.8), along, new THREE.Vector3(0, 0.3, -1), run));
      if (k > 0 && k < N - 1) {
        for (const side of [-1, 1]) {
          glow.push(dorsalPlate(h * 0.62, 5.5, new THREE.Vector3(side * 4.5, y - 2, zBack + 1.6), along, new THREE.Vector3(side * 0.5, 0.3, -1), run - 0.02));
        }
      }
    }
    addMesh(torso, skin, glow);
  }

  // Head and jaw. The head pivots at the top of the neck, the jaw hinges under the skull.
  const head = new THREE.Group();
  head.position.set(0, 55, neckShift(55) + 1);
  torso.add(head);
  const jaw = new THREE.Group();
  jaw.position.set(0, -2, 1);
  head.add(jaw);
  const mouth = new THREE.Object3D(); // where the breath comes out
  mouth.position.set(0, -2.5, 18);
  head.add(mouth);
  {
    // Skull: a box narrowed toward the snout, its top sloping down to the nose
    const skull = new THREE.BoxGeometry(13, 10, 20, 2, 2, 4);
    skull.translate(0, 3, 8);
    const p = skull.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const f = THREE.MathUtils.clamp((p.getZ(i) + 2) / 20, 0, 1), y = p.getY(i);
      p.setX(i, p.getX(i) * (1 - 0.38 * f));
      if (y > 3) p.setY(i, 3 + (y - 3) * (1 - 0.45 * f));
    }
    const teeth = [], skin = [sk(skull, SKIN, null, 0.5), sk(blob(7.5, 8, 8, 0, 2, 0), SKIN, null, 0.5)];
    for (const side of [-1, 1]) {
      skin.push(sk(blob(2.3, 1.4, 3.2, side * 4.6, 6.4, 10.5), DARK, null, 0.2)); // brow ridge
      for (let k = 0; k < 6; k++) {
        const z = 6 + k * 2, f = (z + 2) / 20;
        teeth.push(paint(spike(0.6, 1.9, side * (6.5 * (1 - 0.38 * f) - 0.7), -1.8, z, 0, -1, 0), CLAW));
      }
    }
    const glow = [
      glowPiece(new THREE.BoxGeometry(1.4, 1.1, 1.6), "#d8f4ff", 1, 1).translate(5.1, 5.2, 12),
      glowPiece(new THREE.BoxGeometry(1.4, 1.1, 1.6), "#d8f4ff", 1, 1).translate(-5.1, 5.2, 12),
      glowPiece(new THREE.BoxGeometry(7, 1.2, 13), "#3a2226", 1.15, 0).translate(0, -1.6, 9), // inside the mouth
    ];
    addMesh(head, skin.concat(teeth), glow);

    // Jaw: a narrower box with a row of teeth pointing up
    const jawGeo = new THREE.BoxGeometry(11.5, 4, 18, 2, 1, 3);
    jawGeo.translate(0, -2, 8);
    const q = jawGeo.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const f = THREE.MathUtils.clamp(q.getZ(i) / 17, 0, 1);
      q.setX(i, q.getX(i) * (1 - 0.38 * f));
      if (q.getY(i) < -1) q.setY(i, q.getY(i) + 1.2 * f);
    }
    const jawParts = [sk(jawGeo, SKIN, BELLY, 0.4)];
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const z = 5 + k * 2, f = z / 17;
        jawParts.push(paint(spike(0.55, 1.7, side * (5.4 * (1 - 0.38 * f) - 0.6), -0.2, z, 0, 1, 0), CLAW));
      }
    }
    addMesh(jaw, jawParts);
  }

  // Arms: short, hanging forward with three claws
  const arms = [-1, 1].map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 15, 37, 7);
    torso.add(arm);
    const e = [side * 1.5, -11, 5], h = [side * 0.5, -12, 15];
    const geos = [
      sk(blob(5.5, 6, 5.5, 0, -1, 0), SKIN, null, 0.4),
      sk(limb(4.6, 3.6, [0, 0, 0], e)),
      sk(limb(3.6, 3.0, e, h)),
      sk(blob(3, 2.2, 3.4, h[0], h[1], h[2] + 1), SKIN, null, 0.3),
    ];
    for (let k = -1; k <= 1; k++) geos.push(paint(spike(0.8, 3, h[0] + k * 1.8, h[1] - 0.5, h[2] + 3, 0, -0.6, 1), CLAW));
    addMesh(arm, geos);
    arm.userData.side = side;
    return arm;
  });

  // Legs: a big haunch and thigh, a knee, a shin and a wide foot with toe claws
  const legs = [-1, 1].map((side) => {
    const leg = new THREE.Group();
    leg.position.set(side * 12.5, -1, 0);
    hips.add(leg);
    addMesh(leg, [sk(blob(12, 14, 13, 0, -6, 0), SKIN, BELLY), sk(limb(9.5, 7.5, [0, -8, 1], [0, -20, 3]), SKIN, BELLY)]);
    const knee = new THREE.Group();
    knee.position.set(0, -20, 3);
    leg.add(knee);
    const foot = new THREE.BoxGeometry(13, 5, 19, 2, 1, 2);
    foot.translate(0, -17.5, 3);
    const p = foot.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) > 5 && p.getY(i) > -16) p.setY(i, p.getY(i) - 2.2); // toes slope down
    const geos = [sk(blob(7, 6, 7, 0, -1, 0)), sk(limb(7.6, 5.8, [0, 0, 0], [0, -15, -1.5])), sk(foot, DARK), sk(blob(6, 4, 6, 0, -16, -5), DARK)];
    for (let k = -1; k <= 1; k++) geos.push(paint(spike(1.2, 4, k * 4.2, -18.8, 12, 0, -0.3, 1), CLAW));
    addMesh(knee, geos);
    const sole = new THREE.Object3D(); // the ground point under this foot
    sole.position.set(0, -20, 3);
    knee.add(sole);
    return { leg, knee, sole, side, lastCos: 0 };
  });

  // Tail: six segments, each a child of the one before, so a small turn on each makes it curve
  const TAIL_R = [13, 11, 9, 7, 5, 3.2, 0.8];
  const TAIL_L = [30, 27, 25, 22, 20, 18];
  const TAIL_PITCH = [-0.27, -0.12, -0.02, 0.07, 0.11, 0.1];
  const tail = [];
  {
    let parent = hips, z0 = -8;
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 2 : 0, z0);
      seg.rotation.x = TAIL_PITCH[i];
      parent.add(seg);
      const L = TAIL_L[i], r0 = TAIL_R[i], r1 = TAIL_R[i + 1];
      const skin = [sk(limb(r0, r1, [0, 0, r0 * 0.45], [0, 0, -L], 9), SKIN, null, 0.6)];
      const glow = [];
      const n = i < 4 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, z = -L * t, r = r0 + (r1 - r0) * t;
        const run = 0.5 * (1 - (i + t) / 6);
        const h = Math.max(2.5, 10 - i * 1.4 - t * 1.4);
        glow.push(dorsalPlate(h, Math.max(2.5, 7 - i * 0.8), new THREE.Vector3(0, r * 0.9, z), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), run));
        if (i < 3) {
          for (const side of [-1, 1]) {
            glow.push(dorsalPlate(h * 0.6, Math.max(2, 5 - i * 0.7), new THREE.Vector3(side * r * 0.38, r * 0.8, z - 1.5), new THREE.Vector3(0, 0, 1), new THREE.Vector3(side * 0.55, 1, 0), run - 0.01));
          }
        }
      }
      addMesh(seg, skin, glow);
      tail.push(seg);
      parent = seg;
      z0 = -L;
    }
  }

  // Points on the body that missiles aim at and that drip water as it rises
  const marker = (parent, x, y, z) => {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const chest = marker(torso, 0, 30, 15);
  const hitPoints = [chest, marker(torso, 14, 38, 4), marker(torso, -14, 38, 4), marker(head, 0, 4, 6),
    marker(torso, 0, 20, -14), marker(tail[0], 0, 8, -12), marker(hips, 13, -6, 6), marker(hips, -13, -6, 6)];
  // Three points on the tail (the middle, near the end, the tip) that knock buildings down
  const tailPoints = [marker(tail[2], 0, 0, -TAIL_L[2]), marker(tail[4], 0, 0, -TAIL_L[4]), marker(tail[5], 0, 0, -TAIL_L[5])];
  const dripPoints = hitPoints.concat([marker(arms[0], -0.5, -12, 15), marker(arms[1], 0.5, -12, 15), marker(tail[1], 0, 6, -10), marker(tail[2], 0, 5, -12)]);

  // Fit the full-size model to TALL meters (top of the head or plates)
  root.updateMatrixWorld(true);
  const fit = TALL / new THREE.Box3().setFromObject(body).max.y;
  body.scale.setScalar(fit);

  // ---------- Effects: particle pools, debris, rings, foam, beam ----------
  const FIXED = 40; // fixed light slots at the start of the glow pool
  const L_BURNER = 0, L_RED = 6, L_GREEN = 12, L_STROBE = 18, L_MISSILE = 24, L_HELI = 36, L_MOUTH = 39;
  const smoke = makePool(1250, 0, false, puffTex);
  const glow = makePool(650, FIXED, true, glowTex);
  group.add(smoke.points, glow.points);

  // Debris: small boxes thrown up by explosions, falling back and lying on the ground
  const debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#4a4540", roughness: 1, flatShading: true }), DEBRIS);
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.frustumCulled = false;
  group.add(debrisMesh);
  const deb = { pos: new Float32Array(DEBRIS * 3), vel: new Float32Array(DEBRIS * 3), spin: new Float32Array(DEBRIS * 3), rot: new Float32Array(DEBRIS * 3), size: new Float32Array(DEBRIS), life: new Float32Array(DEBRIS), next: 0, live: 0 };
  const _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _mq = new THREE.Quaternion(), _mm = new THREE.Matrix4();
  const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < DEBRIS; i++) debrisMesh.setMatrixAt(i, ZERO_M);
  const throwDebris = (x, y, z, n, speed) => {
    for (let k = 0; k < n; k++) {
      const i = deb.next, j = i * 3;
      deb.next = (deb.next + 1) % DEBRIS;
      deb.pos[j] = x + rnd() * 10; deb.pos[j + 1] = y + 3; deb.pos[j + 2] = z + rnd() * 10;
      const a = Math.random() * 6.28, out = speed * (0.3 + Math.random() * 0.7);
      deb.vel[j] = Math.cos(a) * out; deb.vel[j + 1] = speed * (0.6 + Math.random() * 0.9); deb.vel[j + 2] = Math.sin(a) * out;
      for (let c = 0; c < 3; c++) { deb.spin[j + c] = rnd() * 6; deb.rot[j + c] = Math.random() * 6; }
      deb.size[i] = 2 + Math.random() * 5;
      deb.life[i] = 7 + Math.random() * 5;
    }
  };

  // Rings on the ground or water: splash rings, dust rings and shockwaves
  const RINGS = 3;
  const ringGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < RINGS; i++) {
    const mat = new THREE.MeshBasicMaterial({ map: i === 0 ? ringTex : null, transparent: true, depthWrite: false, fog: true });
    mat.map = ringTex;
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    rings.push({ mesh, mat, t: 0, life: 1, r: 1, alpha: 1 });
  }
  let ringNext = 0;
  const addRing = (x, y, z, radius, life, color, additive, alpha) => {
    const ring = rings[ringNext];
    ringNext = (ringNext + 1) % RINGS;
    ring.mesh.position.set(x, y, z);
    ring.mat.color.set(color);
    ring.mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    ring.t = 0; ring.life = life; ring.r = radius; ring.alpha = alpha;
    ring.mesh.visible = true;
  };

  // Foam around its legs while it stands in the water
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false, fog: true }));
  foam.visible = false;
  foam.renderOrder = 1;
  group.add(foam);

  // The atomic breath: two open cylinders from the mouth to the target, a thin white core and a
  // wide blue glow, brightest where they face the camera so the edges fade out softly
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  const beamMat = (color, power, opacity) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uPow: { value: power }, uOpacity: { value: opacity }, uTime: glowU.uTime,
      uLen: { value: 100 } },
    vertexShader: `uniform float uLen; varying vec3 vN; varying vec3 vV; varying float vAlong;
      void main() {
        vN = normalize(normalMatrix * normal);
        // Thin where it leaves the mouth, full width about 30 m out, so it reads as coming out of
        // the jaws instead of a tube stuck onto the head
        vec3 p = position;
        p.xy *= mix(0.12, 1.0, smoothstep(0.0, 30.0 / uLen, p.z));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vV = normalize(-mv.xyz);
        vAlong = position.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uPow, uOpacity, uTime;
      varying vec3 vN; varying vec3 vV; varying float vAlong;
      void main() {
        float facing = pow(abs(dot(normalize(vN), normalize(vV))), uPow);
        float ripple = 0.75 + 0.25 * sin(vAlong * 60.0 - uTime * 70.0);
        gl_FragColor = vec4(uColor * ripple, facing * uOpacity);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beamCore = new THREE.Mesh(beamGeo, beamMat("#eaf8ff", 1.2, 1));
  const beamHalo = new THREE.Mesh(beamGeo, beamMat("#3aa8ff", 2.2, 0.75));
  for (const b of [beamCore, beamHalo]) { b.visible = false; b.frustumCulled = false; b.renderOrder = 4; group.add(b); }

  // ---------- Jets ----------
  // A low-poly fighter, nose toward +Z, about 25 m long (a bit bigger than real so it reads)
  const JET_SCALE = 1.35;
  const jetGeo = (() => {
    const g = [
      paint(limb(1.4, 1.1, [0, 0, -9], [0, 0.2, 5], 8), "#8c939a"), // fuselage
      paint(limb(1.1, 0.05, [0, 0.2, 5], [0, 0, 11], 8), "#9aa1a8"), // nose
      paint(blob(0.9, 0.8, 2.4, 0, 1.1, 4), "#1d2630"), // canopy
      paint(slab([[0, 3], [6.8, -3.5], [6.8, -5], [0, -5]], 0.35), "#7d848b"), // wings
      paint(slab([[0, 3], [-6.8, -3.5], [-6.8, -5], [0, -5]], 0.35), "#7d848b"),
      paint(slab([[0, -6.5], [3.4, -9], [3.4, -10], [0, -10]], 0.3), "#7d848b"), // tail planes
      paint(slab([[0, -6.5], [-3.4, -9], [-3.4, -10], [0, -10]], 0.3), "#7d848b"),
      paint(fin([[-6.5, 0.5], [-9.5, 4.5], [-10.3, 4.5], [-10, 0.5]], 0.3), "#737a81").translate(1, 0, 0), // twin fins
      paint(fin([[-6.5, 0.5], [-9.5, 4.5], [-10.3, 4.5], [-10, 0.5]], 0.3), "#737a81").translate(-1, 0, 0),
      paint(limb(0.9, 0.9, [0.6, 0, -10.2], [0.6, 0, -9], 6), "#2b2b2b"), // engine nozzles
      paint(limb(0.9, 0.9, [-0.6, 0, -10.2], [-0.6, 0, -9], 6), "#2b2b2b"),
    ];
    const m = mergeGeometries(g);
    m.scale(JET_SCALE, JET_SCALE, JET_SCALE);
    return m;
  })();
  const jetMesh = new THREE.InstancedMesh(jetGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.3 }), JETS);
  jetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  jetMesh.frustumCulled = false;
  const WHITE = new THREE.Color(1, 1, 1), BURNT = new THREE.Color(0.25, 0.22, 0.2);
  for (let i = 0; i < JETS; i++) { jetMesh.setMatrixAt(i, ZERO_M); jetMesh.setColorAt(i, WHITE); }
  group.add(jetMesh);
  // mode: off (waiting to arrive), fly (circling), attack, break (pulling away), fall, leave
  const jets = [];
  for (let i = 0; i < JETS; i++) {
    jets.push({ mode: "off", pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), q: new THREE.Quaternion(), goal: new THREE.Vector3(),
      vel: new THREE.Vector3(), R: 0, H: 0, wait: 0, attackIn: 0, fired: 0, fireT: 0, timer: 0, bank: 0, roll: 0, smokeT: 0 });
  }
  const missiles = [];
  for (let i = 0; i < MISSILES; i++) missiles.push({ on: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), target: 0, age: 0, trail: 0 });

  // ---------- News helicopter ----------
  const heli = new THREE.Group();
  heli.visible = false;
  group.add(heli);
  {
    const g = [
      paint(blob(2.2, 2.1, 4.2, 0, 0, 0.8), "#e8e6e0"),
      paint(blob(2.25, 0.8, 3, 0, -0.4, 1), "#2c5aa0"), // blue stripe
      paint(blob(1.6, 1.2, 1.6, 0, 0.4, 4), "#1b232c"), // windscreen
      paint(limb(0.8, 0.35, [0, 0.5, -2.5], [0, 1.2, -10], 6), "#e8e6e0"), // tail boom
      paint(fin([[-9, 1], [-10.5, 4], [-11, 4], [-10.6, 0.8]], 0.3), "#2c5aa0"),
      paint(limb(0.15, 0.15, [1.6, -2.6, -2], [1.6, -2.6, 3], 4), "#333333"), // skids
      paint(limb(0.15, 0.15, [-1.6, -2.6, -2], [-1.6, -2.6, 3], 4), "#333333"),
      paint(limb(0.5, 0.5, [0, 2, 0.5], [0, 3, 0.5], 6), "#555555"), // rotor mast
    ];
    const m = new THREE.Mesh(mergeGeometries(g), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5 }));
    heli.add(m);
  }
  const rotor = new THREE.Mesh(mergeGeometries([paint(new THREE.BoxGeometry(14, 0.15, 0.7), "#2a2a2a"), paint(new THREE.BoxGeometry(0.7, 0.15, 14), "#2a2a2a")]), new THREE.MeshStandardMaterial({ vertexColors: true }));
  rotor.position.set(0, 3.1, 0.5);
  heli.add(rotor);
  heli.scale.setScalar(1.6);


  // ---------- State ----------
  const S = {
    phase: "off", time: 0, phaseT: 0, night: 0,
    feet: new THREE.Vector3(), heading: 0, scale: 1, rootY: 0, leaveY: 0, wp: 0,
    gait: 0, step: 0, aimYaw: 0, aimPitch: 0, jawOpen: 0, roarT: 0,
    // roar and jawShown follow roarT and jawOpen smoothly, so the arms and jaw never snap
    roar: 0, jawShown: 0,
    rampTurn: 0, rampTimer: 0, shake: 0, splashT: 0,
  };
  // breath: state 0 idle, 1 charging, 2 firing, 3 cooling down
  const br = { state: 0, t: 0, next: 4, from: new THREE.Vector3(), to: new THREE.Vector3(), end: new THREE.Vector3(),
    jet: -1, water: false, tick: 0, hitJet: false, dur: 1.6, boost: 0,
    // mega: the big charged breath; charge: how long this breath charges; count: breaths in the rampage
    mega: false, charge: 1.5, count: 0 };
  const fires = [];
  for (let i = 0; i < FIRES; i++) fires.push({ on: false, x: 0, y: 0, z: 0, r: 0, str: 0, tF: 0, tS: 0, tG: 0 });
  let fireNext = 0;
  const heliS = { on: false, wait: 0, pos: new THREE.Vector3(), angle: 0 };

  // Scratch vectors used every frame (no allocations in update)
  const camPos = new THREE.Vector3(), mouthW = new THREE.Vector3(), chestW = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const _look = new THREE.Matrix4(), _bankQ = new THREE.Quaternion(), ORIGIN = new THREE.Vector3(), Z_AXIS = new THREE.Vector3(0, 0, 1);
  const jetScale = new THREE.Vector3(1, 1, 1), oldDir = new THREE.Vector3();
  // tail: three points along the tail (world positions), so world.js can wreck what it sweeps through
  const out = { phase: "off", pos: new THREE.Vector3(), heading: 0, height: 0, shake: 0, blasts: [],
    tail: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    // firing: 1 while the big breath charges and fires; beamEnd: where it hits, so the camera can
    // look there
    firing: 0, beamEnd: new THREE.Vector3() };

  // Camera shake from something at (x, y, z): strong up close, fading with distance
  const kick = (amount, x, y, z) => {
    const d = Math.hypot(camPos.x - x, camPos.y - y, camPos.z - z);
    S.shake = Math.max(S.shake, Math.min(1, amount * Math.min(1, 450 / Math.max(1, d))));
  };

  // ---------- Explosions ----------
  // k = size (1 = the breath impact). blue: the first flash is the breath's blue white.
  const boom = (x, y, z, k, blue) => {
    glow.spawn(FLASH, x, y + 12 * k, z, 0, 0, 0, 0.4, 70 * k, 190 * k, blue ? 0.7 : 1, blue ? 0.9 : 0.8, blue ? 1 : 0.55);
    const nF = Math.round(10 * k + 2);
    for (let i = 0; i < nF; i++) {
      smoke.spawn(FIREBALL, x + rnd() * 16 * k, y + 4 + Math.random() * 12 * k, z + rnd() * 16 * k,
        rnd() * 14 * k, (10 + Math.random() * 22) * k, rnd() * 14 * k, 1.6 + Math.random() * 1.3, 18 * k, (40 + Math.random() * 40) * k, 1, 1, 1);
    }
    for (let i = 0; i < Math.round(28 * k + 4); i++) {
      const a = Math.random() * 6.28, sp = (50 + Math.random() * 80) * k;
      glow.spawn(SPARK, x, y + 5, z, Math.cos(a) * sp * 0.7, sp * (0.4 + Math.random() * 0.8), Math.sin(a) * sp * 0.7, 1 + Math.random() * 1.2, 3 + 2 * k, 0, 1, 0.65, 0.3);
    }
    for (let i = 0; i < Math.round(8 * k + 2); i++) {
      smoke.spawn(SMOKE, x + rnd() * 20 * k, y + 15 * k + Math.random() * 25 * k, z + rnd() * 20 * k,
        rnd() * 5, 7 + Math.random() * 8, rnd() * 5, 7 + Math.random() * 5, 30 * k, 120 * k, 0.17, 0.16, 0.15);
    }
    throwDebris(x, y, z, Math.round(22 * k), 45 * k);
    addRing(x, y + 1.5, z, 170 * k, 1.2, "#ffb070", true, 0.9);
    kick(1.1 * k, x, y, z);
  };
  // A small hit on the monster's body or a jet blowing up in the air
  const smallBoom = (x, y, z, k) => {
    glow.spawn(FLASH, x, y, z, 0, 0, 0, 0.3, 20 * k, 55 * k, 1, 0.8, 0.5);
    for (let i = 0; i < 3 + Math.round(2 * k); i++) {
      smoke.spawn(FIREBALL, x + rnd() * 4 * k, y + rnd() * 4 * k, z + rnd() * 4 * k, rnd() * 8, rnd() * 8 + 4, rnd() * 8, 0.9 + Math.random() * 0.6, 6 * k, (16 + Math.random() * 10) * k, 1, 1, 1);
    }
    for (let i = 0; i < 12; i++) glow.spawn(SPARK, x, y, z, rnd() * 50, rnd() * 40 + 15, rnd() * 50, 0.7 + Math.random() * 0.6, 2.5, 0, 1, 0.7, 0.35);
    for (let i = 0; i < 3; i++) smoke.spawn(SMOKE, x + rnd() * 5, y + rnd() * 5, z + rnd() * 5, rnd() * 3, 4, rnd() * 3, 4 + Math.random() * 2, 10 * k, 40 * k, 0.2, 0.19, 0.18);
    kick(0.15 * k, x, y, z);
  };
  // The breath hitting water: a column of steam and spray instead of fire
  const steamBoom = (x, z, k) => {
    glow.spawn(FLASH, x, 8, z, 0, 0, 0, 0.35, 60 * k, 150 * k, 0.7, 0.9, 1);
    for (let i = 0; i < 26 * k; i++) smoke.spawn(SPRAY, x + rnd() * 15, 2, z + rnd() * 15, rnd() * 20, 30 + Math.random() * 40, rnd() * 20, 2.5 + Math.random(), 10, 30, 0.92, 0.95, 1);
    for (let i = 0; i < 10 * k; i++) smoke.spawn(STEAM, x + rnd() * 20, 5 + Math.random() * 20, z + rnd() * 20, rnd() * 4, 8 + Math.random() * 8, rnd() * 4, 7 + Math.random() * 4, 30, 110, 0.85, 0.86, 0.88);
    addRing(x, 0.6, z, 160 * k, 2, "#ffffff", false, 0.8);
    kick(0.8 * k, x, 0, z);
  };
  // A fire that keeps burning (flames and a rising smoke column) until stop()
  const addFire = (x, y, z, r) => {
    const f = fires[fireNext];
    fireNext = (fireNext + 1) % FIRES;
    f.on = true; f.x = x; f.y = y; f.z = z; f.r = r; f.str = 0; f.tF = 0; f.tS = 0; f.tG = 0;
  };
  // A blast for world.js: wreck the buildings within r meters of (x, z)
  const blast = (x, z, r) => { out.blasts.push({ x, z, r }); };

  // ---------- start / stop ----------
  const hideAll = () => {
    smoke.clear();
    glow.clear();
    for (let i = 0; i < DEBRIS; i++) { deb.life[i] = 0; debrisMesh.setMatrixAt(i, ZERO_M); }
    debrisMesh.instanceMatrix.needsUpdate = true;
    for (const j of jets) j.mode = "off";
    for (let i = 0; i < JETS; i++) jetMesh.setMatrixAt(i, ZERO_M);
    jetMesh.instanceMatrix.needsUpdate = true;
    for (const m of missiles) m.on = false;
    for (const f of fires) f.on = false;
    for (const r of rings) r.mesh.visible = false;
    beamCore.visible = beamHalo.visible = foam.visible = heli.visible = false;
    heliS.on = false;
  };

  const start = () => {
    hideAll();
    S.phase = "rising";
    S.time = 0; S.phaseT = 0; S.wp = 0; S.gait = 0; S.step = 0; S.shake = 0;
    S.aimYaw = 0; S.aimPitch = 0; S.jawOpen = 0; S.roarT = 0; S.splashT = 0; S.roar = 0; S.jawShown = 0;
    S.feet.set(EMERGE[0], 0, EMERGE[1]);
    S.heading = Math.atan2(PATH[0][0] - EMERGE[0], PATH[0][1] - EMERGE[1]);
    br.state = 0; br.next = 4; br.boost = 0; br.mega = false; br.count = 0;
    glowU.uCharge.value = -1;
    glowU.uBoost.value = 0;
    for (let i = 0; i < JETS; i++) {
      const j = jets[i];
      j.mode = "off";
      j.wait = 4 + i * 0.7; // they arrive a few seconds after it starts to rise
      j.R = 260 + Math.random() * 180;
      j.H = 160 + Math.random() * 220;
      j.attackIn = 8 + Math.random() * 10;
      jetMesh.setColorAt(i, WHITE);
    }
    jetMesh.instanceColor.needsUpdate = true;
    heliS.wait = 8;
    for (const l of legs) l.lastCos = 0;
    group.visible = true;
  };

  const stop = () => {
    if (S.phase === "off" || S.phase === "leaving") return;
    S.phase = "leaving";
    S.phaseT = 0;
    S.leaveY = S.rootY;
    br.state = 0;
    beamCore.visible = beamHalo.visible = false;
    for (const j of jets) {
      if (j.mode === "fly" || j.mode === "attack" || j.mode === "break") {
        j.mode = "leave";
        j.goal.copy(j.pos).addScaledVector(j.dir, 3000).setY(600);
      } else if (j.mode === "off") j.wait = 1e9;
    }
  };

  // ---------- The monster's pose for this frame ----------
  const pose = (dt, T) => {
    const amp = S.gait;
    const ph = S.step;
    // Legs: the thigh swings, the knee lifts the foot only while it swings forward
    for (const l of legs) {
      const p = ph + (l.side > 0 ? Math.PI : 0);
      l.leg.rotation.x = -0.24 * amp * Math.sin(p);
      l.knee.rotation.x = 0.5 * amp * Math.pow(Math.max(0, Math.cos(p)), 1.5);
    }
    // Hips drop at each footfall and roll the weight from side to side
    hips.position.y = HIP - 1.8 * amp * Math.pow(1 - Math.abs(Math.cos(ph)), 2) - (S.phase === "leaving" ? 3 * Math.min(1, S.phaseT) : 0);
    hips.rotation.z = 0.045 * amp * Math.sin(ph);
    hips.rotation.y = 0.05 * amp * Math.sin(ph);
    // Torso leans, twists toward what it is aiming at
    const breathe = Math.sin(T * 1.3);
    torso.rotation.x = 0.22 + 0.02 * breathe + 0.03 * amp * Math.abs(Math.sin(ph)) + (S.phase === "rising" ? -0.12 * (1 - S.phaseT / RISE_TIME) : 0);
    torso.rotation.y = -0.05 * amp * Math.sin(ph) + S.aimYaw * 0.35;
    torso.rotation.z = -0.03 * amp * Math.sin(ph);
    head.rotation.y = S.aimYaw * 0.65;
    head.rotation.x = -0.22 + S.aimPitch + 0.02 * breathe;
    S.jawShown += (S.jawOpen - S.jawShown) * (1 - Math.exp(-dt * 8));
    jaw.rotation.x = 0.06 + S.jawShown * 0.55;
    // Arms swing with the opposite leg, and lift when it roars (eased, so they rise and fall)
    const roarGoal = S.phase === "rising" ? Math.min(1, S.phaseT / 3) : S.roarT > 0 ? 1 : 0;
    S.roar += (roarGoal - S.roar) * (1 - Math.exp(-dt * 2.5));
    const roar = S.roar;
    for (const a of arms) {
      const swing = 0.2 * amp * Math.sin(ph + (a.userData.side > 0 ? 0 : Math.PI));
      a.rotation.x = THREE.MathUtils.lerp(a.rotation.x, swing - 0.65 * roar + 0.05 * breathe, 1 - Math.exp(-dt * 4));
      a.rotation.z = a.userData.side * (0.12 + 0.18 * roar);
    }
    // Tail: a wave runs down it, bigger toward the tip, plus a slow idle sway
    for (let i = 0; i < tail.length; i++) {
      const w = 0.045 + 0.025 * i;
      tail[i].rotation.y = w * (amp * Math.sin(ph - 0.6 * i - 0.8) * 1.6 + 0.7 * Math.sin(T * 0.6 - i * 0.55));
      tail[i].rotation.x = TAIL_PITCH[i] + 0.02 * Math.sin(T * 0.8 - i * 0.6);
    }
  };

  // ---------- Breath ----------
  const pickTarget = () => {
    br.jet = -1;
    // Sometimes it goes for a jet that is close and in front (never with the big breath)
    if (!br.mega && Math.random() < 0.3) {
      for (let i = 0; i < JETS; i++) {
        const j = jets[i];
        if (j.mode !== "fly" || j.pos.y < 80) continue;
        const d = Math.hypot(j.pos.x - S.feet.x, j.pos.z - S.feet.z);
        const off = Math.abs(wrapAngle(Math.atan2(j.pos.x - S.feet.x, j.pos.z - S.feet.z) - S.heading));
        if (d < 650 && off < 1.1) { br.jet = i; break; }
      }
    }
    // A point on the ground 250 to 650 m ahead or to the side, on land if it can find one
    let x = 0, z = 0, ang = 0;
    for (let k = 0; k < 8; k++) {
      ang = S.heading + rnd() * 1.0;
      const d = 250 + Math.random() * 400;
      x = S.feet.x + Math.sin(ang) * d;
      z = S.feet.z + Math.cos(ang) * d;
      if (z < SHORE_Z) break;
    }
    br.water = z >= SHORE_Z;
    br.from.set(x, groundAt(z), z);
    // The big breath sweeps 300 to 420 m sideways across the city; a normal one 45 to 95 m
    const side = Math.random() < 0.5 ? -1 : 1, sweep = br.mega ? 300 + Math.random() * 120 : 45 + Math.random() * 50;
    br.to.set(x + Math.cos(ang) * sweep * side + Math.sin(ang) * 30, 0, z - Math.sin(ang) * sweep * side + Math.cos(ang) * 30);
    br.to.y = groundAt(br.to.z);
    br.dur = br.mega ? 3.2 : br.jet >= 0 ? 1.1 : 1.6;
    S.rampTurn = ang; // in the rampage it turns its whole body toward the target
  };
  const aimPoint = (target) => (br.jet >= 0 && jets[br.jet].mode === "fly" ? jets[br.jet].pos : target);

  const updateBreath = (dt) => {
    const canFire = S.phase === "walking" || S.phase === "rampage";
    if (br.state === 0) {
      br.next -= dt;
      br.boost = Math.max(0, br.boost - dt * 1.5);
      glowU.uCharge.value = br.boost > 0 ? 1.3 : -1;
      if (canFire && br.next <= 0) {
        // In the rampage every third breath (starting with the first) is the big one: it charges
        // twice as long, roars, then sweeps a wide beam that levels several blocks
        if (S.phase === "rampage") br.count++;
        br.mega = S.phase === "rampage" && br.count % 3 === 1;
        br.charge = br.mega ? 3 : 1.5;
        pickTarget(); br.state = 1; br.t = 0;
      }
    } else if (br.state === 1) {
      // Charging: the plates light up from the tail tip to the head
      br.t += dt;
      const k = br.t / br.charge;
      glowU.uCharge.value = -0.1 + 1.35 * k;
      if (br.mega) S.shake = Math.max(S.shake, 0.25 * k); // the ground trembles while it charges
      br.boost = Math.min(1, k * 1.5);
      S.jawOpen = Math.max(S.jawOpen, k * 0.8);
      if (k > 0.75) glow.spawn(GLOW, mouthW.x + rnd() * 6, mouthW.y + rnd() * 6, mouthW.z + rnd() * 6, rnd() * 4, rnd() * 4, rnd() * 4, 0.3, 6, 14, 0.5, 0.85, 1);
      if (!canFire) br.state = 0;
      else if (br.t >= br.charge) { br.state = 2; br.t = 0; br.tick = 0; br.hitJet = false; br.first = true; }
    } else if (br.state === 2) {
      // Firing: the beam runs from the mouth to the target, sweeping across it
      br.t += dt;
      const k = Math.min(1, br.t / br.dur);
      glowU.uCharge.value = 1.3;
      S.jawOpen = 1;
      const j = br.jet >= 0 ? jets[br.jet] : null;
      if (j && !br.hitJet && j.mode === "fly") br.end.copy(j.pos);
      else if (!j) br.end.lerpVectors(br.from, br.to, k * k * (3 - 2 * k));
      if (j && !br.hitJet && br.t > 0.35) {
        // caught a jet: it blows up and falls
        br.hitJet = true;
        if (j.mode === "fly") {
          smallBoom(j.pos.x, j.pos.y, j.pos.z, 2.2);
          j.mode = "fall";
          j.vel.copy(j.dir).multiplyScalar(110);
          jetMesh.setColorAt(br.jet, BURNT);
          jetMesh.instanceColor.needsUpdate = true;
        }
        // the beam carries on past it
        tmp.subVectors(br.end, mouthW).normalize();
        br.end.addScaledVector(tmp, 250);
      }
      if (!j && br.first) {
        br.first = false;
        if (br.water) steamBoom(br.from.x, br.from.z, 1);
        else { boom(br.from.x, br.from.y, br.from.z, 1, true); blast(br.from.x, br.from.z, 55 + Math.random() * 15); addFire(br.from.x, br.from.y, br.from.z, 30); }
      }
      // Along the sweep: blue glow at the end, smaller blasts, sparks and debris
      if (!j) {
        glow.spawn(FLASH, br.end.x, br.end.y + 6, br.end.z, 0, 0, 0, 0.18, 50, 80, 0.6, 0.85, 1);
        br.tick -= dt;
        if (br.tick <= 0) {
          br.tick = 0.2;
          if (!br.water && br.mega) {
            // The big breath clears everything along its sweep: a blast every 0.2 s
            boom(br.end.x, br.end.y, br.end.z, 0.7, true);
            blast(br.end.x, br.end.z, 60 + Math.random() * 15);
            if (Math.random() < 0.4) addFire(br.end.x, br.end.y, br.end.z, 25);
            throwDebris(br.end.x, br.end.y, br.end.z, 5, 40);
            kick(0.6, br.end.x, br.end.y, br.end.z);
          } else if (!br.water) {
            smallBoom(br.end.x, br.end.y + 5, br.end.z, 2.4);
            throwDebris(br.end.x, br.end.y, br.end.z, 3, 30);
          } else smoke.spawn(STEAM, br.end.x, 4, br.end.z, 0, 12, 0, 6, 25, 80, 0.85, 0.86, 0.88);
        }
      }
      // Sparkles along the beam
      for (let i = 0; i < 3; i++) {
        const u = Math.random();
        tmp.lerpVectors(mouthW, br.end, u);
        glow.spawn(GLOW, tmp.x + rnd() * 3, tmp.y + rnd() * 3, tmp.z + rnd() * 3, rnd() * 3, rnd() * 3, rnd() * 3, 0.35, 5, 12, 0.45, 0.8, 1);
      }
      if (br.t >= br.dur) {
        if (!j) {
          if (br.water) steamBoom(br.to.x, br.to.z, 0.8);
          else { boom(br.to.x, br.to.y, br.to.z, 0.8, true); blast(br.to.x, br.to.z, 38 + Math.random() * 10); addFire(br.to.x, br.to.y, br.to.z, 25); }
        }
        br.state = 3;
        br.t = 0;
      }
    } else {
      // Cooling down: the glow fades and the jaw closes
      br.t += dt;
      br.boost = Math.max(0, 1 - br.t / 1.2);
      if (br.t > 1.2) { br.state = 0; br.next = 6 + Math.random() * 3; }
    }
    glowU.uBoost.value = br.boost * (4 + 3 * S.night);
    // The beam meshes
    const firing = br.state === 2;
    beamCore.visible = beamHalo.visible = firing;
    if (firing) {
      const fade = Math.min(1, br.t / 0.1, (br.dur - br.t) / 0.15 + 0.2);
      // Start 3 m back inside the mouth, so the beam comes out from between the jaws
      tmp.subVectors(br.end, mouthW).normalize();
      tmp2.copy(mouthW).addScaledVector(tmp, -3);
      const len = tmp2.distanceTo(br.end);
      // A steady flicker in width (it used to jump randomly every frame); the big breath is wider
      const wob = (0.9 + 0.1 * Math.sin(br.t * 47) + 0.05 * Math.sin(br.t * 83)) * (br.mega ? 1.8 : 1);
      for (const b of [beamCore, beamHalo]) {
        b.position.copy(tmp2);
        b.lookAt(br.end);
        b.material.uniforms.uLen.value = len;
      }
      beamCore.scale.set(4 * wob, 4 * wob, len);
      beamHalo.scale.set(15 * wob, 15 * wob, len);
      beamCore.material.uniforms.uOpacity.value = fade;
      beamHalo.material.uniforms.uOpacity.value = 0.75 * fade;
    }
    // Only the big breath (from the start of its charge, so the camera is in place in time):
    // swinging the camera for every small breath would be restless
    out.firing = br.mega && (firing || br.state === 1) ? 1 : 0;
    out.beamEnd.copy(firing ? br.end : br.from);
    // A blue glow at the mouth while charging and firing
    const m = br.state === 1 ? (br.t / 1.5) * 0.7 : firing ? 1 : 0;
    glow.light(L_MOUTH, mouthW.x, mouthW.y, mouthW.z, 22 + 14 * m, 0.55, 0.85, 1, m);
    // The skin rim catches the blue light while it charges
    rimU.value.setRGB(0.02 + 0.05 * br.boost, 0.05 + 0.15 * br.boost, 0.06 + 0.25 * br.boost).multiplyScalar(1 + 1.5 * S.night);
  };

  // ---------- Jets, missiles, helicopter ----------
  const fireMissile = (j) => {
    for (const m of missiles) {
      if (m.on) continue;
      m.on = true;
      m.pos.copy(j.pos).addScaledVector(j.dir, 12).y -= 2;
      m.vel.copy(j.dir).multiplyScalar(200);
      m.target = Math.floor(Math.random() * hitPoints.length);
      m.age = 0;
      m.trail = 0;
      return;
    }
  };

  const updateJets = (dt, T) => {
    const cx = S.feet.x, cz = S.feet.z;
    const leaving = S.phase === "leaving";
    for (let i = 0; i < JETS; i++) {
      const j = jets[i];
      if (j.mode === "off") {
        j.wait -= dt;
        if (j.wait > 0 || leaving) { glow.light(L_BURNER + i, 0, 0, 0, 0, 0, 0, 0, 0); glow.light(L_RED + i, 0, 0, 0, 0, 0, 0, 0, 0); glow.light(L_GREEN + i, 0, 0, 0, 0, 0, 0, 0, 0); glow.light(L_STROBE + i, 0, 0, 0, 0, 0, 0, 0, 0); continue; }
        // arrive from far away, roughly from the south east
        const a = 0.6 + rnd() * 0.7 + i * 0.15;
        j.pos.set(cx + Math.cos(a) * 2600, j.H + 150, cz + Math.sin(a) * 2600);
        j.dir.set(cx - j.pos.x, 0, cz - j.pos.z).normalize();
        j.mode = "fly";
        jetMesh.setColorAt(i, WHITE);
        jetMesh.instanceColor.needsUpdate = true;
      }
      let speed = 130, turn = 0.85;
      if (j.mode === "fall") {
        // falling: gravity, spinning, trailing fire and smoke
        j.vel.y -= 30 * dt;
        j.pos.addScaledVector(j.vel, dt);
        j.dir.copy(j.vel).normalize();
        j.roll += 4 * dt;
        j.smokeT -= dt;
        if (j.smokeT <= 0) {
          j.smokeT = 0.05;
          smoke.spawn(FIRE, j.pos.x, j.pos.y, j.pos.z, rnd() * 3, 3, rnd() * 3, 0.7, 9, 0, 1, 1, 1);
          smoke.spawn(SMOKE, j.pos.x, j.pos.y, j.pos.z, rnd() * 2, 2, rnd() * 2, 5, 7, 30, 0.15, 0.14, 0.14);
        }
        const g = groundAt(j.pos.z);
        if (j.pos.y < g + 2) {
          // crash: an explosion on the ground, and a small blast if it is on land
          if (g > 0) { boom(j.pos.x, g, j.pos.z, 0.5, false); blast(j.pos.x, j.pos.z, 35); addFire(j.pos.x, g, j.pos.z, 15); }
          else steamBoom(j.pos.x, j.pos.z, 0.5);
          j.mode = "off";
          j.wait = leaving ? 1e9 : 14 + Math.random() * 10; // a replacement comes later
          jetMesh.setMatrixAt(i, ZERO_M);
          continue;
        }
      } else {
        // flying: steer toward a goal point that depends on the mode
        if (j.mode === "fly") {
          // circle: aim at a point a little ahead on our circle around the monster
          const phi = Math.atan2(j.pos.z - cz, j.pos.x - cx);
          j.goal.set(cx + Math.cos(phi + 0.45) * j.R, j.H, cz + Math.sin(phi + 0.45) * j.R);
          j.attackIn -= dt;
          if (j.attackIn <= 0 && (S.phase === "walking" || S.phase === "rampage") && Math.hypot(j.pos.x - cx, j.pos.z - cz) < 800) {
            j.mode = "attack";
            j.fired = 0;
          }
        } else if (j.mode === "attack") {
          // dive at the monster's chest and fire two missiles at about 300 m
          j.goal.copy(chestW);
          speed = 150;
          turn = 1.1;
          const d = j.pos.distanceTo(chestW);
          if (d < 330 && j.fired === 0) { fireMissile(j); j.fired = 1; j.fireT = 0.3; }
          if (j.fired === 1) { j.fireT -= dt; if (j.fireT <= 0) { fireMissile(j); j.fired = 2; } }
          if (d < 230) {
            // pull up over its head
            j.mode = "break";
            j.timer = 3.5;
            j.goal.copy(chestW).addScaledVector(j.dir, 600);
            j.goal.y = chestW.y + 300;
          }
        } else if (j.mode === "break") {
          speed = 150;
          turn = 1.1;
          j.timer -= dt;
          if (j.timer <= 0) { j.mode = "fly"; j.attackIn = 8 + Math.random() * 9; }
        } else if (j.mode === "leave") {
          speed = 160;
          turn = 0.5;
          if (j.pos.distanceTo(chestW) > 3200) { j.mode = "off"; j.wait = 1e9; jetMesh.setMatrixAt(i, ZERO_M); continue; }
        }
        oldDir.copy(j.dir);
        tmp.subVectors(j.goal, j.pos);
        if (j.mode !== "attack" && j.pos.y < 90) tmp.y = Math.max(tmp.y, 60); // keep off the rooftops
        tmp.normalize();
        const ang = j.dir.angleTo(tmp);
        if (ang > 1e-4) j.dir.lerp(tmp, Math.min(1, (turn * dt) / ang)).normalize();
        j.pos.addScaledVector(j.dir, speed * dt);
        // bank into the turn
        const turning = (oldDir.x * j.dir.z - oldDir.z * j.dir.x) / Math.max(dt, 1e-3);
        j.bank = THREE.MathUtils.lerp(j.bank, THREE.MathUtils.clamp(turning * 1.4, -1.2, 1.2), 1 - Math.exp(-dt * 3));
        j.roll = j.bank;
      }
      // Turn the jet to face its direction, rolled by its bank
      _look.lookAt(j.dir, ORIGIN, UP);
      j.q.setFromRotationMatrix(_look).multiply(_bankQ.setFromAxisAngle(Z_AXIS, j.roll));
      _mm.compose(j.pos, j.q, jetScale);
      jetMesh.setMatrixAt(i, _mm);
      // Lights: the engine glow behind it, and nav lights (red left, green right, white strobe)
      const flick = 0.8 + Math.random() * 0.4;
      tmp.set(0, 0, -11.5 * JET_SCALE).applyQuaternion(j.q).add(j.pos);
      const burn = j.mode === "fall" ? 0 : j.mode === "attack" || j.mode === "break" ? 1 : 0.65;
      glow.light(L_BURNER + i, tmp.x, tmp.y, tmp.z, 9 * flick * (0.6 + burn * 0.6), 1, 0.55, 0.25, burn);
      const nav = j.mode === "fall" ? 0 : 0.25 + 0.75 * S.night;
      const blink = (T * 1.4 + i * 0.37) % 1 < 0.5 ? 1 : 0.15;
      tmp.set(6.8 * JET_SCALE, 0.3, -4.5 * JET_SCALE).applyQuaternion(j.q).add(j.pos);
      glow.light(L_RED + i, tmp.x, tmp.y, tmp.z, 4, 1, 0.15, 0.1, nav * blink);
      tmp.set(-6.8 * JET_SCALE, 0.3, -4.5 * JET_SCALE).applyQuaternion(j.q).add(j.pos);
      glow.light(L_GREEN + i, tmp.x, tmp.y, tmp.z, 4, 0.2, 1, 0.3, nav * blink);
      tmp.set(0, 4.5 * JET_SCALE, -10 * JET_SCALE).applyQuaternion(j.q).add(j.pos);
      glow.light(L_STROBE + i, tmp.x, tmp.y, tmp.z, 6, 1, 1, 1, (T * 1.1 + i * 0.21) % 1 < 0.08 ? nav : 0);
    }
    jetMesh.instanceMatrix.needsUpdate = true;

    // Missiles: home in on a point on the monster, leave a smoke trail, blow up on its skin
    for (let i = 0; i < MISSILES; i++) {
      const m = missiles[i];
      if (!m.on) { glow.light(L_MISSILE + i, 0, 0, 0, 0, 0, 0, 0, 0); continue; }
      m.age += dt;
      tmp2.setFromMatrixPosition(hitPoints[m.target].matrixWorld);
      tmp.subVectors(tmp2, m.pos);
      const d = tmp.length();
      tmp.multiplyScalar(260 / Math.max(d, 1e-3));
      m.vel.lerp(tmp, 1 - Math.exp(-dt * 4));
      m.pos.addScaledVector(m.vel, dt);
      m.trail += m.vel.length() * dt;
      while (m.trail > 9) { m.trail -= 9; smoke.spawn(TRAIL, m.pos.x, m.pos.y, m.pos.z, rnd(), rnd() + 1, rnd(), 2.5, 2.5, 9, 0.75, 0.75, 0.74); }
      glow.light(L_MISSILE + i, m.pos.x, m.pos.y, m.pos.z, 5, 1, 0.85, 0.6, 1);
      if (d < 7 || m.age > 6 || S.phase === "leaving") {
        if (S.phase !== "leaving") smallBoom(m.pos.x, m.pos.y, m.pos.z, 1);
        m.on = false;
      }
    }
  };

  const updateHeli = (dt, T) => {
    if (!heliS.on) {
      heliS.wait -= dt;
      if (heliS.wait > 0 || S.phase === "leaving") { glow.light(L_HELI, 0, 0, 0, 0, 0, 0, 0, 0); return; }
      heliS.on = true;
      heliS.angle = Math.atan2(camPos.z - S.feet.z, camPos.x - S.feet.x) + 0.7;
      heliS.pos.set(S.feet.x + Math.cos(heliS.angle) * 1800, 260, S.feet.z + Math.sin(heliS.angle) * 1800);
      heli.visible = true;
    }
    // Hover about 700 m away, off to one side of the camera, so it stays in the shot
    const want = Math.atan2(camPos.z - S.feet.z, camPos.x - S.feet.x) + 0.7;
    heliS.angle = turnToward(heliS.angle, want, dt * 0.05);
    if (S.phase === "leaving") tmp.copy(heliS.pos).sub(S.feet).setY(0).normalize().multiplyScalar(3000).add(S.feet).setY(400);
    else tmp.set(S.feet.x + Math.cos(heliS.angle) * 720, 190 + 10 * Math.sin(T * 0.4), S.feet.z + Math.sin(heliS.angle) * 720);
    heliS.pos.lerp(tmp, 1 - Math.exp(-dt * 0.25));
    heli.position.copy(heliS.pos);
    heli.rotation.set(0.1, Math.atan2(chestW.x - heliS.pos.x, chestW.z - heliS.pos.z), 0.03 * Math.sin(T * 0.7));
    rotor.rotation.y += dt * 30;
    const nav = 0.3 + 0.7 * S.night;
    glow.light(L_HELI, heliS.pos.x, heliS.pos.y + 4, heliS.pos.z, 4, 1, 0.15, 0.1, (T % 1) < 0.15 ? nav : 0);
  };

  // ---------- Fires, debris, rings ----------
  const updateFires = (dt, fade) => {
    for (const f of fires) {
      if (!f.on) continue;
      f.str = Math.min(1, f.str + dt) * fade;
      if (f.str <= 0.01 && fade < 1) { f.on = false; continue; }
      f.tF -= dt * f.str;
      f.tS -= dt * f.str;
      f.tG -= dt * f.str;
      if (f.tF <= 0) {
        f.tF = 0.055;
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * f.r;
        smoke.spawn(FIRE, f.x + Math.cos(a) * d, f.y + Math.random() * 12, f.z + Math.sin(a) * d, rnd() * 2, 7 + Math.random() * 9, rnd() * 2, 0.9 + Math.random() * 0.6, 11 + Math.random() * 12, 0, 1, 1, 1);
      }
      if (f.tG <= 0) {
        f.tG = 0.14;
        glow.spawn(GLOW, f.x + rnd() * f.r * 0.6, f.y + 8 + Math.random() * 10, f.z + rnd() * f.r * 0.6, 0, 6, 0, 0.6, 20 + Math.random() * 15, 30, 1, 0.45, 0.12);
      }
      if (f.tS <= 0) {
        // the smoke column: big dark puffs that rise, spread and drift with the wind
        f.tS = 0.26;
        smoke.spawn(SMOKE, f.x + rnd() * f.r * 0.5, f.y + 18, f.z + rnd() * f.r * 0.5, rnd() * 2, 10 + Math.random() * 5, rnd() * 2, 9 + Math.random() * 3, 24, 85 + Math.random() * 30, 0.12, 0.115, 0.11);
      }
    }
  };

  const updateDebris = (dt) => {
    let live = 0;
    for (let i = 0; i < DEBRIS; i++) {
      if (deb.life[i] <= 0) continue;
      deb.life[i] -= dt;
      const j = i * 3;
      if (deb.life[i] <= 0) { debrisMesh.setMatrixAt(i, ZERO_M); continue; }
      live++;
      const g = groundAt(deb.pos[j + 2]) + deb.size[i] * 0.3;
      if (deb.pos[j + 1] > g || deb.vel[j + 1] > 0) {
        deb.vel[j + 1] -= 25 * dt;
        for (let c = 0; c < 3; c++) { deb.pos[j + c] += deb.vel[j + c] * dt; deb.rot[j + c] += deb.spin[j + c] * dt; }
        if (deb.pos[j + 1] < g) {
          // hit the ground: bounce a little, or sink if it is water
          deb.pos[j + 1] = g;
          deb.vel[j] *= 0.3; deb.vel[j + 2] *= 0.3;
          deb.vel[j + 1] = Math.abs(deb.vel[j + 1]) > 8 ? -deb.vel[j + 1] * 0.25 : 0;
          if (g < 1) deb.life[i] = Math.min(deb.life[i], 0.2);
        }
      }
      const s = deb.size[i] * Math.min(1, deb.life[i] * 2);
      _p.set(deb.pos[j], deb.pos[j + 1], deb.pos[j + 2]);
      _mq.setFromEuler(_e.set(deb.rot[j], deb.rot[j + 1], deb.rot[j + 2]));
      _s.set(s, s * 0.6, s * 0.8);
      debrisMesh.setMatrixAt(i, _mm.compose(_p, _mq, _s));
    }
    deb.live = live;
    debrisMesh.instanceMatrix.needsUpdate = true;
  };

  const updateRings = (dt) => {
    for (const r of rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const f = r.t / r.life;
      if (f >= 1) { r.mesh.visible = false; continue; }
      const s = r.r * 2 * (1 - Math.pow(1 - f, 2.2));
      r.mesh.scale.set(s, 1, s);
      r.mat.opacity = r.alpha * (1 - f);
    }
  };

  // ---------- Footsteps ----------
  const footstep = (sole) => {
    tmp.setFromMatrixPosition(sole.matrixWorld);
    const x = tmp.x, z = tmp.z;
    if (z < SHORE_Z && S.feet.z < SHORE_Z + 30) {
      // on land: crush the buildings under the foot, dust and a few chunks fly
      blast(x, z, 25 + Math.random() * 10);
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * 6.28;
        smoke.spawn(DUST, x + Math.cos(a) * 14, LAND_Y + 3, z + Math.sin(a) * 14, Math.cos(a) * 18, 3 + Math.random() * 4, Math.sin(a) * 18, 4 + Math.random() * 2, 14, 45, 0.55, 0.5, 0.44);
      }
      throwDebris(x, LAND_Y, z, 4, 22);
      addRing(x, LAND_Y + 0.6, z, 55, 1.2, "#9c8f7c", false, 0.6);
      kick(0.55, x, LAND_Y, z);
    } else {
      // in the water: a splash around the leg
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * 6.28;
        smoke.spawn(SPRAY, x + Math.cos(a) * 10, 1, z + Math.sin(a) * 10, Math.cos(a) * 10, 14 + Math.random() * 16, Math.sin(a) * 10, 1.8 + Math.random() * 0.8, 6, 18, 0.92, 0.95, 1);
      }
      addRing(x, 0.6, z, 45, 1.6, "#ffffff", false, 0.7);
      kick(0.4, x, 0, z);
    }
  };

  // ---------- update ----------
  const update = (dt, t, camera) => {
    out.blasts = [];
    out.phase = S.phase;
    if (S.phase === "off") { out.shake = 0; return out; }
    dt = Math.min(dt, 0.1);
    S.time += dt;
    S.phaseT += dt;
    glowU.uTime.value = t;
    if (camera) camPos.setFromMatrixPosition(camera.matrixWorld);
    S.shake *= Math.exp(-dt * 5);
    const T = S.time;
    let wantGait = 0;

    if (S.phase === "rising") {
      // Rising: it grows and comes up out of the water
      const k = Math.min(1, S.phaseT / RISE_TIME), e = ease(k);
      S.scale = 0.45 + 0.55 * e;
      S.rootY = -TALL * 0.9 + (TALL * 0.9 + WADE_Y) * e;
      S.aimPitch = THREE.MathUtils.lerp(S.aimPitch, -0.35 * k, 1 - Math.exp(-dt * 2));
      S.jawOpen = k > 0.6 ? Math.min(1, (k - 0.6) * 3) : 0;
      S.shake = Math.max(S.shake, 0.35 * (1 - k) * Math.min(1, 600 / Math.max(1, camPos.distanceTo(S.feet))));
      if (k >= 1) { S.phase = "walking"; S.phaseT = 0; S.roarT = 0; }
    } else if (S.phase === "walking") {
      // Walking the path: turn toward the next point, step forward along the heading
      S.scale = 1;
      wantGait = 1;
      const tx = PATH[S.wp][0], tz = PATH[S.wp][1];
      if (Math.hypot(tx - S.feet.x, tz - S.feet.z) < 30) {
        S.wp++;
        if (S.wp >= PATH.length) { S.phase = "rampage"; S.phaseT = 0; S.rampTurn = S.heading; S.rampTimer = 6; }
      }
      if (S.phase === "walking") {
        // Turns ease in and out (slow for small corrections, up to 0.35 rad/s for big ones)
        const want = Math.atan2(PATH[S.wp][0] - S.feet.x, PATH[S.wp][1] - S.feet.z);
        S.heading = turnToward(S.heading, want, Math.min(0.35, Math.abs(wrapAngle(want - S.heading)) * 0.8) * dt);
        // A gentle surge with each step (it used to lurch, with the speed swinging 0.7x to 1.17x)
        const v = WALK_SPEED * S.gait * (0.88 + 0.2 * Math.abs(Math.sin(S.step)));
        S.feet.x += Math.sin(S.heading) * v * dt;
        S.feet.z += Math.cos(S.heading) * v * dt;
      }
      // Wade deeper in the harbor, stand on the ground once it is ashore
      const shore = THREE.MathUtils.clamp((-1300 - S.feet.z) / 150, 0, 1);
      S.rootY = THREE.MathUtils.lerp(WADE_Y, LAND_Y, shore);
    } else if (S.phase === "rampage") {
      // Rampage: stands at the end, turns now and then (stomping in place) and keeps firing
      S.rampTimer -= dt;
      if (S.rampTimer <= 0) { S.rampTimer = 7 + Math.random() * 4; S.rampTurn = S.heading + rnd() * 1.4; }
      const off = Math.abs(wrapAngle(S.rampTurn - S.heading));
      if (off > 0.08) { wantGait = 0.7; S.heading = turnToward(S.heading, S.rampTurn, Math.min(0.3, off * 0.8) * dt); }
      // It roars now and then, and rears up roaring while it charges the big breath
      S.roarT = (br.state === 0 && (S.phaseT % 12) < 2) || (br.state === 1 && br.mega) ? 1 : 0;
      if (S.roarT) S.jawOpen = Math.max(S.jawOpen, 0.8);
    } else if (S.phase === "leaving") {
      // Leaving: sinks down where it stands, steaming in the water or raising dust on land
      const k = Math.min(1, S.phaseT / LEAVE_TIME);
      S.rootY = S.leaveY - TALL * 1.05 * Math.pow(k, 1.6);
      S.aimPitch = THREE.MathUtils.lerp(S.aimPitch, -0.3, 1 - Math.exp(-dt));
      S.jawOpen = k < 0.4 ? 0.8 : 0.2;
      S.shake = Math.max(S.shake, 0.3 * (1 - k) * Math.min(1, 600 / Math.max(1, camPos.distanceTo(S.feet))));
      const land = S.feet.z < SHORE_Z;
      S.splashT -= dt;
      if (S.splashT <= 0 && k < 0.9) {
        S.splashT = 0.08;
        const a = Math.random() * 6.28, d = 25 + Math.random() * 40;
        const x = S.feet.x + Math.cos(a) * d, z = S.feet.z + Math.sin(a) * d;
        if (land) smoke.spawn(DUST, x, LAND_Y + 4, z, Math.cos(a) * 8, 6 + Math.random() * 6, Math.sin(a) * 8, 6 + Math.random() * 3, 30, 90, 0.5, 0.46, 0.4);
        else smoke.spawn(SPRAY, x, 1, z, Math.cos(a) * 8, 15 + Math.random() * 15, Math.sin(a) * 8, 2.2, 10, 28, 0.92, 0.95, 1);
        smoke.spawn(STEAM, x, (land ? LAND_Y : 0) + 10, z, rnd() * 3, 8 + Math.random() * 6, rnd() * 3, 7 + Math.random() * 3, 30, 100, 0.8, 0.8, 0.8);
        if (land && Math.random() < 0.3) throwDebris(x, LAND_Y, z, 1, 20);
      }
      if (S.phaseT > 0.1 && S.phaseT - dt <= 0.1) addRing(S.feet.x, (land ? LAND_Y : 0) + 0.6, S.feet.z, 200, 4, land ? "#9c8f7c" : "#ffffff", false, 0.7);
      if (k >= 1 && S.phaseT > LEAVE_TIME + 1.5) {
        hideAll();
        group.visible = false;
        S.phase = "off";
        out.phase = "off";
        out.shake = 0;
        return out;
      }
    }

    // Gait: ease in and out of walking, advance the step clock
    S.gait = THREE.MathUtils.lerp(S.gait, wantGait, 1 - Math.exp(-dt * 1.5));
    if (S.gait > 0.02) S.step += dt * (Math.PI / STEP_TIME) * Math.max(0.4, S.gait);
    if (S.phase !== "rising" && S.phase !== "leaving" && br.state === 0) {
      // look ahead when it is not aiming
      S.aimYaw = THREE.MathUtils.lerp(S.aimYaw, 0.15 * Math.sin(T * 0.3), 1 - Math.exp(-dt * 1.5));
      S.aimPitch = THREE.MathUtils.lerp(S.aimPitch, 0.05, 1 - Math.exp(-dt * 1.5));
    }
    if (br.state === 0 || br.state === 3) S.jawOpen = Math.max(S.roarT ? 0.8 : 0, S.jawOpen - dt * 0.8);

    // Place the monster and pose its parts
    root.position.set(S.feet.x, S.rootY, S.feet.z);
    root.rotation.y = S.heading;
    root.scale.setScalar(S.scale);
    pose(dt, T);
    root.updateMatrixWorld(true);
    mouthW.setFromMatrixPosition(mouth.matrixWorld);
    chestW.setFromMatrixPosition(chest.matrixWorld);
    for (let i = 0; i < tailPoints.length; i++) out.tail[i].setFromMatrixPosition(tailPoints[i].matrixWorld);

    // Aim the head and torso at the breath target while charging and firing
    if (br.state === 1 || br.state === 2) {
      const p = br.state === 2 && br.jet < 0 ? br.end : aimPoint(br.from);
      const yaw = THREE.MathUtils.clamp(wrapAngle(Math.atan2(p.x - S.feet.x, p.z - S.feet.z) - S.heading), -1.1, 1.1);
      const pitch = Math.atan2(mouthW.y - p.y, Math.hypot(p.x - mouthW.x, p.z - mouthW.z));
      S.aimYaw = THREE.MathUtils.lerp(S.aimYaw, yaw, 1 - Math.exp(-dt * 5));
      S.aimPitch = THREE.MathUtils.lerp(S.aimPitch, THREE.MathUtils.clamp(pitch, -0.7, 0.9) * 0.85, 1 - Math.exp(-dt * 5));
    }

    // Footsteps: a foot lands when its forward swing ends
    if (S.phase === "walking" || S.phase === "rampage") {
      for (const l of legs) {
        const c = Math.cos(S.step + (l.side > 0 ? Math.PI : 0));
        if (l.lastCos > 0 && c <= 0 && S.gait > 0.5) footstep(l.sole);
        l.lastCos = c;
      }
    }

    // Water around it while it rises or wades: splash ring, spray, water pouring off its body
    const inWater = S.feet.z > SHORE_Z - 20;
    if (S.phase === "rising") {
      if (S.phaseT - dt <= 0) addRing(S.feet.x, 0.6, S.feet.z, 280, 5, "#ffffff", false, 0.9);
      const k = S.phaseT / RISE_TIME;
      const n = k < 0.6 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.28, d = (18 + Math.random() * 35) * S.scale;
        smoke.spawn(SPRAY, S.feet.x + Math.cos(a) * d, 1, S.feet.z + Math.sin(a) * d, Math.cos(a) * 12, 22 + Math.random() * 30, Math.sin(a) * 12, 2.5 + Math.random(), 10, 30, 0.92, 0.95, 1);
      }
    }
    if ((S.phase === "rising" || S.phase === "walking") && inWater && S.time < RISE_TIME + 8) {
      // water streaming off its body
      const p = dripPoints[Math.floor(Math.random() * dripPoints.length)];
      tmp.setFromMatrixPosition(p.matrixWorld);
      if (tmp.y > 2) smoke.spawn(SPRAY, tmp.x + rnd() * 4, tmp.y, tmp.z + rnd() * 4, rnd() * 2, -2, rnd() * 2, 1.6, 5, 9, 0.9, 0.93, 1);
    }
    foam.visible = inWater && S.phase !== "off";
    if (foam.visible) {
      const s = S.phase === "rising" ? 190 : 120;
      foam.position.set(S.feet.x, 0.4, S.feet.z);
      foam.scale.set(s, 1, s);
      foam.rotation.y = T * 0.05;
      foam.material.opacity = S.phase === "leaving" ? 0.9 * (1 - S.phaseT / LEAVE_TIME) : 0.75;
    }

    updateBreath(dt);
    updateJets(dt, T);
    updateHeli(dt, T);
    updateFires(dt, S.phase === "leaving" ? Math.max(0, 1 - S.phaseT / LEAVE_TIME) : 1);
    updateDebris(dt);
    updateRings(dt);
    const shade = 1 - 0.6 * S.night;
    smoke.update(dt, shade);
    glow.update(dt, shade);

    // What world.js gets back
    out.phase = S.phase;
    out.pos.set(S.feet.x, S.feet.z < SHORE_Z ? LAND_Y : 0, S.feet.z);
    out.height = Math.max(0, S.rootY + TALL * S.scale - out.pos.y);
    out.shake = S.shake;
    return out;
  };

  // 0 by day to 1 at night: plates, eyes and breath glow stronger, nav lights show
  const setNight = (n) => {
    S.night = n;
    glowU.uBase.value = 0.45 + 1.4 * n;
    plateMat.emissive.set("#5cc8ff");
  };

  return {
    group, start, stop, update, setNight,
    get active() { return S.phase !== "off"; },
    get pos() { return out.pos; },
  };
}
