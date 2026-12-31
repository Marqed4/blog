// Streets (Agent 1): the roads, lane markings, crosswalks, stop lines, sidewalks and curbs of the
// district, the street-level walking network, and the traffic signals.
//
// Everything sits on the street grid of district.json (made by scripts/build-district.mjs). In grid
// meters u runs along the cross streets (toward the east side) and v along the avenues (uptown).
// Roads, lanes, blocks and crosswalks are all rectangles in u and v, so every mesh here is made of
// quads that are square to that grid.
//
// Draw calls:
//   1 roads, sidewalks and curbs (one merged mesh, vertex colors and a small grain texture)
//   1 markings (lane lines, zebras, stop lines, bike symbols, BUS letters: one texture atlas)
//   1 signal poles, arms and housings (merged)
//   1 signal lamp faces (instanced; colors and symbols change every frame with ctx.signals)
// Signal lamps are registered in ctx.lights (kind "signal" and "walk"), lighting.js draws the glow.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STREET_Y, CURB_H, SIDEWALK_Y } from "./shared.js";

const LAND_Y = 1.2; // ground height outside the district
const ZONE = 7.1; // from a crossing road's curb to the stop line (0.6 gap, 4.5 zebra, 2 m)
const WALK_STEP = 10; // sidewalk nodes about this far apart

// ---- Grid frame (the same math as scripts/build-district.mjs)
export function gridFrame(layout) {
  const t = (layout.frame.angleDeg * Math.PI) / 180;
  const S = [Math.cos(t), Math.sin(t)]; // +u: along a cross street, toward the east side
  const A = [Math.sin(t), -Math.cos(t)]; // +v: along an avenue, uptown
  const [ox, oz] = layout.frame.origin;
  return {
    S, A,
    toUV: ([x, z]) => [(x - ox) * S[0] + (z - oz) * S[1], (x - ox) * A[0] + (z - oz) * A[1]],
    toXZ: (u, v) => [ox + u * S[0] + v * A[0], oz + u * S[1] + v * A[1]],
  };
}

// Streets in grid terms: at = center line (u for avenues, v for streets), half = half the roadway,
// lo..hi = how far the road runs (v for avenues, u for streets)
export function gridRoads(layout, F) {
  const byId = {}, aves = [], sts = [];
  for (const s of layout.streets) {
    const a = F.toUV(s.a), b = F.toUV(s.b);
    const ave = s.kind === "avenue";
    const r = { ...s, ave, at: ave ? a[0] : a[1], half: s.width / 2,
      lo: ave ? Math.min(a[1], b[1]) : Math.min(a[0], b[0]), hi: ave ? Math.max(a[1], b[1]) : Math.max(a[0], b[0]) };
    byId[s.id] = r;
    (ave ? aves : sts).push(r);
  }
  aves.sort((p, q) => p.at - q.at);
  sts.sort((p, q) => p.at - q.at);
  return { aves, sts, byId };
}

// The stretches of a road between the intersection zones (zone = crossing road plus ZONE each side)
function stretches(road, crossing, pad = 0) {
  const cuts = crossing.map((c) => [c.at - c.half - ZONE - pad, c.at + c.half + ZONE + pad]).sort((p, q) => p[0] - q[0]);
  const out = [];
  let at = road.lo;
  for (const [a, b] of cuts) {
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (road.hi > at) out.push([at, road.hi]);
  return out;
}

// A block's curb outline and building line as u/v boxes, and which sides face a road
function blockBoxes(sw, F, R) {
  const box = (poly) => {
    const uv = poly.map(F.toUV);
    const us = uv.map((p) => p[0]), vs = uv.map((p) => p[1]);
    return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
  };
  const c = box(sw.polygon), b = box(sw.inner);
  const faces = { s: false, n: false, w: false, e: false };
  for (const side of sw.sides) {
    const st = R.byId[side.street];
    if (!st) continue;
    if (st.ave) faces[st.at < (c.u0 + c.u1) / 2 ? "w" : "e"] = true;
    else faces[st.at < (c.v0 + c.v1) / 2 ? "s" : "n"] = true;
  }
  return { c, b, faces };
}

// ---- Walking network: sidewalks, corners and crosswalks
export function contribute(ctx) {
  const { layout, nav } = ctx;
  const F = gridFrame(layout), R = gridRoads(layout, F);
  const corners = []; // corner nodes, to hang the crosswalks on
  const cache = new Map();
  const node = (u, v, kind) => {
    const key = `${u.toFixed(2)},${v.toFixed(2)}`;
    if (cache.has(key)) return cache.get(key);
    const [x, z] = F.toXZ(u, v);
    const id = nav.addNode({ x, y: SIDEWALK_Y, z, kind, level: 0 });
    cache.set(key, id);
    if (kind === "corner") corners.push(id);
    return id;
  };
  const walk = (a, b) => nav.addEdge(a, b, { kind: "walk" });

  for (const sw of layout.sidewalks) {
    const { c, b, faces } = blockBoxes(sw, F, R);
    // the middle line of the walkway on each side (on a district edge it runs to the edge)
    const wu0 = (c.u0 + b.u0) / 2, wu1 = (c.u1 + b.u1) / 2, wv0 = (c.v0 + b.v0) / 2, wv1 = (c.v1 + b.v1) / 2;
    const cornerKind = (p, q) => (faces[p] && faces[q] ? "corner" : "sidewalk");
    const SW = [wu0, wv0, cornerKind("s", "w")], SE = [wu1, wv0, cornerKind("s", "e")];
    const NE = [wu1, wv1, cornerKind("n", "e")], NW = [wu0, wv1, cornerKind("n", "w")];
    const sides = [["s", SW, SE], ["e", SE, NE], ["n", NE, NW], ["w", NW, SW]];
    for (const [f, p, q] of sides) {
      if (!faces[f]) continue;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.max(1, Math.round(len / WALK_STEP));
      let prev = node(p[0], p[1], p[2]);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const id = i === n ? node(q[0], q[1], q[2]) : node(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, "sidewalk");
        walk(prev, id);
        prev = id;
      }
    }
  }

  // Each crosswalk: corner -curb- road node -crosswalk- road node -curb- corner
  const nearestCorner = (x, z) => {
    let best = -1, bestD = Infinity;
    for (const id of corners) {
      const n = nav.nodes[id];
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) { bestD = d; best = id; }
    }
    return bestD < 64 ? best : -1;
  };
  for (const cw of layout.crosswalks) {
    const ends = [["a", cw.a], ["b", cw.b]].map(([k, [x, z]]) => {
      const road = nav.addNode({ x, y: STREET_Y, z, kind: "crosswalk", level: 0, tag: `cw:${cw.id}:${k}` });
      const corner = nearestCorner(x, z);
      if (corner >= 0) nav.addEdge(corner, road, { kind: "curb", accessible: false });
      return road;
    });
    nav.addEdge(ends[0], ends[1], { kind: "crosswalk", accessible: true, crosswalk: cw.id });
  }
}

// ---- Mesh helper: quads with position, normal, color and uv
class Mesher {
  constructor() {
    this.pos = []; this.nor = []; this.col = []; this.uv = []; this.idx = [];
  }

  // four corners [x, y, z] in order around the quad, facing n; uvs default to world meters / 6
  quad(pts, n, color, uvs = null) {
    const [a, b, c] = pts;
    const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    const cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0;
    const k = this.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      const p = pts[i];
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(color.r, color.g, color.b);
      const t = uvs ? uvs[i] : [p[0] / 6, p[2] / 6];
      this.uv.push(t[0], t[1]);
    }
    if (flip) this.idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    else this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// ---- Canvas textures
function grainTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const img = g.createImageData(128, 128);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 128 * 128; i++) {
    const v = 200 + rnd() * 55;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // a few darker patches (patched asphalt, worn concrete)
  for (let i = 0; i < 18; i++) {
    g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.06})`;
    g.beginPath();
    g.ellipse(rnd() * 128, rnd() * 128, 4 + rnd() * 14, 3 + rnd() * 8, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Markings atlas, 4 cells: 0 white, 1 yellow, 2 bike symbol, 3 the word BUS
function markingAtlas() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#f2f2ec"; g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#e9b521"; g.fillRect(256, 0, 256, 256);
  // bike symbol: rider on a bicycle, seen from the side, front of the bike at the top
  g.save();
  g.translate(512 + 128, 128);
  g.rotate(-Math.PI / 2);
  g.strokeStyle = "#f2f2ec"; g.fillStyle = "#f2f2ec"; g.lineWidth = 11; g.lineCap = "round";
  g.beginPath(); g.arc(-62, 40, 38, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(62, 40, 38, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(-62, 40); g.lineTo(-10, -18); g.lineTo(48, -18); g.lineTo(62, 40); g.moveTo(-10, -18); g.lineTo(4, 40); g.lineTo(48, -18); g.stroke();
  g.beginPath(); g.moveTo(4, 40); g.lineTo(-6, -40); g.lineTo(40, -66); g.lineTo(52, -26); g.stroke();
  g.beginPath(); g.arc(-8, -88, 17, 0, Math.PI * 2); g.fill();
  g.restore();
  // BUS, drawn tall: the road quad stretches it further along the lane
  g.fillStyle = "#f2f2ec";
  g.font = "bold 150px Arial, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("BUS", 768 + 128, 132, 236);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Signal lamp atlas, 3 cells: 0 round lamp, 1 walking person, 2 raised hand (all white on black)
function lampAtlas() {
  const c = document.createElement("canvas");
  c.width = 384; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, 384, 128);
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  r.addColorStop(0, "#ffffff"); r.addColorStop(0.7, "#d8d8d8"); r.addColorStop(0.95, "#808080"); r.addColorStop(1, "#000");
  g.fillStyle = r; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
  // walking person
  g.strokeStyle = "#fff"; g.fillStyle = "#fff"; g.lineCap = "round"; g.lineWidth = 12;
  g.beginPath(); g.arc(196, 24, 11, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(192, 42); g.lineTo(186, 76); g.lineTo(166, 110); g.moveTo(186, 76); g.lineTo(210, 92); g.lineTo(214, 114);
  g.moveTo(192, 46); g.lineTo(172, 64); g.moveTo(192, 46); g.lineTo(214, 62); g.stroke();
  // raised hand
  g.fillRect(296, 58, 46, 50);
  for (let i = 0; i < 4; i++) g.fillRect(297 + i * 12, 22 + Math.abs(i - 1.5) * 5, 9, 40);
  g.save(); g.translate(296, 74); g.rotate(-0.7); g.fillRect(-26, -6, 30, 12); g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- Colors
const C = (hex) => new THREE.Color(hex);
const ROAD = { car: C("#56575b"), parking: C("#5f6063"), bus: C("#9c3a31"), bike: C("#368a53"), buffer: C("#5c5d60"), median: C("#56575b") };
const JUNCTION = C("#535458");
const CONCRETE = C("#b4b1aa"), CURB = C("#8f8d88"), CURB_SIDE = C("#7a7873"), ISLAND = C("#a6a49d");

// ---- Meshes
export function build(ctx) {
  const { layout } = ctx;
  const group = new THREE.Group();
  group.name = "district-streets";
  const F = gridFrame(layout), R = gridRoads(layout, F);
  const P = (u, v, y) => { const [x, z] = F.toXZ(u, v); return [x, y, z]; };
  const N = (nu, nv) => [nu * F.S[0] + nv * F.A[0], 0, nu * F.S[1] + nv * F.A[1]];
  const UP = [0, 1, 0];

  // --- Roads, sidewalks and curbs (one mesh)
  const ground = new Mesher();
  const top = (m, u0, u1, v0, v1, y, color) => m.quad([P(u0, v0, y), P(u1, v0, y), P(u1, v1, y), P(u0, v1, y)], UP, color);
  const wall = (m, p, q, y0, y1, nu, nv, color) => m.quad([P(p[0], p[1], y0), P(q[0], q[1], y0), P(q[0], q[1], y1), P(p[0], p[1], y1)], N(nu, nv), color);

  for (const road of [...R.aves, ...R.sts]) {
    const crossing = road.ave ? R.sts : R.aves;
    const span = (a, b, x0, x1, color) => (road.ave ? top(ground, road.at + x0, road.at + x1, a, b, STREET_Y, color) : top(ground, a, b, road.at + x0, road.at + x1, STREET_Y, color));
    for (const [a, b] of stretches(road, crossing)) {
      for (const s of road.strips) span(a, b, s.from, s.to, ROAD[s.kind] || ROAD.car);
    }
    // the intersection zones: avenues own the whole box, streets only the part outside the avenue
    for (const c of crossing) {
      const z0 = c.at - c.half - ZONE, z1 = c.at + c.half + ZONE;
      if (road.ave) span(z0, z1, -road.half, road.half, JUNCTION);
      else {
        span(z0, c.at - c.half, -road.half, road.half, JUNCTION);
        span(c.at + c.half, z1, -road.half, road.half, JUNCTION);
      }
    }
    // road ends at the district edge
    for (const e of [road.lo, road.hi]) {
      const out = e === road.lo ? -1 : 1;
      if (road.ave) wall(ground, [road.at - road.half, e], [road.at + road.half, e], LAND_Y, STREET_Y, 0, out, CURB_SIDE);
      else wall(ground, [e, road.at - road.half], [e, road.at + road.half], LAND_Y, STREET_Y, out, 0, CURB_SIDE);
    }
    // the protected bike lane's raised concrete buffer, broken at each intersection
    for (const s of road.strips) {
      if (s.kind !== "buffer" || !road.strips.some((t) => t.protected)) continue;
      for (const [a, b] of stretches(road, crossing, 3)) {
        if (b - a < 4) continue;
        const y = STREET_Y + CURB_H;
        const u0 = road.at + s.from + 0.25, u1 = road.at + s.to - 0.25;
        top(ground, u0, u1, a, b, y, ISLAND);
        wall(ground, [u0, a], [u0, b], STREET_Y, y, -1, 0, CURB_SIDE);
        wall(ground, [u1, a], [u1, b], STREET_Y, y, 1, 0, CURB_SIDE);
        wall(ground, [u0, a], [u1, a], STREET_Y, y, 0, -1, CURB_SIDE);
        wall(ground, [u0, b], [u1, b], STREET_Y, y, 0, 1, CURB_SIDE);
      }
    }
  }

  // sidewalks: a band between the curb and the building line on each side that faces a road
  for (const sw of layout.sidewalks) {
    const { c, b, faces } = blockBoxes(sw, F, R);
    const bands = [];
    if (faces.s) bands.push([c.u0, c.u1, c.v0, b.v0]);
    if (faces.n) bands.push([c.u0, c.u1, b.v1, c.v1]);
    const va = faces.s ? b.v0 : c.v0, vb = faces.n ? b.v1 : c.v1;
    if (faces.w) bands.push([c.u0, b.u0, va, vb]);
    if (faces.e) bands.push([b.u1, c.u1, va, vb]);
    for (const [u0, u1, v0, v1] of bands) top(ground, u0, u1, v0, v1, SIDEWALK_Y, CONCRETE);
    // curb faces toward the road, a granite edge on top, and the cut faces at the district edge
    const edge = 0.22;
    if (faces.s) { wall(ground, [c.u0, c.v0], [c.u1, c.v0], STREET_Y - 0.02, SIDEWALK_Y, 0, -1, CURB); top(ground, c.u0, c.u1, c.v0, c.v0 + edge, SIDEWALK_Y + 0.004, CURB); }
    if (faces.n) { wall(ground, [c.u0, c.v1], [c.u1, c.v1], STREET_Y - 0.02, SIDEWALK_Y, 0, 1, CURB); top(ground, c.u0, c.u1, c.v1 - edge, c.v1, SIDEWALK_Y + 0.004, CURB); }
    if (faces.w) { wall(ground, [c.u0, c.v0], [c.u0, c.v1], STREET_Y - 0.02, SIDEWALK_Y, -1, 0, CURB); top(ground, c.u0, c.u0 + edge, c.v0, c.v1, SIDEWALK_Y + 0.004, CURB); }
    if (faces.e) { wall(ground, [c.u1, c.v0], [c.u1, c.v1], STREET_Y - 0.02, SIDEWALK_Y, 1, 0, CURB); top(ground, c.u1 - edge, c.u1, c.v0, c.v1, SIDEWALK_Y + 0.004, CURB); }
    if (!faces.w) { if (faces.s) wall(ground, [c.u0, c.v0], [c.u0, b.v0], LAND_Y, SIDEWALK_Y, -1, 0, CURB_SIDE); if (faces.n) wall(ground, [c.u0, b.v1], [c.u0, c.v1], LAND_Y, SIDEWALK_Y, -1, 0, CURB_SIDE); }
    if (!faces.e) { if (faces.s) wall(ground, [c.u1, c.v0], [c.u1, b.v0], LAND_Y, SIDEWALK_Y, 1, 0, CURB_SIDE); if (faces.n) wall(ground, [c.u1, b.v1], [c.u1, c.v1], LAND_Y, SIDEWALK_Y, 1, 0, CURB_SIDE); }
    if (!faces.s) { if (faces.w) wall(ground, [c.u0, c.v0], [b.u0, c.v0], LAND_Y, SIDEWALK_Y, 0, -1, CURB_SIDE); if (faces.e) wall(ground, [b.u1, c.v0], [c.u1, c.v0], LAND_Y, SIDEWALK_Y, 0, -1, CURB_SIDE); }
    if (!faces.n) { if (faces.w) wall(ground, [c.u0, c.v1], [b.u0, c.v1], LAND_Y, SIDEWALK_Y, 0, 1, CURB_SIDE); if (faces.e) wall(ground, [b.u1, c.v1], [c.u1, c.v1], LAND_Y, SIDEWALK_Y, 0, 1, CURB_SIDE); }
  }
  const grain = grainTexture();
  const groundMesh = new THREE.Mesh(ground.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, map: grain }));
  groundMesh.name = "district-roads";
  group.add(groundMesh);

  // --- Markings (one mesh, atlas cells)
  const marks = new Mesher();
  const MY = STREET_Y + 0.012;
  const WHITE = C("#ffffff");
  const cellUV = (k) => { const x = (k + 0.5) / 4; return [[x, 0.5], [x, 0.5], [x, 0.5], [x, 0.5]]; };
  const rectMark = (u0, u1, v0, v1, cell, y = MY) => marks.quad([P(u0, v0, y), P(u1, v0, y), P(u1, v1, y), P(u0, v1, y)], UP, WHITE, cellUV(cell));
  // a symbol quad centered at (cu, cv), its top pointing along the travel direction (tu, tv)
  const symbol = (cu, cv, tu, tv, hl, hw, cell) => {
    const ru = tv, rv = -tu;
    const pt = (a, b) => P(cu + tu * a + ru * b, cv + tv * a + rv * b, MY);
    const x0 = cell / 4 + 0.004, x1 = (cell + 1) / 4 - 0.004;
    marks.quad([pt(-hl, -hw), pt(-hl, hw), pt(hl, hw), pt(hl, -hw)], UP, WHITE, [[x0, 0], [x1, 0], [x1, 1], [x0, 1]]);
  };
  // a line along a road at offset x, from a to b (dashed or solid)
  const line = (road, x, a, b, w, cell, dash = 0, gapLen = 0) => {
    const seg = (p, q) => (road.ave ? rectMark(road.at + x - w / 2, road.at + x + w / 2, p, q, cell) : rectMark(p, q, road.at + x - w / 2, road.at + x + w / 2, cell));
    if (!dash) { seg(a, b); return; }
    for (let p = a + 1; p + dash <= b; p += dash + gapLen) seg(p, p + dash);
  };
  for (const road of [...R.aves, ...R.sts]) {
    const crossing = road.ave ? R.sts : R.aves;
    const protectedLane = road.strips.some((t) => t.protected);
    for (const [a, b] of stretches(road, crossing)) {
      for (let i = 0; i + 1 < road.strips.length; i++) {
        const p = road.strips[i], q = road.strips[i + 1], x = p.to;
        const has = (n) => p.kind === n || q.kind === n;
        if (p.kind === "car" && q.kind === "car") {
          if (p.dir === q.dir) line(road, x, a, b, 0.13, 0, 3, 6);
          else { line(road, x - 0.13, a, b, 0.11, 1); line(road, x + 0.13, a, b, 0.11, 1); }
        } else if (has("median")) line(road, x, a, b, 0.12, 1);
        else if (has("bus")) line(road, x, a, b, 0.22, 0);
        else if (has("buffer") && protectedLane) continue;
        else line(road, x, a, b, 0.11, 0);
      }
      // bike symbols and BUS letters, repeated along the stretch
      if (b - a < 14) continue;
      for (const s of road.strips) {
        if (s.kind !== "bike" && s.kind !== "bus") continue;
        const mid = road.at + (s.from + s.to) / 2, w = s.to - s.from;
        const step = s.kind === "bike" ? 45 : 70;
        const n = Math.floor((b - a - 10) / step) + 1;
        for (let j = 0; j < n; j++) {
          const at = a + (b - a - (n - 1) * step) / 2 + j * step;
          const tu = road.ave ? 0 : s.dir, tv = road.ave ? s.dir : 0;
          const cu = road.ave ? mid : at, cv = road.ave ? at : mid;
          if (s.kind === "bike") symbol(cu, cv, tu, tv, Math.min(1.1, w * 0.45), Math.min(0.7, w * 0.36), 2);
          else symbol(cu, cv, tu, tv, 2.8, w * 0.38, 3);
        }
      }
    }
  }
  // zebra crosswalks: bars parallel to the traffic, 0.6 m wide, 1.2 m apart
  for (const cw of layout.crosswalks) {
    const a = F.toUV(cw.a), b = F.toUV(cw.b);
    const acrossU = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]); // crosses an avenue
    const lo = acrossU ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = acrossU ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
    const mid = acrossU ? (a[1] + b[1]) / 2 : (a[0] + b[0]) / 2, hw = cw.width / 2;
    const n = Math.floor((hi - lo - 0.6) / 1.2);
    const start = (lo + hi) / 2 - (n * 1.2) / 2;
    for (let i = 0; i <= n; i++) {
      const p = start + i * 1.2;
      if (acrossU) rectMark(p - 0.3, p + 0.3, mid - hw, mid + hw, 0);
      else rectMark(mid - hw, mid + hw, p - 0.3, p + 0.3, 0);
    }
  }
  // stop lines, 0.45 m deep, just before the s of each stop line
  const laneById = new Map(layout.lanes.map((l) => [l.id, l]));
  for (const sl of layout.stopLines) {
    const lane = laneById.get(sl.lane), road = R.byId[lane.street];
    const [su, sv] = F.toUV([sl.x, sl.z]);
    const hw = lane.width / 2, d0 = lane.dir > 0 ? -0.45 : 0, d1 = lane.dir > 0 ? 0 : 0.45;
    if (road.ave) rectMark(road.at + lane.offset - hw, road.at + lane.offset + hw, sv + d0, sv + d1, 0);
    else rectMark(su + d0, su + d1, road.at + lane.offset - hw, road.at + lane.offset + hw, 0);
  }
  const markMat = new THREE.MeshLambertMaterial({ map: markingAtlas(), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const markMesh = new THREE.Mesh(marks.geometry(), markMat);
  markMesh.name = "district-markings";
  group.add(markMesh);

  // --- Signals
  const signals = buildSignals(ctx, F, R);
  group.add(signals.group);

  return {
    group,
    update() { signals.update(); },
    setNight() {},
  };
}

// ---- Traffic signals: a pole at every corner, car heads facing the traffic that comes toward the
// intersection (one on the far right corner, one hanging over the road from an arm), and a walk head
// at each crosswalk end facing the people waiting on the other side.
function buildSignals(ctx, F, R) {
  const parts = [];
  const lamps = []; // { matrix, kind, phase, color, x, y, z } in instance order
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const place = (geo, x, y, z, yaw) => { geo.applyMatrix4(m4.makeRotationY(yaw).setPosition(x, y, z)); parts.push(geo); };
  const yawOf = (fx, fz) => Math.atan2(fx, fz); // turns local +z toward (fx, fz)
  const dirXZ = (du, dv) => [du * F.S[0] + dv * F.A[0], du * F.S[1] + dv * F.A[1]];
  const lampAt = (x, y, z, yaw, size) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(size, size, 1));

  // a car head: housing, back plate and three lamps (red on top), its front facing f
  const carHead = (x, y, z, f, phase) => {
    const yaw = yawOf(f[0], f[1]);
    place(new THREE.BoxGeometry(0.38, 1.08, 0.3), x, y, z, yaw);
    place(new THREE.BoxGeometry(0.62, 1.34, 0.03), x - f[0] * 0.16, y, z - f[1] * 0.16, yaw);
    ["red", "yellow", "green"].forEach((color, i) => {
      const ly = y + 0.34 - i * 0.34;
      place(new THREE.BoxGeometry(0.3, 0.03, 0.16), x + f[0] * 0.22, ly + 0.15, z + f[1] * 0.22, yaw); // visor
      lamps.push({ matrix: lampAt(x + f[0] * 0.155, ly, z + f[1] * 0.155, yaw, 0.25), kind: "signal", phase, color, x: x + f[0] * 0.2, y: ly, z: z + f[1] * 0.2 });
    });
  };
  const walkHead = (x, y, z, f, phase) => {
    const yaw = yawOf(f[0], f[1]);
    place(new THREE.BoxGeometry(0.44, 0.44, 0.24), x, y, z, yaw);
    lamps.push({ matrix: lampAt(x + f[0] * 0.125, y, z + f[1] * 0.125, yaw, 0.36), kind: "walk", phase, x: x + f[0] * 0.15, y, z: z + f[1] * 0.15 });
  };

  const laneDirs = (road) => [...new Set(ctx.layout.lanes.filter((l) => l.street === road.id && l.kind !== "bike").map((l) => l.dir))];
  for (const it of ctx.layout.intersections) {
    const ave = R.byId[it.streets[0]], st = R.byId[it.streets[1]];
    // corner poles; su, sv = which side of the avenue and of the street
    const poles = new Map();
    const pole = (su, sv) => {
      const key = `${su},${sv}`;
      if (!poles.has(key)) poles.set(key, { u: ave.at + su * (ave.half + 0.55), v: st.at + sv * (st.half + 0.55), arm: false });
      return poles.get(key);
    };
    for (const su of [-1, 1]) for (const sv of [-1, 1]) pole(su, sv);
    // car heads for each way into the intersection
    for (const road of [ave, st]) {
      for (const d of laneDirs(road)) {
        const tu = road.ave ? 0 : d, tv = road.ave ? d : 0; // travel
        const ru = tv, rv = -tu; // the driver's right
        const p = road.ave ? pole(ru, tv) : pole(tu, rv); // the far right corner
        const f = dirXZ(-tu, -tv); // heads face the oncoming drivers
        const [x, z] = F.toXZ(p.u, p.v);
        const phase = road.ave ? "A" : "S";
        carHead(x, 3.75, z, f, phase);
        // the arm reaches back over the moving lanes
        const armLen = road.ave ? Math.min(road.half * 0.75, 8) : Math.min(road.half * 0.85, 4.5);
        const [ex, ez] = F.toXZ(p.u - ru * armLen, p.v - rv * armLen);
        const ad = dirXZ(-ru, -rv);
        place(new THREE.BoxGeometry(0.12, 0.12, armLen), (x + ex) / 2, 6.15, (z + ez) / 2, yawOf(ad[0], ad[1]));
        place(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 4), ex, 5.95, ez, 0);
        carHead(ex, 5.25, ez, f, phase);
        p.arm = true;
      }
    }
    // walk heads at each crosswalk end, on that corner's pole
    for (const cw of ctx.layout.crosswalks) {
      if (cw.intersection !== it.id) continue;
      for (const [end, other] of [[cw.a, cw.b], [cw.b, cw.a]]) {
        const [eu, ev] = F.toUV(end);
        const p = pole(Math.sign(eu - ave.at), Math.sign(ev - st.at));
        const fl = Math.hypot(other[0] - end[0], other[1] - end[1]);
        const f = [(other[0] - end[0]) / fl, (other[1] - end[1]) / fl];
        const [x, z] = F.toXZ(p.u, p.v);
        walkHead(x + f[0] * 0.2, 2.85, z + f[1] * 0.2, f, cw.walkWith);
      }
    }
    for (const p of poles.values()) {
      const h = p.arm ? 6.3 : 3.3;
      const [x, z] = F.toXZ(p.u, p.v);
      place(new THREE.CylinderGeometry(0.09, 0.12, h, 8), x, SIDEWALK_Y + h / 2, z, 0);
      place(new THREE.CylinderGeometry(0.18, 0.2, 0.25, 8), x, SIDEWALK_Y + 0.12, z, 0);
    }
  }

  const group = new THREE.Group();
  group.name = "district-signals";
  const poleMesh = new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed())), new THREE.MeshLambertMaterial({ color: "#2b2d2c" }));
  group.add(poleMesh);

  // lamp faces: one instanced quad each, the symbol picked per instance (aCell)
  const geo = new THREE.PlaneGeometry(1, 1);
  const cells = new Float32Array(lamps.length);
  geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.MeshBasicMaterial({ map: lampAtlas(), toneMapped: false });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aCell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv.x = (vMapUv.x + aCell) / 3.0;");
  };
  const faces = new THREE.InstancedMesh(geo, mat, lamps.length);
  faces.name = "district-signal-lamps";
  const color = new THREE.Color();
  lamps.forEach((l, i) => {
    faces.setMatrixAt(i, l.matrix);
    faces.setColorAt(i, color.set("#000000"));
    cells[i] = l.kind === "walk" ? 2 : 0;
    l.light = ctx.lights.add({ kind: l.kind, x: l.x, y: l.y, z: l.z, color: "#000000", intensity: l.kind === "walk" ? 0.6 : 1, radius: 0, nightOnly: false, on: false });
    l.key = "";
  });
  faces.computeBoundingSphere();
  group.add(faces);

  // lamp colors, lit and unlit
  const LIT = { red: "#ff2216", yellow: "#ffb300", green: "#21ffa6", walk: "#eef3ff", hand: "#ff6a12" };
  const OFF = { red: "#260604", yellow: "#271b02", green: "#03241a", hand: "#2a1204" };
  const sig = ctx.signals;
  const update = () => {
    const car = { A: sig.car("A"), S: sig.car("S") };
    const walk = { A: sig.walk("A"), S: sig.walk("S") };
    const blink = Math.floor(sig.t * 2) % 2 === 0; // flashing hand: 1 blink a second
    let changed = false;
    lamps.forEach((l, i) => {
      let hex, cell = 0, on;
      if (l.kind === "signal") {
        on = car[l.phase] === l.color;
        hex = on ? LIT[l.color] : OFF[l.color];
      } else {
        const w = walk[l.phase];
        cell = w === "walk" ? 1 : 2;
        on = w !== "flash" || blink;
        hex = on ? LIT[w === "walk" ? "walk" : "hand"] : OFF.hand;
      }
      const key = hex + cell;
      if (key === l.key) return;
      l.key = key;
      changed = true;
      faces.setColorAt(i, color.set(hex));
      cells[i] = cell;
      l.light.on = on;
      l.light.color = on ? hex : "#000000";
    });
    if (changed) {
      faces.instanceColor.needsUpdate = true;
      geo.attributes.aCell.needsUpdate = true;
    }
  };
  update();
  return { group, update };
}
