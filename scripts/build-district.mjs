// Builds the street layout of the Chelsea district (public/world/nyc/district.json) from the real
// building footprints in public/world/nyc/buildings.json.
//   node scripts/build-district.mjs            (from the blog folder)
//
// How it works:
//   1. Fit the Manhattan grid: try grid angles around 29 degrees and keep the one where the street
//      gaps between the footprints are widest (a wrong angle makes the gaps look narrower, because
//      the buildings at the ends of a block poke into the corridor).
//   2. For each avenue and cross street, find the building line on both sides (the clear gap), and
//      put the curbs one sidewalk width inside it, so the road never runs through a real building.
//   3. Cut each roadway into strips (parking, car, bus, bike), make lanes, intersections, crosswalks
//      at every leg, stop lines 2 m before each crosswalk, sidewalks and blocks with their buildings.
//
// Grid coordinates used inside this script: u along the cross streets (toward the East River),
// v along the avenues (uptown). Everything written to the file is in world x, z.
import fs from "node:fs";

const ROOT = new URL("../", import.meta.url);
const OUT = new URL("public/world/nyc/district.json", ROOT);
const buildings = JSON.parse(fs.readFileSync(new URL("public/world/nyc/buildings.json", ROOT), "utf8"));

// ---- The grid seed: DISTRICT.center in shared.js, and the rough angle from the brief
const CENTER = [3700, -6350];
const ANGLE_GUESS = 29;

// ---- The streets, with rough positions (meters from CENTER at the guessed angle). The fit refines them.
// dir: 1 drives toward b (north for avenues, east for streets), -1 toward a. Real directions:
// 9th Ave runs south, 8th Ave north, odd streets west, even streets east, 23rd St both ways.
// strips: the roadway from its low side to its high side (west to east, or south to north).
//   w: width in meters, or null to share what is left; kind: parking, car, bus, bike, buffer, median
const AVENUES = [
  { id: "9av", name: "9th Ave", u: -39, sidewalk: 4.5, strips: [
    { kind: "parking", w: 2.6 }, { kind: "car", dir: -1 }, { kind: "car", dir: -1 }, { kind: "car", dir: -1 },
    { kind: "parking", w: 2.6 }, { kind: "buffer", w: 1.5 }, { kind: "bike", dir: -1, w: 2.4, protected: true }] },
  { id: "8av", name: "8th Ave", u: 234.5, sidewalk: 4.5, strips: [
    { kind: "parking", w: 2.5 }, { kind: "car", dir: 1 }, { kind: "car", dir: 1 }, { kind: "car", dir: 1 },
    { kind: "car", dir: 1 }, { kind: "bus", dir: 1, w: 3.4 }] },
];
const STREETS = [
  { id: "19st", name: "W 19th St", v: -357, sidewalk: 3.5, strips: [
    { kind: "parking", w: 2.2 }, { kind: "car", dir: -1 }, { kind: "car", dir: -1 }, { kind: "parking", w: 2.2 }] },
  { id: "20st", name: "W 20th St", v: -283, sidewalk: 3.5, strips: [
    { kind: "parking", w: 2.2 }, { kind: "car", dir: 1 }, { kind: "car", dir: 1 }] },
  { id: "21st", name: "W 21st St", v: -209, sidewalk: 3.5, strips: [
    { kind: "parking", w: 2.2 }, { kind: "car", dir: -1 }, { kind: "car", dir: -1 }, { kind: "parking", w: 2.2 }] },
  { id: "22st", name: "W 22nd St", v: -130.5, sidewalk: 3.5, strips: [
    { kind: "parking", w: 2.2 }, { kind: "car", dir: 1 }, { kind: "buffer", w: 0.5 },
    { kind: "bike", dir: 1, w: 1.7 }, { kind: "parking", w: 2.2 }] },
  { id: "23st", name: "W 23rd St", v: -46.5, sidewalk: 4.5, strips: [
    { kind: "parking", w: 2.5 }, { kind: "car", dir: 1 }, { kind: "car", dir: 1 }, { kind: "median", w: 0.4 },
    { kind: "car", dir: -1 }, { kind: "car", dir: -1 }, { kind: "parking", w: 2.5 }] },
];
// District edges, in grid meters: about halfway to the next avenue or street, where the lots of
// the outer blocks meet back to back
const EDGE = { u: [-176, 330], v: [-395, 0] };
const CROSSWALK_W = 4.5; // zebra width
const CROSSWALK_GAP = 0.6; // from the crossing road's curb line to the zebra
const STOP_BEFORE = 2; // stop line this far before the zebra

const r1 = (n) => Math.round(n * 10) / 10;
const rp = ([x, z]) => [r1(x), r1(z)];

// ---- Footprints near the district, with their area (tiny ones are kiosks and sheds)
const near = buildings.filter((b) => b.pts.length > 3 && Math.hypot(b.pts[0][0] - CENTER[0], b.pts[0][1] - CENTER[1]) < 900);
function area(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a / 2);
}

function frameAt(deg) {
  const t = (deg * Math.PI) / 180;
  const S = [Math.cos(t), Math.sin(t)]; // along a cross street, toward the east side
  const A = [Math.sin(t), -Math.cos(t)]; // along an avenue, uptown (scene -z is north)
  const toUV = ([x, z]) => [(x - CENTER[0]) * S[0] + (z - CENTER[1]) * S[1], (x - CENTER[0]) * A[0] + (z - CENTER[1]) * A[1]];
  const toXZ = ([u, v]) => [CENTER[0] + u * S[0] + v * A[0], CENTER[1] + u * S[1] + v * A[1]];
  return { deg, S, A, toUV, toXZ };
}

// Every footprint in grid coordinates with its u and v range
function project(frame) {
  return near.map((b) => {
    const uv = b.pts.map(frame.toUV);
    const us = uv.map((p) => p[0]), vs = uv.map((p) => p[1]);
    return { b, uv, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs), area: area(b.pts) };
  });
}

// The clear gap around a corridor: the nearest building edge on each side, for footprints that lie
// along the corridor (inside the district range). Footprints that sit across the seed line are
// counted as intruders (a newsstand, a bridge between buildings) and left out.
// The building line is the third closest facade on each side: one or two buildings that stick out
// a little (a front extension) may reach into the sidewalk, but the roadway is later kept clear of
// even the closest one.
function gap(fp, axis, seed, lo, hi) {
  const L = [], R = [];
  let intruders = 0;
  for (const f of fp) {
    const [a0, a1] = axis === "u" ? [f.u0, f.u1] : [f.v0, f.v1];
    const [o0, o1] = axis === "u" ? [f.v0, f.v1] : [f.u0, f.u1];
    if (o1 < lo || o0 > hi || a1 < seed - 30 || a0 > seed + 30) continue;
    if (a0 < seed && a1 > seed) { intruders++; continue; }
    if (f.area < 25) continue;
    if (a1 <= seed) L.push(a1);
    else R.push(a0);
  }
  L.sort((a, b) => b - a);
  R.sort((a, b) => a - b);
  const left = L[Math.min(2, L.length - 1)] ?? seed - 15, right = R[Math.min(2, R.length - 1)] ?? seed + 15;
  return { left, right, width: right - left, center: (left + right) / 2, intruders, nearL: L[0] ?? left, nearR: R[0] ?? right };
}

function fitCorridors(frame) {
  const fp = project(frame);
  const aves = AVENUES.map((a) => gap(fp, "u", a.u, EDGE.v[0], EDGE.v[1]));
  const sts = STREETS.map((s) => gap(fp, "v", s.v, EDGE.u[0], EDGE.u[1]));
  return { fp, aves, sts, score: [...aves, ...sts].reduce((t, g) => t + g.width, 0) };
}

// ---- 1. The grid angle
let best = null;
for (let deg = ANGLE_GUESS - 1.5; deg <= ANGLE_GUESS + 1.5001; deg += 0.05) {
  const fit = fitCorridors(frameAt(deg));
  if (!best || fit.score > best.fit.score) best = { deg, fit };
}
const frame = frameAt(Math.round(best.deg * 100) / 100);
const fit = fitCorridors(frame);
console.log(`grid angle ${frame.deg} deg (gap sum ${fit.score.toFixed(1)} m)`);

// ---- 2. Roads from the gaps: curb line one sidewalk inside each building line
function lay(def, g) {
  let road = g.width - 2 * def.sidewalk;
  // keep 0.3 m between the curb and the closest facade on each side
  const squeeze = Math.max(0, g.nearL + 0.3 - (g.center - road / 2), g.center + road / 2 - (g.nearR - 0.3));
  road -= 2 * squeeze;
  def = { ...def, sidewalk: r1((g.width - road) / 2) };
  road = g.width - 2 * def.sidewalk;
  const fixed = def.strips.reduce((t, s) => t + (s.w || 0), 0);
  const flex = def.strips.filter((s) => !s.w).length;
  const share = (road - fixed) / flex;
  let at = g.center - road / 2;
  const strips = def.strips.map((s) => {
    const w = s.w || share;
    const out = { ...s, w: r1(w), from: at, to: at + w, mid: at + w / 2 };
    at += w;
    return out;
  });
  return { ...def, at: g.center, road, half: road / 2, row: g.width, strips, flexLane: share, intruders: g.intruders };
}
const aves = AVENUES.map((a, i) => lay(a, fit.aves[i]));
const sts = STREETS.map((s, i) => lay(s, fit.sts[i]));
for (const s of [...aves, ...sts]) {
  console.log(`${s.name.padEnd(10)} center ${s.at.toFixed(1)}  building gap ${s.row.toFixed(1)}  road ${s.road.toFixed(1)}  sidewalks ${s.sidewalk}  shared lane width ${s.flexLane.toFixed(2)}  intruders ${s.intruders}`);
}

const W = (u, v) => rp(frame.toXZ([u, v]));
const [U0, U1] = EDGE.u, [V0, V1] = EDGE.v;

// ---- 3. Streets and lanes
const streets = [], lanes = [];
function addStreet(s, kind) {
  const ave = kind === "avenue";
  const a = ave ? [s.at, V0] : [U0, s.at];
  const b = ave ? [s.at, V1] : [U1, s.at];
  const rec = { id: s.id, name: s.name, kind, a: W(...a), b: W(...b), width: r1(s.road), sidewalk: s.sidewalk, lanes: [], strips: [] };
  let n = 0;
  for (const st of s.strips) {
    // strip offsets are signed meters from the center line, toward +u (avenues) or +v (streets)
    rec.strips.push({ kind: st.kind, from: r1(st.from - s.at), to: r1(st.to - s.at), dir: st.dir || 0, ...(st.protected ? { protected: true } : {}) });
    if (!["car", "bus", "bike"].includes(st.kind)) continue;
    const p0 = ave ? [st.mid, V0] : [U0, st.mid];
    const p1 = ave ? [st.mid, V1] : [U1, st.mid];
    const pts = st.dir > 0 ? [p0, p1] : [p1, p0];
    const id = `${s.id}-${st.kind}${n++}`;
    lanes.push({ id, street: s.id, kind: st.kind, dir: st.dir, points: pts.map((p) => W(...p)), length: r1(ave ? V1 - V0 : U1 - U0), phase: ave ? "A" : "S", offset: r1(st.mid - s.at), width: st.w });
    rec.lanes.push(id);
  }
  streets.push(rec);
}
aves.forEach((a) => addStreet(a, "avenue"));
sts.forEach((s) => addStreet(s, "street"));

// ---- Intersections, crosswalks and stop lines
const intersections = [], crosswalks = [], stopLines = [];
for (const a of aves) {
  for (const s of sts) {
    const id = `${a.id}-${s.id}`;
    const [x, z] = W(a.at, s.at);
    intersections.push({ id, x, z, streets: [a.id, s.id] });
    // e and w legs cross the cross street (walked with the avenue cars, "A");
    // n and s legs cross the avenue (walked with the street cars, "S")
    const legs = [
      { leg: "e", street: s.id, walkWith: "A", u: a.at + a.half + CROSSWALK_GAP + CROSSWALK_W / 2, ends: [[0, s.at - s.half], [0, s.at + s.half]] },
      { leg: "w", street: s.id, walkWith: "A", u: a.at - a.half - CROSSWALK_GAP - CROSSWALK_W / 2, ends: [[0, s.at - s.half], [0, s.at + s.half]] },
      { leg: "n", street: a.id, walkWith: "S", v: s.at + s.half + CROSSWALK_GAP + CROSSWALK_W / 2, ends: [[a.at - a.half, 0], [a.at + a.half, 0]] },
      { leg: "s", street: a.id, walkWith: "S", v: s.at - s.half - CROSSWALK_GAP - CROSSWALK_W / 2, ends: [[a.at - a.half, 0], [a.at + a.half, 0]] },
    ];
    for (const L of legs) {
      const ends = L.ends.map(([u, v]) => (L.u !== undefined ? [L.u, v] : [u, L.v]));
      crosswalks.push({ id: `cw-${id}-${L.leg}`, intersection: id, street: L.street, a: W(...ends[0]), b: W(...ends[1]), width: CROSSWALK_W, walkWith: L.walkWith, leg: L.leg });
    }
    // one stop line per lane that drives into this intersection, 2 m before the near zebra
    for (const lane of lanes) {
      const onAve = lane.street === a.id, onSt = lane.street === s.id;
      if (!onAve && !onSt) continue;
      const road = onAve ? a : s, cross = onAve ? s : a;
      const base = onAve ? V0 : U0;
      const span = onAve ? V1 - V0 : U1 - U0;
      // the near zebra edge, measured along the street from its a end
      const near = lane.dir > 0 ? cross.at - cross.half - CROSSWALK_GAP - CROSSWALK_W : cross.at + cross.half + CROSSWALK_GAP + CROSSWALK_W;
      const along = near - base; // meters from the a end
      const sLane = lane.dir > 0 ? along - STOP_BEFORE : span - along - STOP_BEFORE;
      const off = road.at + lane.offset;
      const pt = onAve ? W(off, base + (lane.dir > 0 ? sLane : span - sLane)) : W(base + (lane.dir > 0 ? sLane : span - sLane), off);
      stopLines.push({ id: `stop-${id}-${lane.id}`, lane: lane.id, intersection: id, s: r1(sLane), x: pt[0], z: pt[1], phase: lane.phase });
    }
  }
}

// ---- Blocks and sidewalks: the grid cells between the roads, cut at the district edges
const uCuts = [U0, ...aves.flatMap((a) => [a.at - a.half, a.at + a.half]), U1]; // curb lines
const vCuts = [V0, ...sts.flatMap((s) => [s.at - s.half, s.at + s.half]), V1];
const rect = (u0, u1, v0, v1) => [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)];
const blocks = [], sidewalks = [];
const fpAll = project(frame);
const inside = (u, v, [u0, u1, v0, v1]) => u >= u0 && u <= u1 && v >= v0 && v <= v1;
let footprintsInBlocks = 0;
for (let i = 0; i < uCuts.length; i += 2) {
  for (let j = 0; j < vCuts.length; j += 2) {
    const cu0 = uCuts[i], cu1 = uCuts[i + 1], cv0 = vCuts[j], cv1 = vCuts[j + 1];
    // sides that face a road (the district edge has no sidewalk)
    const west = i > 0 ? aves[i / 2 - 1] : null, east = i + 2 < uCuts.length ? aves[i / 2] : null;
    const south = j > 0 ? sts[j / 2 - 1] : null, north = j + 2 < vCuts.length ? sts[j / 2] : null;
    const bu0 = west ? cu0 + west.sidewalk : cu0, bu1 = east ? cu1 - east.sidewalk : cu1;
    const bv0 = south ? cv0 + south.sidewalk : cv0, bv1 = north ? cv1 - north.sidewalk : cv1;
    const id = `blk-${i / 2}-${j / 2}`;
    // footprints whose middle is inside the curbs of this block
    const list = [];
    for (const f of fpAll) {
      const n = f.uv.length - 1;
      let cu = 0, cv = 0;
      for (let k = 0; k < n; k++) { cu += f.uv[k][0]; cv += f.uv[k][1]; }
      if (!inside(cu / n, cv / n, [cu0, cu1, cv0, cv1])) continue;
      list.push({ pts: f.b.pts.map(rp), h: r1(f.b.h), base: r1(f.b.base || 0) });
    }
    footprintsInBlocks += list.length;
    blocks.push({ id, polygon: rect(bu0, bu1, bv0, bv1), buildings: list });
    // curb sides, each running counterclockwise around the block, with the street it faces
    const sides = [];
    if (south) sides.push({ street: south.id, a: W(cu0, cv0), b: W(cu1, cv0) });
    if (east) sides.push({ street: east.id, a: W(cu1, cv0), b: W(cu1, cv1) });
    if (north) sides.push({ street: north.id, a: W(cu1, cv1), b: W(cu0, cv1) });
    if (west) sides.push({ street: west.id, a: W(cu0, cv1), b: W(cu0, cv0) });
    sidewalks.push({ id: `sw-${i / 2}-${j / 2}`, block: id, polygon: rect(cu0, cu1, cv0, cv1), inner: rect(bu0, bu1, bv0, bv1), sides });
  }
}

// ---- Check: footprints that reach into a roadway (curb to curb), and into a sidewalk
function polyHitsRect(uv, [u0, u1, v0, v1]) {
  // a footprint vertex inside the rectangle, a rectangle corner inside the footprint, or edges crossing
  if (uv.some(([u, v]) => u > u0 && u < u1 && v > v0 && v < v1)) return true;
  const pip = (u, v) => {
    let c = false;
    for (let i = 0, j = uv.length - 1; i < uv.length; j = i++) {
      if ((uv[i][1] > v) !== (uv[j][1] > v) && u < ((uv[j][0] - uv[i][0]) * (v - uv[i][1])) / (uv[j][1] - uv[i][1]) + uv[i][0]) c = !c;
    }
    return c;
  };
  if ([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].some(([u, v]) => pip(u, v))) return true;
  for (let i = 1; i < uv.length; i++) {
    const [pu, pv] = uv[i - 1], [qu, qv] = uv[i];
    // the edge enters the box if it crosses one of its sides (clip test by parameter range)
    let t0 = 0, t1 = 1;
    const du = qu - pu, dv = qv - pv;
    const clip = (p, q) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    };
    if (clip(-du, pu - u0) && clip(du, u1 - pu) && clip(-dv, pv - v0) && clip(dv, v1 - pv) && t1 - t0 > 1e-6) return true;
  }
  return false;
}
const roadRects = [
  ...aves.map((a) => [a.at - a.half, a.at + a.half, V0, V1]),
  ...sts.map((s) => [U0, U1, s.at - s.half, s.at + s.half]),
];
const sideRects = [
  ...aves.flatMap((a) => [[a.at - a.half - a.sidewalk, a.at - a.half, V0, V1], [a.at + a.half, a.at + a.half + a.sidewalk, V0, V1]]),
  ...sts.flatMap((s) => [[U0, U1, s.at - s.half - s.sidewalk, s.at - s.half], [U0, U1, s.at + s.half, s.at + s.half + s.sidewalk]]),
];
const inDistrict = fpAll.filter((f) => f.u1 > U0 && f.u0 < U1 && f.v1 > V0 && f.v0 < V1);
const onRoad = inDistrict.filter((f) => roadRects.some((r) => polyHitsRect(f.uv, r)));
const onWalk = inDistrict.filter((f) => sideRects.some((r) => polyHitsRect(f.uv, r)));
console.log(`footprints in the district ${inDistrict.length}; touching a roadway ${onRoad.length}; touching a sidewalk ${onWalk.length}`);
for (const f of onRoad) console.log(`  on road: area ${f.area.toFixed(1)} m2, h ${f.b.h}, u ${f.u0.toFixed(1)}..${f.u1.toFixed(1)}, v ${f.v0.toFixed(1)}..${f.v1.toFixed(1)}`);

// ---- Write
const origin = W(0, 0);
const layout = {
  note: "Made by scripts/build-district.mjs from buildings.json. Meters, +x east, +z south. width = roadway curb to curb; sidewalk = sidewalk width each side. strips: roadway parts, offsets from the center line toward +u (avenues: east) or +v (streets: north). sidewalks: polygon = curb outline of the block, inner = building line (the walkway is between them), sides = curb edges with the street they face.",
  frame: { origin, angleDeg: frame.deg, avenueDir: frame.A.map((n) => Math.round(n * 1e4) / 1e4), streetDir: frame.S.map((n) => Math.round(n * 1e4) / 1e4) },
  bounds: rect(U0, U1, V0, V1),
  center: W((U0 + U1) / 2, (V0 + V1) / 2),
  streets, lanes, intersections, crosswalks, stopLines, sidewalks, blocks,
};
const text = JSON.stringify(layout);
fs.writeFileSync(OUT, text);
console.log(`streets ${streets.length}, lanes ${lanes.length}, intersections ${intersections.length}, crosswalks ${crosswalks.length}, stop lines ${stopLines.length}, blocks ${blocks.length}, footprints in blocks ${footprintsInBlocks}`);
console.log(`center ${layout.center}, half diagonal ${(Math.hypot(U1 - U0, V1 - V0) / 2).toFixed(0)} m, ${(text.length / 1024).toFixed(0)} KB -> ${OUT.pathname}`);
