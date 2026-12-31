// Safety and accessibility (Agent 2): curb ramps with tactile paving, a subway entrance (stairs with
// railings and a street elevator), bollards, guardrails, venue ramps and a closed sidewalk.
//
// contribute(ctx) adds the nav edges and barriers (plain data). The plan of where things go is
// made there and kept on ctx.access, so build(ctx) and debug.js draw the same things.
//
// Draw calls (5):
//   1 sunken parts: curb ramps (with the yellow tactile strip), the stair well, the cellar hole
//   2 a "hole punch": invisible quads that write depth over the sunken parts, so the flat sidewalk
//     and curb from streets.js do not cover them (drawn right after the sunken parts)
//   3 everything above the sidewalk: railings, guardrails, bollards, kiosk, venue ramps, barricades
//   4 the green globe lamps (brighter at night)
//   5 signs (one canvas texture)
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STREET_Y, SIDEWALK_Y } from "./shared.js";
import { gridFrame } from "./streets.js";

// ---- Sizes (meters)
const RAMP_W = 1.5; // curb ramp width
const RAMP_L = 1.8; // 0.15 m curb over 1.8 m is a 1:12 slope
const TACTILE = 0.6; // yellow warning strip at the bottom of each ramp
const RAIL_H = 1.05; // railing and guardrail height
const BOLLARD_STEP = 1.8; // center to center, leaves a 1.54 m gap between 0.26 m bollards
const PLATFORM_DEPTH = 7.5; // subway platform below the sidewalk

// ---- Where things go (block sidewalk id, which face, a target spot along it)
export const SUBWAY = { sw: "sw-1-4", face: "n", stairsAt: 200, kioskAt: 165, name: "23 St" }; // W 23rd St near 8th Ave
const VENUES = [
  { sw: "sw-1-2", face: "w", at: -240, h: 0.4, name: "Hall on Ninth" },
  { sw: "sw-1-3", face: "e", at: -165, h: 0.35, name: "Eighth Ave Playhouse" },
  { sw: "sw-0-3", face: "e", at: -170, h: 0.45, name: "Chelsea Arts Club", bollards: true },
];
const CORNER_BOLLARDS = [
  { sw: "sw-1-4", face: "e", from: -61.4, dir: -1, n: 4 }, // 8th Ave, south of W 23rd, west side
  { sw: "sw-2-4", face: "w", from: -61.4, dir: -1, n: 4 }, // same corner, east side
];
const CLOSED = { sw: "sw-1-2", face: "n", at: 140 }; // W 21st St, mid block: open cellar door

// ---- Grid helpers
function sideBoxes(layout, F) {
  const out = new Map();
  const box = (poly) => {
    const uv = poly.map(F.toUV);
    const us = uv.map((p) => p[0]), vs = uv.map((p) => p[1]);
    return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
  };
  for (const sw of layout.sidewalks || []) out.set(sw.id, { c: box(sw.polygon), b: box(sw.inner) });
  return out;
}

// One sidewalk side as a little frame: s runs along the curb, o goes out from the building line
// toward the curb. uv(s, o) gives grid u, v; width is building line to curb.
function sideFrame(boxes, id, face) {
  const bx = boxes.get(id);
  if (!bx) return null;
  const { c, b } = bx;
  const along = face === "n" || face === "s" ? "u" : "v";
  const bldg = { n: b.v1, s: b.v0, e: b.u1, w: b.u0 }[face];
  const curb = { n: c.v1, s: c.v0, e: c.u1, w: c.u0 }[face];
  const out = Math.sign(curb - bldg);
  const width = Math.abs(curb - bldg);
  const uv = (s, o) => (along === "u" ? [s, bldg + out * o] : [bldg + out * o, s]);
  return { along, bldg, curb, out, width, uv, lo: along === "u" ? c.u0 : c.v0, hi: along === "u" ? c.u1 : c.v1 };
}

// The plan: plain data shared by contribute, build and debug.js
function makePlan(ctx) {
  const { layout, nav } = ctx;
  const F = gridFrame(layout);
  const boxes = sideBoxes(layout, F);
  const xz = (uv) => F.toXZ(uv[0], uv[1]);
  // the sidewalk nodes on a side's middle line, sorted along it
  const lineNodes = (side) => {
    const mid = side.width / 2;
    const list = [];
    for (const n of nav.nodes) {
      if (n.level !== 0 || (n.kind !== "sidewalk" && n.kind !== "corner")) continue;
      const [u, v] = F.toUV([n.x, n.z]);
      const s = side.along === "u" ? u : v, o = ((side.along === "u" ? v : u) - side.bldg) * side.out;
      if (Math.abs(o - mid) < 0.3 && s > side.lo - 1 && s < side.hi + 1) list.push({ id: n.id, s });
    }
    return list.sort((p, q) => p.s - q.s);
  };
  const nearestOn = (list, s) => list.reduce((best, n) => (Math.abs(n.s - s) < Math.abs(best.s - s) ? n : best), list[0]);
  return { F, boxes, xz, lineNodes, nearestOn, ramps: [], subway: null, venues: [], bollards: [], closed: null };
}

// ---- contribute: nav edges, barriers, lights
export function contribute(ctx) {
  if (!ctx.layout) return;
  const { nav, barriers } = ctx;
  const plan = makePlan(ctx);
  ctx.access = plan;
  const { F, boxes, xz, lineNodes, nearestOn } = plan;
  const bar = (side, s0, o0, s1, o1, kind, height = RAIL_H) => barriers.add({ a: xz(side.uv(s0, o0)), b: xz(side.uv(s1, o1)), level: 0, kind, height });
  const node = (side, s, o, opts) => { const [x, z] = xz(side.uv(s, o)); return nav.addNode({ x, z, y: SIDEWALK_Y, level: 0, ...opts }); };

  // ---- 1. Curb ramps: a ramp edge next to every curb step
  const cwById = new Map((ctx.layout.crosswalks || []).map((c) => [c.id, c]));
  for (const e of nav.edges.slice()) {
    if (e.kind !== "curb") continue;
    const [corner, road] = nav.nodes[e.a].kind === "crosswalk" ? [e.b, e.a] : [e.a, e.b];
    nav.addEdge(corner, road, { kind: "ramp", accessible: true });
    // where to draw it: from the road node at the curb, straight in, in line with the crosswalk
    const r = nav.nodes[road];
    const m = /^cw:(.+):([ab])$/.exec(r.tag || "");
    const cw = m && cwById.get(m[1]);
    if (!cw) continue;
    const here = F.toUV([r.x, r.z]), other = F.toUV(m[2] === "a" ? cw.b : cw.a);
    const du = here[0] - other[0], dv = here[1] - other[1];
    const d = Math.abs(du) > Math.abs(dv) ? [Math.sign(du), 0] : [0, Math.sign(dv)];
    plan.ramps.push({ uv: here, d, corner, road });
  }

  // ---- 2. Subway entrance: stairs with railings on three sides, and an elevator kiosk
  const sub = sideFrame(boxes, SUBWAY.sw, SUBWAY.face);
  const subLine = sub ? lineNodes(sub) : [];
  if (sub && subLine.length) {
    const S = nearestOn(subLine, SUBWAY.stairsAt);
    // the stair opening: its open end 1.2 m short of a sidewalk node, so the walk in stays clear
    const s1 = S.s - 1.2, s0 = s1 - 5, o0 = 0.25, o1 = 1.95;
    bar(sub, s0, o0, s1, o0, "railing");
    bar(sub, s0, o1, s1, o1, "railing");
    bar(sub, s0, o0, s0, o1, "railing");
    const top = node(sub, S.s - 0.6, (o0 + o1) / 2, { kind: "stairs", tag: "subway-stairs" });
    nav.addEdge(S.id, top, { kind: "walk" });
    // the platform, under the street
    const [px, pz] = xz(sub.uv(s0 + 1.5, sub.width + 6));
    const platform = nav.addNode({ x: px, y: SIDEWALK_Y - PLATFORM_DEPTH, z: pz, kind: "subway", level: -1, tag: `subway:${SUBWAY.name}` });
    nav.addEdge(top, platform, { kind: "stairs", accessible: false, length: 14 });
    // the kiosk: walls on three sides (barriers), the door faces the walkway
    const K = nearestOn(subLine, SUBWAY.kioskAt);
    const kw = 0.9, ko0 = 0.35, ko1 = 1.95;
    bar(sub, K.s - kw, ko0, K.s + kw, ko0, "wall", 2.6);
    bar(sub, K.s - kw, ko0, K.s - kw, ko1, "wall", 2.6);
    bar(sub, K.s + kw, ko0, K.s + kw, ko1, "wall", 2.6);
    const kiosk = node(sub, K.s, (ko0 + ko1) / 2, { kind: "elevator", tag: "subway-elevator" });
    nav.addEdge(K.id, kiosk, { kind: "walk" });
    nav.addEdge(kiosk, platform, { kind: "elevator", accessible: true, length: PLATFORM_DEPTH + 2 });
    plan.subway = { side: sub, s0, s1, o0, o1, kiosk: { s: K.s, w: kw, o0: ko0, o1: ko1 }, top, platform, kioskNode: kiosk };
    // green globe lamps on the two posts at the open end
    plan.subway.globes = [o0, o1].map((o) => {
      const [x, z] = xz(sub.uv(s1, o));
      ctx.lights.add({ kind: "streetlamp", x, y: SIDEWALK_Y + 2.55, z, color: "#46ff6e", intensity: 0.8, radius: 2.5, nightOnly: true });
      return [x, z];
    });
  }

  // ---- 3. Venues a step up: a landing, two steps out front, a 1:12 ramp along the wall
  for (const v of VENUES) {
    const side = sideFrame(boxes, v.sw, v.face);
    const line = side ? lineNodes(side) : [];
    if (!side || line.length < 2) continue;
    const L = v.h * 12;
    // the ramp foot lands 0.5 m before a sidewalk node, so its walk edge passes the handrail's end
    const N = nearestOn(line, v.at + L + 1.9);
    const d = N.s - (L + 1.9); // the door, along the side
    const lw = 0.9, ld = 1.3, steps = 2, tread = 0.28;
    const venue = node(side, d, ld / 2, { kind: "venue", tag: `venue:${v.name}` });
    nav.nodes[venue].y = SIDEWALK_Y + v.h;
    // stairs straight out from the door
    const M = nearestOn(line, d);
    const foot = node(side, d, ld + steps * tread + 0.25, { kind: "sidewalk" });
    nav.addEdge(M.id, foot, { kind: "walk" });
    nav.addEdge(foot, venue, { kind: "stairs", accessible: false });
    // the ramp along the wall
    const rampFoot = node(side, N.s - 0.5, ld / 2, { kind: "ramp" });
    nav.addEdge(N.id, rampFoot, { kind: "walk" });
    nav.addEdge(rampFoot, venue, { kind: "ramp", accessible: true });
    // handrail on the ramp's open side, a guardrail at the landing's drop, stair handrails
    bar(side, d + lw, ld + 0.05, d + lw + L, ld + 0.05, "railing", 0.9);
    bar(side, d - lw - 0.05, 0.05, d - lw - 0.05, ld, "guardrail");
    bar(side, d - lw, ld, d - lw, ld + steps * tread, "railing", 0.9);
    bar(side, d + lw, ld + 0.1, d + lw, ld + steps * tread, "railing", 0.9);
    plan.venues.push({ side, d, h: v.h, L, lw, ld, steps, tread, name: v.name, node: venue, foot, rampFoot });
    if (v.bollards) plan.bollards.push({ side, s: [-2, -1, 0, 1, 2].map((k) => d + k * BOLLARD_STEP) });
  }

  // ---- 4. Bollards at two corners (tiny barriers: they stop a car, people walk between)
  for (const c of CORNER_BOLLARDS) {
    const side = sideFrame(boxes, c.sw, c.face);
    if (side) plan.bollards.push({ side, s: Array.from({ length: c.n }, (_, k) => c.from + c.dir * k * BOLLARD_STEP) });
  }
  for (const row of plan.bollards) {
    const o = row.side.width - 0.45;
    for (const s of row.s) bar(row.side, s - 0.13, o, s + 0.13, o, "bollard", 0.9);
  }

  // ---- 5. Closed sidewalk: barricades around an open cellar door, cutting the sidewalk
  const cl = sideFrame(boxes, CLOSED.sw, CLOSED.face);
  const clLine = cl ? lineNodes(cl) : [];
  if (cl && clLine.length > 2) {
    const N = nearestOn(clLine, CLOSED.at);
    const a = N.s - 4, b = N.s + 4, w = cl.width;
    bar(cl, a, -0.1, a, w + 0.1, "fence", 1.0);
    bar(cl, b, -0.1, b, w + 0.1, "fence", 1.0);
    bar(cl, a, w - 0.3, b, w - 0.3, "fence", 1.0);
    // a low guardrail around the hole's open sides (the building wall is the fourth)
    const hole = { s0: N.s - 0.9, s1: N.s + 0.9, o0: 0.2, o1: 1.1 };
    bar(cl, hole.s0 - 0.1, hole.o1 + 0.1, hole.s1 + 0.1, hole.o1 + 0.1, "guardrail");
    bar(cl, hole.s0 - 0.1, 0, hole.s0 - 0.1, hole.o1 + 0.1, "guardrail");
    bar(cl, hole.s1 + 0.1, 0, hole.s1 + 0.1, hole.o1 + 0.1, "guardrail");
    plan.closed = { side: cl, a, b, s: N.s, node: N.id, hole };
  }
}

// ---- Geometry helpers: grid-aligned boxes, cylinders, balls and quads with vertex colors
const _m = new THREE.Matrix4();
function colored(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return geo;
}

class Parts {
  constructor(F) {
    this.F = F;
    this.list = [];
    // local x along the cross streets (u), local z along -v (keeps the basis right handed)
    const S = F.S, A = F.A;
    this.basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(S[0], 0, S[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-A[0], 0, -A[1]));
  }

  P(u, v, y) { const [x, z] = this.F.toXZ(u, v); return [x, y, z]; }

  place(geo, u, v, y, hex) {
    const [x, , z] = this.P(u, v, 0);
    _m.copy(this.basis).setPosition(x, y, z);
    geo.applyMatrix4(_m);
    this.list.push(colored(geo, hex));
  }

  // box centered at (u, v), from y0 to y1
  box(u, v, y0, y1, su, sv, hex) { this.place(new THREE.BoxGeometry(su, y1 - y0, sv), u, v, (y0 + y1) / 2, hex); }
  cyl(u, v, y0, y1, r, hex, seg = 8) { this.place(new THREE.CylinderGeometry(r, r, y1 - y0, seg), u, v, (y0 + y1) / 2, hex); }
  ball(u, v, y, r, hex) { this.place(new THREE.SphereGeometry(r, 12, 8), u, v, y, hex); }

  // a quad from four [u, v, y] corners, wound to face the side the normal hint points to
  quad(pts, hint, hex, uvs = null) {
    const w = pts.map(([u, v, y]) => this.P(u, v, y));
    const e1 = new THREE.Vector3().fromArray(w[1]).sub(new THREE.Vector3().fromArray(w[0]));
    const e2 = new THREE.Vector3().fromArray(w[2]).sub(new THREE.Vector3().fromArray(w[0]));
    const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
    const flip = n.dot(new THREE.Vector3(...hint)) < 0;
    if (flip) n.negate();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(w.flat(), 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z], 3));
    // plain parts sample one flat texel of the tactile texture (constant uv, so no blur)
    g.setAttribute("uv", new THREE.Float32BufferAttribute((uvs || [[0.005, 0.005], [0.005, 0.005], [0.005, 0.005], [0.005, 0.005]]).flat(), 2));
    g.setIndex(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    this.list.push(colored(g, hex));
  }

  // a world direction for a grid direction (du, dv), for quad normal hints
  dir(du, dv, dy = 0) { const S = this.F.S, A = this.F.A; return [du * S[0] + dv * A[0], dy, du * S[1] + dv * A[1]]; }

  mesh(mat) {
    if (!this.list.length) return null;
    const m = new THREE.Mesh(mergeGeometries(this.list), mat);
    m.geometry.computeBoundingSphere();
    return m;
  }
}

// Truncated domes for the tactile strip: white base (the vertex color makes it yellow),
// a 10 x 10 grid of domes per 0.6 m tile, shaded as if lit from above
function tactileTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 256, 256);
  const step = 25.6;
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j < 10; j++) {
      const x = (i + 0.5) * step, y = (j + 0.5) * step;
      g.fillStyle = "rgba(0,0,0,0.35)"; // shadow side
      g.beginPath(); g.arc(x + 1.5, y + 1.5, 8.5, 0, Math.PI * 2); g.fill();
      const r = g.createRadialGradient(x - 2, y - 2, 1, x, y, 8.5);
      r.addColorStop(0, "#ffffff"); r.addColorStop(0.6, "#f0f0f0"); r.addColorStop(1, "#b8b8b8");
      g.fillStyle = r;
      g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Sign atlas, 3 rows: subway sign, sidewalk closed, elevator
function signTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 384;
  const g = c.getContext("2d");
  g.textAlign = "center"; g.textBaseline = "middle";
  // subway: white letters on a black band
  g.fillStyle = "#111"; g.fillRect(0, 0, 512, 128);
  g.fillStyle = "#fff"; g.fillRect(0, 14, 512, 4);
  g.font = "bold 64px Arial, sans-serif"; g.fillText(SUBWAY.name, 150, 72);
  g.font = "bold 40px Arial, sans-serif"; g.fillText("SUBWAY", 380, 72);
  // sidewalk closed: black on orange
  g.fillStyle = "#ff8a1c"; g.fillRect(0, 128, 512, 128);
  g.fillStyle = "#111"; g.font = "bold 48px Arial, sans-serif"; g.fillText("SIDEWALK CLOSED", 256, 170);
  g.font = "bold 34px Arial, sans-serif"; g.fillText("USE OTHER SIDE", 256, 222);
  // elevator: white on blue, a wheelchair figure
  g.fillStyle = "#1f4f9a"; g.fillRect(0, 256, 512, 128);
  g.fillStyle = "#fff"; g.font = "bold 54px Arial, sans-serif"; g.fillText("ELEVATOR", 300, 322);
  g.strokeStyle = "#fff"; g.lineWidth = 8;
  g.beginPath(); g.arc(80, 338, 26, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(84, 278, 9, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(82, 292); g.lineTo(80, 330); g.lineTo(112, 330); g.lineTo(122, 360); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---- Colors
const CONCRETE = "#bcb9b2", YELLOW = "#e6b400", TILE = "#d9d6cc", STEP = "#8e8b85", DARK = "#141414";
const SUBWAY_GREEN = "#1f4a32", STEEL = "#8c9196", IRON = "#2a2c2e", GLASS = "#6f8a99";
const ORANGE = "#ff7a12", WHITE = "#f4f4f0", WOOD = "#8a6a4a";

// ---- build: the meshes
export function build(ctx) {
  const group = new THREE.Group();
  group.name = "district-access";
  const plan = ctx.access;
  if (!plan || typeof document === "undefined") return { group, update() {} };
  const F = plan.F;
  const sunk = new Parts(F), punch = new Parts(F), above = new Parts(F), globes = new Parts(F);
  const signs = [];
  const UP = [0, 1, 0];
  const Y0 = SIDEWALK_Y;

  // side frame helpers: (s, o) on a sidewalk side to grid u, v, with box sizes swapped to match
  const at = (side, s, o) => side.uv(s, o);
  const sbox = (parts, side, s, o, y0, y1, ss, so, hex) => {
    const [u, v] = at(side, s, o);
    if (side.along === "u") parts.box(u, v, y0, y1, ss, so, hex);
    else parts.box(u, v, y0, y1, so, ss, hex);
  };
  const sdir = (side, ds, dO) => (side.along === "u" ? [ds, dO * side.out] : [dO * side.out, ds]);
  const squad = (parts, side, pts, hint, hex, uvs) => parts.quad(pts.map(([s, o, y]) => [...at(side, s, o), y]), hint, hex, uvs);
  // a railing from (s0, o0) to (s1, o1): top rail, low rail, posts every `step` meters
  const railing = (side, s0, o0, s1, o1, hex, { h = RAIL_H, step = 0.2, y = Y0 } = {}) => {
    const len = Math.hypot(s1 - s0, o1 - o0);
    const sm = (s0 + s1) / 2, om = (o0 + o1) / 2;
    const alongS = Math.abs(s1 - s0) > Math.abs(o1 - o0);
    const ss = alongS ? len : 0.05, so = alongS ? 0.05 : len;
    sbox(above, side, sm, om, y + h - 0.05, y + h, ss + 0.05, so + 0.05, hex);
    sbox(above, side, sm, om, y + 0.12, y + 0.16, ss, so, hex);
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n, ps = s0 + (s1 - s0) * t, po = o0 + (o1 - o0) * t;
      const thick = i === 0 || i === n ? 0.06 : 0.025;
      sbox(above, side, ps, po, y, y + h, thick, thick, hex);
    }
  };

  // ---- Curb ramps
  for (const r of plan.ramps) {
    const [u, v] = r.uv, [du, dv] = r.d, lu = -dv, lv = du; // d: into the sidewalk, l: across it
    const pt = (along, across, y) => [u + du * along + lu * across, v + dv * along + lv * across, y];
    const yAt = (along) => STREET_Y + 0.005 + ((SIDEWALK_Y - STREET_Y - 0.005) * along) / RAMP_L;
    const hw = RAMP_W / 2;
    // tactile strip (uv in 0.6 m tiles), then plain concrete up to the sidewalk
    sunk.quad([pt(0, -hw, yAt(0)), pt(0, hw, yAt(0)), pt(TACTILE, hw, yAt(TACTILE)), pt(TACTILE, -hw, yAt(TACTILE))], UP, YELLOW,
      [[0, 0], [RAMP_W / 0.6, 0], [RAMP_W / 0.6, 1], [0, 1]]);
    sunk.quad([pt(TACTILE, -hw, yAt(TACTILE)), pt(TACTILE, hw, yAt(TACTILE)), pt(RAMP_L, hw, SIDEWALK_Y), pt(RAMP_L, -hw, SIDEWALK_Y)], UP, CONCRETE);
    // the cut sides (triangles: the last corner repeats)
    for (const sd of [-1, 1]) {
      const a = pt(0, sd * hw, STREET_Y), b = pt(0, sd * hw, SIDEWALK_Y), c = pt(RAMP_L, sd * hw, SIDEWALK_Y);
      sunk.quad([a, b, c, c], sunk.dir(-lu * sd, -lv * sd), "#9d9a93");
    }
    // the punch: over the ramp, and just in front of the curb face
    punch.quad([pt(0, -hw, Y0 + 0.008), pt(0, hw, Y0 + 0.008), pt(RAMP_L, hw, Y0 + 0.008), pt(RAMP_L, -hw, Y0 + 0.008)], UP, "#000000");
    punch.quad([pt(-0.004, -hw, STREET_Y + 0.004), pt(-0.004, hw, STREET_Y + 0.004), pt(-0.004, hw, Y0 + 0.008), pt(-0.004, -hw, Y0 + 0.008)], punch.dir(-du, -dv), "#000000");
  }

  // ---- Subway entrance
  const sub = plan.subway;
  if (sub) {
    const { side, s0, s1, o0, o1 } = sub;
    const rise = 0.19, tread = 0.28, steps = 16;
    const bottom = Y0 - rise * steps;
    // steps going down from the open end, with yellow nosings
    for (let i = 0; i < steps; i++) {
      const sa = s1 - i * tread, sb = sa - tread, y = Y0 - (i + 1) * rise;
      squad(sunk, side, [[sa, o0, y], [sa, o1, y], [sb, o1, y], [sb, o0, y]], UP, STEP);
      squad(sunk, side, [[sa, o0, y], [sa, o1, y], [sa, o1, y + rise], [sa, o0, y + rise]], sunk.dir(...sdir(side, 1, 0)), "#7a7771");
      squad(sunk, side, [[sa - 0.05, o0, y + 0.003], [sa - 0.05, o1, y + 0.003], [sa, o1, y + 0.003], [sa, o0, y + 0.003]], UP, YELLOW);
    }
    const sl = s1 - steps * tread;
    squad(sunk, side, [[sl, o0, bottom], [sl, o1, bottom], [s0, o1, bottom], [s0, o0, bottom]], UP, STEP); // landing
    // tiled side walls and the back wall with the dark passage
    for (const o of [o0, o1]) squad(sunk, side, [[s0, o, bottom], [s1, o, bottom], [s1, o, Y0], [s0, o, Y0]], sunk.dir(...sdir(side, 0, o === o0 ? 1 : -1)), TILE);
    squad(sunk, side, [[s0, o0, bottom], [s0, o1, bottom], [s0, o1, Y0], [s0, o0, Y0]], sunk.dir(...sdir(side, 1, 0)), TILE);
    squad(sunk, side, [[s0 + 0.01, o0 + 0.25, bottom], [s0 + 0.01, o1 - 0.25, bottom], [s0 + 0.01, o1 - 0.25, bottom + 2.3], [s0 + 0.01, o0 + 0.25, bottom + 2.3]], sunk.dir(...sdir(side, 1, 0)), DARK);
    squad(punch, side, [[s0, o0, Y0 + 0.008], [s0, o1, Y0 + 0.008], [s1, o1, Y0 + 0.008], [s1, o0, Y0 + 0.008]], UP, "#000000");
    // granite coping around the three railed sides, then the green railings
    sbox(above, side, (s0 + s1) / 2, o0 - 0.07, Y0, Y0 + 0.05, s1 - s0 + 0.28, 0.14, "#77746e");
    sbox(above, side, (s0 + s1) / 2, o1 + 0.07, Y0, Y0 + 0.05, s1 - s0 + 0.28, 0.14, "#77746e");
    sbox(above, side, s0 - 0.07, (o0 + o1) / 2, Y0, Y0 + 0.05, 0.14, o1 - o0, "#77746e");
    railing(side, s0, o0, s1, o0, SUBWAY_GREEN, { y: Y0 + 0.05 });
    railing(side, s0, o1, s1, o1, SUBWAY_GREEN, { y: Y0 + 0.05 });
    railing(side, s0, o0, s0, o1, SUBWAY_GREEN, { y: Y0 + 0.05 });
    // lamp posts with globes at the open end, and the sign over the street-side railing
    for (const o of [o0, o1]) {
      const [u, v] = at(side, s1, o);
      above.cyl(u, v, Y0, Y0 + 2.35, 0.055, SUBWAY_GREEN);
      above.cyl(u, v, Y0 + 2.3, Y0 + 2.38, 0.11, SUBWAY_GREEN);
      globes.ball(u, v, Y0 + 2.55, 0.2, "#ffffff");
    }
    for (const s of [s0 + 1.2, s1 - 1.2]) sbox(above, side, s, o1, Y0 + RAIL_H, Y0 + RAIL_H + 0.35, 0.05, 0.05, SUBWAY_GREEN);
    sbox(above, side, (s0 + s1) / 2, o1, Y0 + RAIL_H + 0.3, Y0 + RAIL_H + 0.8, 3.0, 0.06, "#111111");
    signs.push({ side, s: (s0 + s1) / 2, o: o1 + 0.035, y0: Y0 + RAIL_H + 0.32, y1: Y0 + RAIL_H + 0.78, w: 2.9, face: 1, row: 0 });
    signs.push({ side, s: (s0 + s1) / 2, o: o1 - 0.035, y0: Y0 + RAIL_H + 0.32, y1: Y0 + RAIL_H + 0.78, w: 2.9, face: -1, row: 0 });

    // elevator kiosk: steel posts, glass walls, roof, a door to the walkway, the sign over it
    const k = sub.kiosk, ks = k.s, kh = 2.7, km = (k.o0 + k.o1) / 2;
    for (const [ds, o] of [[-k.w, k.o0], [k.w, k.o0], [-k.w, k.o1], [k.w, k.o1]]) sbox(above, side, ks + ds, o, Y0, Y0 + kh, 0.1, 0.1, STEEL);
    sbox(above, side, ks, k.o0, Y0 + 0.05, Y0 + kh, 2 * k.w, 0.04, GLASS);
    sbox(above, side, ks - k.w, km, Y0 + 0.05, Y0 + kh, 0.04, k.o1 - k.o0, GLASS);
    sbox(above, side, ks + k.w, km, Y0 + 0.05, Y0 + kh, 0.04, k.o1 - k.o0, GLASS);
    sbox(above, side, ks - 0.75, k.o1, Y0 + 0.05, Y0 + kh, 0.3, 0.04, GLASS);
    sbox(above, side, ks + 0.75, k.o1, Y0 + 0.05, Y0 + kh, 0.3, 0.04, GLASS);
    sbox(above, side, ks, k.o1, Y0 + 0.02, Y0 + 2.2, 1.2, 0.05, "#3e4a52"); // doors
    sbox(above, side, ks, k.o1, Y0 + 2.2, Y0 + kh, 1.2, 0.06, STEEL);
    sbox(above, side, ks, km, Y0 + kh, Y0 + kh + 0.18, 2 * k.w + 0.3, k.o1 - k.o0 + 0.3, "#5d6266"); // roof
    signs.push({ side, s: ks, o: k.o1 + 0.045, y0: Y0 + 2.25, y1: Y0 + 2.65, w: 1.15, face: 1, row: 2 });
  }

  // ---- Venue landings, steps, ramps and handrails
  for (const v of plan.venues) {
    const { side, d, h, L, lw, ld, steps, tread } = v;
    sbox(above, side, d, ld / 2, Y0, Y0 + h, 2 * lw, ld, "#a39d92"); // landing
    for (let i = 0; i < steps; i++) {
      const top = Y0 + h - (i + 1) * (h / steps);
      sbox(above, side, d, ld + (i + 0.5) * tread, Y0, top, 2 * lw, tread, "#9a948a");
    }
    // the ramp: a sloped slab with a side wall, along the building
    const s0 = d + lw, s1 = d + lw + L;
    squad(above, side, [[s0, 0, Y0 + h], [s0, ld, Y0 + h], [s1, ld, Y0 + 0.01], [s1, 0, Y0 + 0.01]], UP, "#a7a197");
    squad(above, side, [[s0, ld, Y0], [s0, ld, Y0 + h], [s1, ld, Y0 + 0.01], [s1, ld, Y0]], above.dir(...sdir(side, 0, 1)), "#8f897f");
    // handrails: the open side of the ramp, one on the wall, the stairs, the landing's drop
    railing(side, s0, ld + 0.05, s1, ld + 0.05, IRON, { h: 0.9, step: 1.2, y: Y0 + h / 2 });
    sbox(above, side, (s0 + s1) / 2, 0.08, Y0 + h / 2 + 0.85, Y0 + h / 2 + 0.9, L, 0.05, IRON);
    railing(side, d - lw, ld, d - lw, ld + steps * tread, IRON, { h: 0.9, step: 0.6, y: Y0 + h / 2 });
    railing(side, d + lw, ld + 0.1, d + lw, ld + steps * tread, IRON, { h: 0.9, step: 0.6, y: Y0 + h / 2 });
    railing(side, d - lw - 0.05, 0.05, d - lw - 0.05, ld, IRON, { h: RAIL_H, step: 0.15, y: Y0 + h });
    // a door frame and a canopy over the landing, so it reads as a venue entrance
    sbox(above, side, d, 0.05, Y0 + h, Y0 + h + 2.4, 1.6, 0.1, "#3a2a22");
    sbox(above, side, d, 0.9, Y0 + h + 2.9, Y0 + h + 3.0, 2.4, 1.8, "#5b1e2a");
  }

  // ---- Bollards: steel posts with a yellow band and a dark cap
  for (const row of plan.bollards) {
    const o = row.side.width - 0.45;
    for (const s of row.s) {
      const [u, v] = at(row.side, s, o);
      above.cyl(u, v, Y0, Y0 + 0.9, 0.13, "#9aa0a4", 10);
      above.cyl(u, v, Y0 + 0.9, Y0 + 0.96, 0.11, "#2a2c2e", 10);
      above.cyl(u, v, Y0 + 0.72, Y0 + 0.78, 0.135, "#e0b000", 10);
    }
  }

  // ---- Closed sidewalk: striped barricades on three sides, the cellar hole and its open doors
  const cl = plan.closed;
  if (cl) {
    const { side, a, b } = cl, w = side.width, fo = w - 0.3;
    // a barricade run: two striped boards on posts with heavy feet
    const barricade = (s0, o0, s1, o1) => {
      const len = Math.hypot(s1 - s0, o1 - o0), n = Math.max(1, Math.round(len / 0.3));
      const alongS = Math.abs(s1 - s0) > Math.abs(o1 - o0);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, ps = s0 + (s1 - s0) * t, po = o0 + (o1 - o0) * t;
        const ss = alongS ? len / n : 0.04, so = alongS ? 0.04 : len / n;
        for (const y of [0.55, 0.9]) sbox(above, side, ps, po, Y0 + y, Y0 + y + 0.2, ss, so, i % 2 ? WHITE : ORANGE);
      }
      const posts = Math.max(1, Math.round(len / 1.6));
      for (let i = 0; i <= posts; i++) {
        const t = i / posts, ps = s0 + (s1 - s0) * t, po = o0 + (o1 - o0) * t;
        sbox(above, side, ps, po, Y0, Y0 + 1.12, 0.07, 0.07, WOOD);
        sbox(above, side, ps, po, Y0, Y0 + 0.06, 0.5, 0.5, "#3a3a3a");
      }
    };
    barricade(a, 0.05, a, w - 0.05);
    barricade(b, 0.05, b, w - 0.05);
    barricade(a, fo, b, fo);
    for (const [s, face] of [[a, -1], [b, 1]]) signs.push({ side, s: s + face * 0.04, o: w / 2, y0: Y0 + 1.15, y1: Y0 + 1.65, w: 1.6, face, row: 1, across: true });
    for (const s of [a, b]) sbox(above, side, s, w / 2, Y0 + 1.1, Y0 + 1.7, 0.04, 1.7, "#222222");
    // the cellar hole (sunk, 1 m deep) and its two steel leaves standing open
    const hl = cl.hole, hb = Y0 - 1.0;
    squad(sunk, side, [[hl.s0, hl.o0, hb], [hl.s1, hl.o0, hb], [hl.s1, hl.o1, hb], [hl.s0, hl.o1, hb]], UP, "#2a2622");
    for (const o of [hl.o0, hl.o1]) squad(sunk, side, [[hl.s0, o, hb], [hl.s1, o, hb], [hl.s1, o, Y0], [hl.s0, o, Y0]], sunk.dir(...sdir(side, 0, o === hl.o0 ? 1 : -1)), "#4a443d");
    for (const s of [hl.s0, hl.s1]) squad(sunk, side, [[s, hl.o0, hb], [s, hl.o1, hb], [s, hl.o1, Y0], [s, hl.o0, Y0]], sunk.dir(...sdir(side, s === hl.s0 ? 1 : -1, 0)), "#4a443d");
    squad(punch, side, [[hl.s0, hl.o0, Y0 + 0.008], [hl.s1, hl.o0, Y0 + 0.008], [hl.s1, hl.o1, Y0 + 0.008], [hl.s0, hl.o1, Y0 + 0.008]], UP, "#000000");
    for (const o of [hl.o0 - 0.03, hl.o1 + 0.03]) sbox(above, side, (hl.s0 + hl.s1) / 2, o, Y0, Y0 + 0.45, hl.s1 - hl.s0, 0.04, "#6b6e70");
    railing(side, hl.s0 - 0.1, hl.o1 + 0.1, hl.s1 + 0.1, hl.o1 + 0.1, "#e0b000", { step: 0.7 });
    railing(side, hl.s0 - 0.1, 0.02, hl.s0 - 0.1, hl.o1 + 0.1, "#e0b000", { step: 0.7 });
    railing(side, hl.s1 + 0.1, 0.02, hl.s1 + 0.1, hl.o1 + 0.1, "#e0b000", { step: 0.7 });
  }

  // ---- Meshes
  const tex = tactileTexture();
  const sunkMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, side: THREE.DoubleSide });
  // the punch writes depth only. Order: the sky (renderOrder -1, no depth test), the sunken parts
  // (-0.6), the punch (-0.3), then everything else (0), so the ground cannot cover the holes
  const punchMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const aboveMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const globeMat = new THREE.MeshBasicMaterial({ color: "#2f6a3c", toneMapped: false });
  const meshes = [
    [sunk.mesh(sunkMat), -0.6, "district-access-sunken"],
    [punch.mesh(punchMat), -0.3, "district-access-punch"],
    [above.mesh(aboveMat), 0, "district-access-rails"],
    [globes.mesh(globeMat), 0, "district-access-globes"],
  ];
  for (const [m, order, name] of meshes) {
    if (!m) continue;
    m.renderOrder = order;
    m.name = name;
    group.add(m);
  }

  // Signs: one merged mesh of textured quads, each turned so its text reads left to right
  let signMat = null;
  if (signs.length) {
    const sp = new Parts(F);
    for (const sg of signs) {
      const r0 = 1 - sg.row / 3, r1 = 1 - (sg.row + 1) / 3, hw = sg.w / 2;
      // across: the sign stands across the sidewalk (faces along s); otherwise it faces along o
      const pts = sg.across
        ? [[sg.s, sg.o - hw, sg.y0], [sg.s, sg.o + hw, sg.y0], [sg.s, sg.o + hw, sg.y1], [sg.s, sg.o - hw, sg.y1]]
        : [[sg.s - hw, sg.o, sg.y0], [sg.s + hw, sg.o, sg.y0], [sg.s + hw, sg.o, sg.y1], [sg.s - hw, sg.o, sg.y1]];
      const nd = sp.dir(...(sg.across ? sdir(sg.side, sg.face, 0) : sdir(sg.side, 0, sg.face)));
      const p0 = sp.P(...at(sg.side, pts[0][0], pts[0][1]), 0), p1 = sp.P(...at(sg.side, pts[1][0], pts[1][1]), 0);
      // a viewer facing the sign has (n.z, -n.x) on the right; flip the texture if p0 -> p1 is not
      const ok = nd[2] * (p1[0] - p0[0]) - nd[0] * (p1[2] - p0[2]) > 0;
      const uvs = ok ? [[0, r1], [1, r1], [1, r0], [0, r0]] : [[1, r1], [0, r1], [0, r0], [1, r0]];
      squad(sp, sg.side, pts, nd, "#ffffff", uvs);
    }
    const st = signTexture();
    signMat = new THREE.MeshLambertMaterial({ map: st, emissive: "#ffffff", emissiveMap: st, emissiveIntensity: 0.15 });
    const m = sp.mesh(signMat);
    m.name = "district-access-signs";
    group.add(m);
  }

  // Night: the globes light up green, the signs glow a little (the glows come from lighting.js)
  const dayGlobe = new THREE.Color("#2f6a3c"), nightGlobe = new THREE.Color("#6dff8c");
  const setNight = (n) => {
    globeMat.color.copy(dayGlobe).lerp(nightGlobe, n);
    if (signMat) signMat.emissiveIntensity = 0.15 + 0.6 * n;
  };
  setNight(ctx.dayNight ? ctx.dayNight.value : 0);
  return { group, update() {}, setNight };
}
