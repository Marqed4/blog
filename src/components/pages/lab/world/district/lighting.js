// Lighting and night (Agent 3): streetlamps, the glow of every registered light, and light
// on the pavement.
//
// Draw calls (4 in total):
//   1. streetlamp poles and heads   one InstancedMesh (the lens glows at night)
//   2. glows                        one InstancedMesh of camera facing quads, one per light
//   3. pavement light               one mesh over the roads and sidewalks with a baked light texture
//                                   (lamps, shop windows, the subway globes)
//   4. moving pools                 one InstancedMesh of soft flat discs: headlight beams ahead
//                                   of each car and the signal colors under each signal head
// No three.js lights are added: the "light" on the ground is drawn, not computed.
//
// Everything is scaled by dayNight.value (0 day, 1 night). By day only the signals, walk heads
// and car lights glow, small and dim; the ground layers are hidden.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STREET_Y, SIDEWALK_Y, DISTRICT } from "./shared.js";
import { gridFrame, gridRoads } from "./streets.js";
import { pointInPolygon } from "../geo.js";

// ---- Streetlamps (NYC cobra heads)
const LAMP_COLOR = "#ffb46b"; // about 3000 K
const LAMP_STEP = 30; // meters between lamps on one side
const POLE_H = 8.4; // pole height above the sidewalk
const ARM = 2.5; // how far the head reaches out over the road
const CURB_IN = 0.6; // pole distance behind the curb
const LAMP_RADIUS = 20; // how far a lamp lights the ground
const TEXEL = 0.5; // meters per texel of the pavement light texture

// glow size (meters) and strength by kind
const GLOW = {
  streetlamp: [2.6, 0.9], signal: [1.1, 1.2], walk: [0.8, 0.9], headlight: [1.3, 1.0], taillight: [0.7, 0.9],
  window: [1.5, 0.12], neon: [1.6, 0.55], storefront: [3.2, 0.22], string: [0.55, 0.8],
};
const DAY_KINDS = new Set(["signal", "walk", "headlight", "taillight"]);

// Lamps do not add walkways or barriers
// eslint-disable-next-line no-unused-vars
export function contribute(ctx) {}

// ---- Where the lamps go (plain data, also used by the coverage check)
// Returns [{ x, z, hx, hz, dx, dz }]: base, head and the arm direction (over the road).
export function planLamps(layout) {
  const F = gridFrame(layout);
  const R = gridRoads(layout, F);
  const sidewalks = layout.sidewalks || [];
  // on a sidewalk (inside a curb outline, outside the building line)?
  const onWalk = (x, z) => sidewalks.some((s) => pointInPolygon(x, z, s.polygon) && !(s.inner && pointInPolygon(x, z, s.inner)));
  const lamps = [];
  const put = (road, side, t, gap = 8) => {
    const o = road.at + side * (road.half + CURB_IN);
    const [x, z] = road.ave ? F.toXZ(o, t) : F.toXZ(t, o);
    if (!onWalk(x, z)) return false;
    if (lamps.some((l) => Math.hypot(l.x - x, l.z - z) < gap)) return false;
    const d = road.ave ? F.S : F.A; // across the road
    const dx = -side * d[0], dz = -side * d[1];
    lamps.push({ x, z, hx: x + dx * ARM, hz: z + dz * ARM, dx, dz });
    return true;
  };
  const roads = [...R.aves, ...R.sts];

  // one lamp at each crosswalk end, just outside the zebra, its arm over the crossed road
  for (const cw of layout.crosswalks || []) {
    const road = R.byId[cw.street];
    const it = (layout.intersections || []).find((i) => i.id === cw.intersection);
    if (!road || !it) continue;
    const [iu, iv] = F.toUV([it.x, it.z]);
    for (const end of [cw.a, cw.b]) {
      const [eu, ev] = F.toUV(end);
      const across = road.ave ? eu : ev, along = road.ave ? ev : eu;
      const from = road.ave ? iv : iu;
      const side = Math.sign(across - road.at) || 1;
      // two crosswalks share a corner, so their lamps may stand closer together
      put(road, side, along + Math.sign(along - from) * (cw.width / 2 + 1.2), 4);
    }
  }

  // then every LAMP_STEP meters on both sides, staggered, away from the corners
  for (const road of roads) {
    const crossing = road.ave ? R.sts : R.aves;
    for (const side of [-1, 1]) {
      for (let t = road.lo + 4 + (side > 0 ? LAMP_STEP / 2 : 0); t < road.hi - 4; t += LAMP_STEP) {
        if (crossing.some((c) => Math.abs(t - c.at) < c.half + 9)) continue;
        put(road, side, t);
      }
    }
  }
  return lamps;
}

// Ground light from one source at distance d: a lamp high up (cosine law), or a low soft pool
function pool(kind, d, h, radius) {
  if (kind === "lamp") {
    if (d > LAMP_RADIUS) return 0;
    const fade = 1 - (d / LAMP_RADIUS) ** 2;
    return (h ** 3 / (h * h + d * d) ** 1.5) * fade * fade;
  }
  const r = radius * 1.6;
  if (d > r) return 0;
  const k = 1 - (d / r) ** 2;
  return k * k;
}

// How well each crosswalk's middle is lit by the streetlamps (for the report)
export function crosswalkCoverage(layout, lamps = planLamps(layout)) {
  const h = POLE_H + SIDEWALK_Y - STREET_Y;
  return (layout.crosswalks || []).map((cw) => {
    const mx = (cw.a[0] + cw.b[0]) / 2, mz = (cw.a[1] + cw.b[1]) / 2;
    let lux = 0, near = 0;
    for (const l of lamps) {
      const d = Math.hypot(l.hx - mx, l.hz - mz);
      lux += pool("lamp", d, h, 0);
      if (d < 15) near++;
    }
    return { id: cw.id, lamps: near, light: Math.round(lux * 100) / 100 };
  });
}

// ---- Lamp model: pole, arm and cobra head, the arm along +x
function lampGeometry() {
  const parts = [];
  const add = (geo, color, lens, m) => {
    geo.applyMatrix4(m);
    const n = geo.attributes.position.count;
    const c = new THREE.Color(color);
    geo.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    geo.setAttribute("aLens", new THREE.Float32BufferAttribute(new Array(n).fill(lens), 1));
    parts.push(geo);
  };
  const m = new THREE.Matrix4();
  const POLE = "#59605b", HEAD = "#6c716d";
  add(new THREE.CylinderGeometry(0.26, 0.32, 0.7, 8), POLE, 0, m.makeTranslation(0, 0.35, 0));
  add(new THREE.CylinderGeometry(0.09, 0.15, POLE_H, 8), POLE, 0, m.makeTranslation(0, POLE_H / 2, 0));
  // the arm tilts up a little toward the head
  const arm = new THREE.Matrix4().makeRotationZ(0.12).setPosition(ARM / 2 - 0.1, POLE_H + 0.12, 0);
  add(new THREE.CylinderGeometry(0.06, 0.06, ARM, 6).rotateZ(Math.PI / 2), POLE, 0, arm);
  add(new THREE.BoxGeometry(1.05, 0.26, 0.46), HEAD, 0, m.makeTranslation(ARM, POLE_H + 0.3, 0));
  add(new THREE.BoxGeometry(0.85, 0.05, 0.34), "#fff2dc", 1, m.makeTranslation(ARM + 0.05, POLE_H + 0.15, 0));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

// ---- Colors: parse each "#rrggbb" once
const colorCache = new Map();
function rgb(hex) {
  let c = colorCache.get(hex);
  if (!c) {
    const col = new THREE.Color(hex); // to linear
    c = [col.r, col.g, col.b];
    colorCache.set(hex, c);
  }
  return c;
}

// ---- Glow quads: every light, one draw call
function buildGlows(lights, uniforms) {
  // moving and changing lights first, so a frame only uploads the front of the arrays
  const dyn = lights.filter((l) => DAY_KINDS.has(l.kind));
  const still = lights.filter((l) => !DAY_KINDS.has(l.kind));
  const list = [...dyn, ...still];
  const n = list.length;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  geo.setAttribute("uv", quad.attributes.uv);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), info = new Float32Array(n * 2);
  const aPos = new THREE.InstancedBufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aCol = new THREE.InstancedBufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  const aInfo = new THREE.InstancedBufferAttribute(info, 2); // size, 1 if night only
  geo.setAttribute("iPos", aPos);
  geo.setAttribute("iColor", aCol);
  geo.setAttribute("iInfo", aInfo);
  geo.instanceCount = n;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(DISTRICT.center[0], 20, DISTRICT.center[1]), DISTRICT.radius + 60);

  // big lamps (mine) and small lamps (scaffold lights, subway globes) share the kind
  const sizeOf = (l) => {
    const g = GLOW[l.kind] || [1, 0.5];
    if (l.kind === "streetlamp" && !l.cobra) return [g[0] * 0.45, 1.0];
    return g;
  };
  const write = (l, i) => {
    pos[i * 3] = l.x; pos[i * 3 + 1] = l.y; pos[i * 3 + 2] = l.z;
    const [, k] = sizeOf(l);
    const c = l.on ? rgb(l.color) : rgb("#000000");
    const s = k * (l.intensity ?? 1);
    col[i * 3] = c[0] * s; col[i * 3 + 1] = c[1] * s; col[i * 3 + 2] = c[2] * s;
  };
  list.forEach((l, i) => {
    write(l, i);
    info[i * 2] = l.on || DAY_KINDS.has(l.kind) ? sizeOf(l)[0] : 0;
    info[i * 2 + 1] = l.nightOnly ? 1 : 0;
  });

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 iPos; attribute vec3 iColor; attribute vec2 iInfo;
      uniform float uNight;
      varying vec2 vUv; varying vec3 vColor;
      void main() {
        vUv = uv;
        vec4 mv = viewMatrix * vec4(iPos, 1.0);
        float dist = -mv.z;
        // night only lights fade with the night, the rest stay on by day but dim and small
        float fade = iInfo.y > 0.5 ? uNight : mix(0.4, 1.0, uNight);
        float size = iInfo.x * mix(iInfo.y > 0.5 ? 1.0 : 0.6, 1.0, uNight);
        // far away a glow keeps at least a few pixels, with less light so it does not grow
        float big = max(size, dist * 0.0035);
        fade *= sqrt(size / max(big, 0.001)) * (1.0 - smoothstep(900.0, 1700.0, dist));
        if (fade < 0.002 || size <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        // pull it a little toward the camera so it is not cut by the lamp it sits on
        mv.xyz += normalize(-mv.xyz) * min(big * 0.4, 1.2);
        mv.xy += position.xy * big;
        vColor = iColor * fade;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 vColor;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        if (d > 1.0) discard;
        // a bright core and a soft halo
        float g = exp(-d * d * 14.0) * 1.6 + exp(-d * d * 4.0) * 0.45;
        g *= 1.0 - d * d;
        gl_FragColor = vec4(vColor * g, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "district-glows";
  mesh.renderOrder = 3;

  // per frame: only the moving and changing lights
  const update = () => {
    for (let i = 0; i < dyn.length; i++) write(dyn[i], i);
    if (!dyn.length) return;
    aPos.clearUpdateRanges(); aPos.addUpdateRange(0, dyn.length * 3); aPos.needsUpdate = true;
    aCol.clearUpdateRanges(); aCol.addUpdateRange(0, dyn.length * 3); aCol.needsUpdate = true;
  };
  return { mesh, update, count: n };
}

// ---- Pavement light: a light texture over the district's roads and sidewalks
function buildPavement(layout, lights, lamps, uniforms, holes = []) {
  const F = gridFrame(layout);
  const R = gridRoads(layout, F);
  // texture covers the district's bounds in grid (u, v) terms
  const uv = (layout.bounds || []).map(F.toUV);
  const u0 = Math.min(...uv.map((p) => p[0])) - 10, u1 = Math.max(...uv.map((p) => p[0])) + 10;
  const v0 = Math.min(...uv.map((p) => p[1])) - 10, v1 = Math.max(...uv.map((p) => p[1])) + 10;
  const W = Math.ceil((u1 - u0) / TEXEL), H = Math.ceil((v1 - v0) / TEXEL);
  const acc = new Float32Array(W * H * 3);
  const splat = (x, z, c, gain, reach, fn) => {
    const [cu, cv] = F.toUV([x, z]);
    const ix = Math.round((cu - u0) / TEXEL), iy = Math.round((cv - v0) / TEXEL), rt = Math.ceil(reach / TEXEL);
    for (let y = Math.max(0, iy - rt); y <= Math.min(H - 1, iy + rt); y++) {
      for (let xx = Math.max(0, ix - rt); xx <= Math.min(W - 1, ix + rt); xx++) {
        const d = Math.hypot((xx - ix) * TEXEL, (y - iy) * TEXEL);
        const e = fn(d) * gain;
        if (e <= 0) continue;
        const k = (y * W + xx) * 3;
        acc[k] += c[0] * e; acc[k + 1] += c[1] * e; acc[k + 2] += c[2] * e;
      }
    }
  };
  const lampC = rgb(LAMP_COLOR), lampH = POLE_H + SIDEWALK_Y - STREET_Y;
  for (const l of lamps) splat(l.hx, l.hz, lampC, 0.55, LAMP_RADIUS, (d) => pool("lamp", d, lampH, 0));
  // shop windows, signs and the small lamps throw a short warm pool
  for (const l of lights) {
    if (l.cobra || !(l.radius > 0) || !l.nightOnly || l.kind === "string" || l.y > SIDEWALK_Y + 8) continue;
    // neon and the small colored lamps (the subway's green globes) only tint the ground a little
    const g = (l.kind === "neon" || l.kind === "streetlamp" ? 0.2 : 0.45) * (l.intensity ?? 1);
    splat(l.x, l.z, rgb(l.color), g, l.radius * 1.6, (d) => pool("soft", d, 0, l.radius));
  }
  // No light over the holes in the sidewalk (the subway stairs, the open cellar door): this layer
  // floats above the sidewalk, so it would cover them like a lid. Black adds nothing.
  for (const hole of holes) {
    const us = hole.map((p) => p[0]), vs = hole.map((p) => p[1]);
    for (let y = Math.max(0, Math.floor((Math.min(...vs) - v0) / TEXEL)); y <= Math.min(H - 1, Math.ceil((Math.max(...vs) - v0) / TEXEL)); y++) {
      for (let xx = Math.max(0, Math.floor((Math.min(...us) - u0) / TEXEL)); xx <= Math.min(W - 1, Math.ceil((Math.max(...us) - u0) / TEXEL)); xx++) {
        if (!pointInPolygon(u0 + xx * TEXEL, v0 + y * TEXEL, hole)) continue;
        const k = (y * W + xx) * 3;
        acc[k] = acc[k + 1] = acc[k + 2] = 0;
      }
    }
  }
  // soft clamp, stored as a square root so the dark end keeps its steps
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(Math.sqrt(1 - Math.exp(-acc[i * 3 + c] * 1.4)) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  // surfaces: avenues whole, cross streets between the avenues, then the sidewalk rings
  const verts = [], uvs = [];
  const rect = (a0, a1, b0, b1, y) => {
    const pts = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(([u, v]) => {
      const [x, z] = F.toXZ(u, v);
      return { p: [x, y, z], t: [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)] };
    });
    for (const i of [0, 2, 1, 0, 3, 2]) { verts.push(...pts[i].p); uvs.push(...pts[i].t); }
  };
  const ROAD_Y = STREET_Y + 0.04, WALK_Y = SIDEWALK_Y + 0.04;
  for (const a of R.aves) rect(a.at - a.half, a.at + a.half, a.lo, a.hi, ROAD_Y);
  for (const s of R.sts) {
    let at = s.lo;
    for (const a of R.aves) {
      if (a.at - a.half > at) rect(at, a.at - a.half, s.at - s.half, s.at + s.half, ROAD_Y);
      at = Math.max(at, a.at + a.half);
    }
    if (s.hi > at) rect(at, s.hi, s.at - s.half, s.at + s.half, ROAD_Y);
  }
  for (const sw of layout.sidewalks || []) {
    const box = (poly) => {
      const p = poly.map(F.toUV);
      return { a0: Math.min(...p.map((q) => q[0])), a1: Math.max(...p.map((q) => q[0])), b0: Math.min(...p.map((q) => q[1])), b1: Math.max(...p.map((q) => q[1])) };
    };
    const c = box(sw.polygon), b = sw.inner ? box(sw.inner) : c;
    if (b.b0 > c.b0) rect(c.a0, c.a1, c.b0, b.b0, WALK_Y);
    if (c.b1 > b.b1) rect(c.a0, c.a1, b.b1, c.b1, WALK_Y);
    if (b.a0 > c.a0) rect(c.a0, b.a0, b.b0, b.b1, WALK_Y);
    if (c.a1 > b.a1) rect(b.a1, c.a1, b.b0, b.b1, WALK_Y);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, map: { value: tex } },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D map; uniform float uNight;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(map, vUv).rgb;
        gl_FragColor = vec4(c * c * uNight * 0.55, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "district-pavement-light";
  mesh.renderOrder = 2;
  return { mesh, sample: (x, z) => {
    // the light at a spot (0 to 1), for the coverage report
    const [cu, cv] = F.toUV([x, z]);
    const i = Math.round((cv - v0) / TEXEL) * W + Math.round((cu - u0) / TEXEL);
    const t = data[i * 4] / 255;
    return t * t;
  } };
}

// ---- Moving pools: headlight beams and signal colors on the road
function buildPools(lights, uniforms) {
  // cars register 1 or 2 headlights, then the same number of taillights
  const cars = [];
  for (let i = 0; i < lights.length; i++) {
    if (lights[i].kind !== "headlight") continue;
    let n = 0;
    while (lights[i + n] && lights[i + n].kind === "headlight") n++;
    const heads = lights.slice(i, i + n), tails = lights.slice(i + n, i + 2 * n);
    if (tails.length === n && tails.every((l) => l.kind === "taillight")) cars.push({ heads, tails });
    i += n - 1;
  }
  const signals = lights.filter((l) => l.kind === "signal");
  const n = cars.length + signals.length;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  const pos = new Float32Array(n * 4), col = new Float32Array(n * 3), size = new Float32Array(n * 2);
  const aPos = new THREE.InstancedBufferAttribute(pos, 4).setUsage(THREE.DynamicDrawUsage); // x, z, axis x, axis z
  const aCol = new THREE.InstancedBufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  const aSize = new THREE.InstancedBufferAttribute(size, 2).setUsage(THREE.DynamicDrawUsage); // half length, half width
  geo.setAttribute("iPos", aPos);
  geo.setAttribute("iColor", aCol);
  geo.setAttribute("iSize", aSize);
  geo.instanceCount = n;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(DISTRICT.center[0], STREET_Y, DISTRICT.center[1]), DISTRICT.radius + 60);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uY: { value: STREET_Y + 0.06 } },
    vertexShader: `
      attribute vec4 iPos; attribute vec3 iColor; attribute vec2 iSize;
      uniform float uY;
      varying vec2 vQ; varying vec3 vColor;
      void main() {
        vQ = position.xy;
        vColor = iColor;
        vec2 ax = iPos.zw, side = vec2(-ax.y, ax.x);
        vec2 p = iPos.xy + ax * position.x * iSize.x + side * position.y * iSize.y;
        gl_Position = iSize.x > 0.0 ? projectionMatrix * viewMatrix * vec4(p.x, uY, p.y, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
      }`,
    fragmentShader: `
      uniform float uNight;
      varying vec2 vQ; varying vec3 vColor;
      void main() {
        float d = dot(vQ, vQ);
        if (d > 1.0) discard;
        float k = (1.0 - d) * (1.0 - d);
        gl_FragColor = vec4(vColor * k * uNight, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "district-light-pools";
  mesh.renderOrder = 2;

  const update = () => {
    let i = 0;
    for (const { heads, tails } of cars) {
      const on = heads[0].on;
      let hx = 0, hz = 0, tx = 0, tz = 0;
      for (const l of heads) { hx += l.x / heads.length; hz += l.z / heads.length; }
      for (const l of tails) { tx += l.x / tails.length; tz += l.z / tails.length; }
      const len = Math.hypot(hx - tx, hz - tz) || 1;
      const ax = (hx - tx) / len, az = (hz - tz) / len;
      const bike = heads.length < 2;
      const reach = bike ? 3 : 7; // a beam this long (half) starting just ahead of the car
      pos[i * 4] = hx + ax * (reach + 0.5); pos[i * 4 + 1] = hz + az * (reach + 0.5);
      pos[i * 4 + 2] = ax; pos[i * 4 + 3] = az;
      size[i * 2] = on ? reach : 0; size[i * 2 + 1] = bike ? 1.2 : 2.6;
      const c = rgb(heads[0].color), g = 0.22 * (heads[0].intensity ?? 1);
      col[i * 3] = c[0] * g; col[i * 3 + 1] = c[1] * g; col[i * 3 + 2] = c[2] * g;
      i++;
    }
    for (const l of signals) {
      // a faint tint of the lit lamp's color under the head
      pos[i * 4] = l.x; pos[i * 4 + 1] = l.z; pos[i * 4 + 2] = 1; pos[i * 4 + 3] = 0;
      size[i * 2] = l.on ? 3.6 : 0; size[i * 2 + 1] = 3.6;
      const c = rgb(l.on ? l.color : "#000000");
      col[i * 3] = c[0] * 0.12; col[i * 3 + 1] = c[1] * 0.12; col[i * 3 + 2] = c[2] * 0.12;
      i++;
    }
    aPos.needsUpdate = true; aCol.needsUpdate = true; aSize.needsUpdate = true;
  };
  return { mesh, update, cars: cars.length, signals: signals.length };
}

// ---- Makes this file's meshes
export function build(ctx) {
  const group = new THREE.Group();
  group.name = "district-lighting";
  if (!ctx.layout) return { group, update() {} };
  const night = ctx.dayNight;
  const uniforms = { uNight: { value: night.value } };

  // 1. streetlamps
  const lamps = planLamps(ctx.layout);
  const lampY = SIDEWALK_Y + POLE_H + 0.12;
  for (const l of lamps) {
    l.light = ctx.lights.add({ kind: "streetlamp", x: l.hx, y: lampY, z: l.hz, color: LAMP_COLOR, intensity: 1, radius: LAMP_RADIUS, nightOnly: true });
    l.light.cobra = true; // one of these big lamps (the registry also holds small ones)
  }
  const lampMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  lampMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aLens;\nvarying float vLens;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLens = aLens;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uNight;\nvarying float vLens;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vLens * uNight * vec3(2.4, 1.5, 0.75);");
  };
  const lampMesh = new THREE.InstancedMesh(lampGeometry(), lampMat, lamps.length);
  lampMesh.name = "district-streetlamps";
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  lamps.forEach((l, i) => {
    q.setFromAxisAngle(up, Math.atan2(-l.dz, l.dx)); // local +x toward the road
    lampMesh.setMatrixAt(i, m.compose(p.set(l.x, SIDEWALK_Y, l.z), q, one));
  });
  lampMesh.computeBoundingSphere();
  group.add(lampMesh);

  // 2 to 4. glows, pavement light, moving pools (lights are all registered by now)
  const all = ctx.lights.lights;
  const glows = buildGlows(all, uniforms);
  // the sidewalk holes from access.js, in grid (u, v), grown 0.3 m so no light rim shows at the edge
  const holes = [];
  const A = ctx.access;
  const hole = (side, h) => [[h.s0 - 0.3, h.o0 - 0.3], [h.s1 + 0.3, h.o0 - 0.3], [h.s1 + 0.3, h.o1 + 0.3], [h.s0 - 0.3, h.o1 + 0.3]].map(([s, o]) => side.uv(s, o));
  if (A && A.subway) holes.push(hole(A.subway.side, A.subway));
  if (A && A.closed && A.closed.hole) holes.push(hole(A.closed.side, A.closed.hole));
  const pave = buildPavement(ctx.layout, all, lamps, uniforms, holes);
  const pools = buildPools(all, uniforms);
  group.add(glows.mesh, pave.mesh, pools.mesh);

  // coverage of each crosswalk's middle at night (lamps within 15 m, and the baked light there)
  const coverage = crosswalkCoverage(ctx.layout, lamps).map((c) => {
    const cw = ctx.layout.crosswalks.find((w) => w.id === c.id);
    return { ...c, baked: Math.round(pave.sample((cw.a[0] + cw.b[0]) / 2, (cw.a[1] + cw.b[1]) / 2) * 100) / 100 };
  });
  const kinds = {};
  for (const l of all) kinds[l.kind] = (kinds[l.kind] || 0) + 1;
  const stats = { lamps: lamps.length, lights: all.length, kinds, glows: glows.count, cars: pools.cars, coverage };

  // Lamps switch on around sunset, before the sky is fully dark: the light ramps up over the
  // first third of the night amount (world.js gives about 0.3 at dusk)
  let shown = -1, raw = -1;
  const setNight = (n) => {
    raw = n;
    const k = Math.min(1, Math.max(0, n) / 0.3);
    uniforms.uNight.value = 1 - (1 - k) * (1 - k);
    const on = n > 0.002;
    if (on === shown) return;
    shown = on;
    // by day the ground layers have nothing to draw
    pave.mesh.visible = on;
    pools.mesh.visible = on;
  };
  setNight(night.value);

  return {
    group,
    stats,
    update() {
      if (raw !== night.value) setNight(night.value);
      glows.update();
      if (pools.mesh.visible) pools.update();
    },
    setNight,
  };
}
