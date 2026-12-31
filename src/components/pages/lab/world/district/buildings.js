// Buildings and rooftops (Agent 5): fire escapes, water towers, AC units, storefronts, rooftop
// bars and roof gardens, and the way up to them (stairs and an elevator for every usable roof).
//
// city.js already draws every building (walls, flat roof, window grid). This file only adds
// detail on top of those buildings, from the same footprints in district.json:
//   - usable roofs: about a dozen flat low-rise roofs, each with a railing all around (barriers),
//     a bulkhead with stairs and an elevator, and walkable roof nodes in the nav graph.
//     Two are rooftop bars (tables, umbrellas, a counter, string lights, people), three are gardens.
//   - facades: fire escapes on walk-ups, storefront bands (awning, sign, shop window) at street level
//   - other roofs: water towers on about a third, AC units and vents on most
//
// The plan (where everything goes) is plain data made once from the layout, so contribute()
// (nav, barriers, lights) and build() (meshes) always agree. Everything is drawn with 7 meshes:
// boxes, cylinders, cones, balls, people, bulbs and signs, all instanced or merged.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SIDEWALK_Y, segmentsCross } from "./shared.js";
import { mulberry32, pointInPolygon } from "../geo.js";

// ---- Sizes (meters)
const CELL = 4.5; // roof grid spacing: roof nodes sit on the grid corners, furniture in the cells
const RAIL_H = 1.1; // railing height
const EDGE_CLEAR = 1.2; // roof nodes keep this far from the roof edge (the railing)
const PERSON_H = 1.75; // real scale at street level

// Invented shop names only (no real brands): name, sign color, letter color, style
const SHOPS = [
  ["Ninth Ave Laundromat", "#2d6fb7", "#ffffff"], ["Marisol Bakery", "#f3e3c3", "#8a3b1c"],
  ["Chelsea Keys & Hardware", "#c9302c", "#fff4d6"], ["Golden Lantern Noodles", "#1f1f1f", "#ffc43d", "neon"],
  ["Pratt & Sons Deli", "#2f6b3a", "#fbeec1"], ["Hudson Bend Cleaners", "#e8eef4", "#1d4f91"],
  ["Blue Heron Books", "#173a5e", "#e9d8a6"], ["22nd Street Pharmacy", "#ffffff", "#c8102e"],
  ["Luz Flowers", "#f6d6e0", "#7b2a52"], ["Kestrel Coffee", "#3b2a20", "#f2c28b"],
  ["Odessa Shoe Repair", "#d9c7a0", "#3a2a18"], ["Tavern on Twenty", "#111111", "#ff5a4e", "neon"],
  ["Mott Wine & Spirits", "#5a1a2a", "#f3d9a4"], ["Little Tbilisi Grill", "#e6b33c", "#3a1d0c"],
  ["Copper Pot Diner", "#101418", "#3ee0ff", "neon"], ["West Side Optical", "#f4f4f4", "#222222"],
  ["Nori House", "#0f0f0f", "#ff6ad5", "neon"], ["Ferro Pizza", "#1d5e2a", "#ffffff"],
  ["Sal's Barber Shop", "#ffffff", "#b3122e"], ["Paloma Taqueria", "#f05a28", "#fff3c4"],
  ["The Iron Kettle", "#2a2a2a", "#ffb347", "neon"], ["Ruby Nails & Spa", "#fbe1ea", "#b0103a"],
  ["Sunrise Deli & Grocery", "#ffd23f", "#b21f1f"], ["Halyard Records", "#121212", "#7dff6a", "neon"],
  ["Juniper Yoga", "#dfe9d8", "#2f5b3a"], ["Eighth Ave Tailors", "#2b2d42", "#edf2f4"],
  ["Maple & Rye", "#6b3e1f", "#fde8c8"], ["Lucky Seven Laundry", "#0c3d6b", "#ffe066"],
];
const AWNINGS = ["#1d3f6e", "#8c1d24", "#2d5e3a", "#3a3a3a", "#c0632a", "#5b2a6e", "#b08a3e", "#1c6b6b"];
const UMBRELLAS = ["#f4efe4", "#2d5e3a", "#8c1d24", "#1d3f6e"];
const SHIRTS = ["#e8e4dc", "#22313f", "#b83b3b", "#3d6b8f", "#d9a441", "#4f7d4f", "#7a4a8c", "#202020", "#c46d8f", "#f0f0f0"];
const PANTS = ["#26303d", "#3b3b3b", "#5a4a3a", "#1d2633", "#6b6b6b", "#2f3e2f"];
const SKIN = ["#e8c4a4", "#c99a72", "#8d5f3c", "#5e3b24", "#f1d3b8", "#a87650"];
const IRON = "#24262a";

// ---- Small 2D helpers ([x, z] points)
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
function ringArea(r) {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
function edgeDist(p, ring) {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, segDist(p, ring[i], ring[(i + 1) % ring.length]));
  return d;
}
function centroid(ring) {
  let x = 0, z = 0;
  for (const p of ring) { x += p[0]; z += p[1]; }
  return [x / ring.length, z / ring.length];
}
// An open ring without the repeated last point, tiny edges or straight-through corners
function cleanRing(pts) {
  let r = pts.slice();
  if (r.length > 1 && dist(r[0], r[r.length - 1]) < 0.01) r.pop();
  for (let pass = 0; pass < 3; pass++) {
    const out = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[(i - 1 + r.length) % r.length], c = r[i], n = r[(i + 1) % r.length];
      const cross = (c[0] - p[0]) * (n[1] - c[1]) - (c[1] - p[1]) * (n[0] - c[0]);
      if (dist(p, c) < 0.4 || Math.abs(cross) < 0.05 * dist(p, c) * dist(c, n)) continue;
      out.push(c);
    }
    if (out.length < 3) break;
    r = out;
  }
  return r;
}
// The unit direction and outward normal of the edge a -> b of a ring
function edgeFrame(ring, a, b) {
  const L = dist(a, b), t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  let n = [t[1], -t[0]];
  const m = [(a[0] + b[0]) / 2 + n[0] * 0.3, (a[1] + b[1]) / 2 + n[1] * 0.3];
  if (pointInPolygon(m[0], m[1], ring)) n = [-n[0], -n[1]];
  return { t, n, L };
}
// Angles for instances: yawOf(t) turns a box's local x toward t; faceYaw(d) turns local z toward d
const yawOf = (t) => Math.atan2(-t[1], t[0]);
const faceYaw = (d) => Math.atan2(d[0], d[1]);

// ---- The plan: everything this file places, as plain data (made once per layout)
const plans = new WeakMap();
function getPlan(layout) {
  if (!plans.has(layout)) plans.set(layout, makePlan(layout));
  return plans.get(layout);
}

function makePlan(layout) {
  const rand = mulberry32(5005); // our own seed, so the other files' random draws do not move things
  const S = layout.frame.streetDir, A = layout.frame.avenueDir;
  const toU = (p) => p[0] * S[0] + p[1] * S[1], toV = (p) => p[0] * A[0] + p[1] * A[1];
  const fromUV = (u, v) => [u * S[0] + v * A[0], u * S[1] + v * A[1]];
  const yawS = yawOf(S);
  const sidewalkOf = new Map((layout.streets || []).map((s) => [s.id, s.sidewalk || 4]));

  // Every building, with its street-facing edges (parallel to a curb, one sidewalk width away)
  const all = [];
  let gi = 0;
  for (const block of layout.blocks || []) {
    const sides = (layout.sidewalks || []).filter((s) => s.block === block.id).flatMap((s) => s.sides || []);
    for (const b of block.buildings) {
      const index = gi++;
      const ring = cleanRing(b.pts);
      if (ring.length < 3) continue;
      const front = [];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], c = ring[(i + 1) % ring.length];
        const f = edgeFrame(ring, a, c);
        if (f.L < 3) continue;
        const m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        for (const s of sides) {
          const sl = dist(s.a, s.b), sd = [(s.b[0] - s.a[0]) / sl, (s.b[1] - s.a[1]) / sl];
          const par = Math.abs(f.t[0] * sd[0] + f.t[1] * sd[1]);
          const d = segDist(m, s.a, s.b), w = sidewalkOf.get(s.street) ?? 4;
          if (par > 0.97 && Math.abs(d - w) < 1.6) { front.push({ a, b: c, ...f, street: s.street }); break; }
        }
      }
      all.push({ index, ring, h: b.h, y: (b.base || 0) + b.h, area: Math.abs(ringArea(ring)), front, c: centroid(ring) });
    }
  }

  // ---- Usable roofs: flat low-rise roofs, big and square enough for a grid of cells
  const candidates = [];
  for (const b of all) {
    if (b.h < 12 || b.h > 30 || b.area < 220 || !b.front.length) continue;
    const us = b.ring.map(toU), vs = b.ring.map(toV);
    const umin = Math.min(...us), umax = Math.max(...us), vmin = Math.min(...vs), vmax = Math.max(...vs);
    if (b.area / ((umax - umin) * (vmax - vmin)) < 0.6) continue;
    // Grid corners inside the roof, centered in its box
    const u0 = umin + ((umax - umin) % CELL) / 2, v0 = vmin + ((vmax - vmin) % CELL) / 2;
    const grid = new Map();
    for (let i = 0; u0 + i * CELL <= umax; i++) {
      for (let j = 0; v0 + j * CELL <= vmax; j++) {
        const p = fromUV(u0 + i * CELL, v0 + j * CELL);
        if (pointInPolygon(p[0], p[1], b.ring) && edgeDist(p, b.ring) >= EDGE_CLEAR) grid.set(`${i},${j}`, { i, j, p });
      }
    }
    // Cells: all four corners on the roof
    const cells = [];
    for (const g of grid.values()) {
      if (grid.has(`${g.i + 1},${g.j}`) && grid.has(`${g.i},${g.j + 1}`) && grid.has(`${g.i + 1},${g.j + 1}`)) {
        cells.push({ i: g.i, j: g.j, p: fromUV(u0 + (g.i + 0.5) * CELL, v0 + (g.j + 0.5) * CELL) });
      }
    }
    if (cells.length >= 3) candidates.push({ b, grid, cells });
  }
  // Spread out: biggest first, at least 35 m apart, at most 12
  candidates.sort((p, q) => q.cells.length - p.cells.length);
  const chosen = [];
  for (const c of candidates) {
    if (chosen.length < 12 && chosen.every((o) => dist(o.b.c, c.b.c) > 35)) chosen.push(c);
  }
  // Two bars far apart (big roofs), then three gardens, the rest plain
  const bars = [];
  for (const c of chosen) {
    if (bars.length < 2 && c.cells.length >= 8 && bars.every((o) => dist(o.b.c, c.b.c) > 120)) bars.push(c);
  }
  let gardens = 0;
  for (const c of chosen) {
    c.type = bars.includes(c) ? "bar" : gardens < 3 && c.cells.length >= 4 ? "garden" : "plain";
    if (c.type === "garden") gardens++;
  }
  const roofs = chosen.map((c, k) => planRoof(c, k, rand, S, A, yawS));
  const roofSet = new Set(roofs.map((r) => r.building.index));

  // ---- Storefronts along the street-facing walls (about three in four get one)
  const shops = [];
  for (const b of all) {
    for (const f of b.front) {
      if (f.L < 4 || rand() > (f.street.endsWith("av") ? 0.85 : 0.3)) continue; // avenues are mostly shops
      const n = Math.max(1, Math.round(f.L / 7.5));
      for (let k = 0; k < n; k++) {
        const w = f.L / n, s = (k + 0.5) * w;
        shops.push({
          x: f.a[0] + f.t[0] * s, z: f.a[1] + f.t[1] * s, t: f.t, n: f.n, w,
          sign: Math.floor(rand() * SHOPS.length),
          awning: rand() < 0.65 ? AWNINGS[Math.floor(rand() * AWNINGS.length)] : null,
          win: Math.floor(rand() * 4),
        });
      }
    }
  }

  // ---- Fire escapes: on the street side of many walk-ups
  const escapes = [];
  for (const b of all) {
    if (b.h < 11 || b.h > 28 || rand() > 0.55) continue;
    const f = b.front.filter((e) => e.L >= 6).sort((p, q) => q.L - p.L)[0];
    if (!f) continue;
    const width = Math.min(f.L - 1.5, 3.8 + rand() * 2.4);
    const s0 = f.L / 2 + (rand() - 0.5) * (f.L - width - 1);
    escapes.push({ a: f.a, t: f.t, n: f.n, s0, width, top: b.y });
  }

  // ---- Water towers (about a third of the other roofs), AC units and vents
  const towers = [], acs = [];
  for (const b of all) {
    if (roofSet.has(b.index) || b.area < 80) continue;
    const spots = [];
    for (let k = 0; k < 40 && spots.length < 6; k++) {
      const p = [b.c[0] + (rand() - 0.5) * 30, b.c[1] + (rand() - 0.5) * 30];
      if (pointInPolygon(p[0], p[1], b.ring)) spots.push([p, edgeDist(p, b.ring)]);
    }
    if (b.h >= 14 && b.h <= 40 && b.area >= 150 && rand() < 0.36) {
      const spot = spots.find((s) => s[1] > 3.2);
      if (spot) {
        towers.push({ x: spot[0][0], z: spot[0][1], y: b.y, r: 2 + rand() * 0.8, legs: 3.5 + rand() * 1.5, yaw: yawS });
        spot[1] = 0; // taken
      }
    }
    for (const [p, d] of spots) {
      if (d < 1.2 || rand() < 0.35) continue;
      acs.push({ x: p[0], z: p[1], y: b.y, kind: rand() < 0.7 ? "ac" : "vent", yaw: yawS + (rand() < 0.5 ? 0 : Math.PI / 2) });
    }
  }

  // ---- A few lit windows on street walls (glow spots for the lighting file)
  const windows = [];
  for (const b of all) {
    if (!b.front.length || rand() > 0.12) continue;
    const f = b.front[0], fl = 1 + Math.floor(rand() * Math.max(1, b.h / 3.3 - 2));
    const s = (0.2 + rand() * 0.6) * f.L;
    windows.push({ x: f.a[0] + f.t[0] * s + f.n[0] * 0.3, y: SIDEWALK_Y + fl * 3.3 + 1.5, z: f.a[1] + f.t[1] * s + f.n[1] * 0.3 });
  }

  return { roofs, shops, escapes, towers, acs, windows, yawS };
}

// One usable roof: its bulkhead, nodes, walk edges, railing, furniture and people
function planRoof(c, k, rand, S, A, yawS) {
  const b = c.b, y = b.y;
  const door = b.front.slice().sort((p, q) => q.L - p.L)[0];
  const doorMid = [(door.a[0] + door.b[0]) / 2, (door.a[1] + door.b[1]) / 2];
  // The bulkhead goes in the cell farthest from the street door (the back of the roof)
  const cells = c.cells.slice().sort((p, q) => dist(q.p, doorMid) - dist(p.p, doorMid));
  const bulk = cells[0];
  // Its doors face the roof's middle along one grid axis
  const toMid = [b.c[0] - bulk.p[0], b.c[1] - bulk.p[1]];
  const ds = toMid[0] * S[0] + toMid[1] * S[1], da = toMid[0] * A[0] + toMid[1] * A[1];
  const axis = Math.abs(ds) > Math.abs(da) ? [S, Math.sign(ds || 1)] : [A, Math.sign(da || 1)];
  const f = [axis[0][0] * axis[1], axis[0][1] * axis[1]], side = [-f[1], f[0]];
  const BW = 3.4, BD = 3.0, BH = 3.0; // bulkhead width (along the door face), depth, height
  const bulkhead = { x: bulk.p[0], z: bulk.p[1], f, side, w: BW, d: BD, h: BH };
  const corner = (sw, sd) => [bulk.p[0] + side[0] * sw + f[0] * sd, bulk.p[1] + side[1] * sw + f[1] * sd];
  const bulkWalls = [[corner(-BW / 2, -BD / 2), corner(BW / 2, -BD / 2)], [corner(BW / 2, -BD / 2), corner(BW / 2, BD / 2)],
    [corner(BW / 2, BD / 2), corner(-BW / 2, BD / 2)], [corner(-BW / 2, BD / 2), corner(-BW / 2, -BD / 2)]];

  // Railing on every roof edge; nothing may cross it or the bulkhead walls
  const rails = b.ring.map((p, i) => [p, b.ring[(i + 1) % b.ring.length]]);
  const walls = rails.concat(bulkWalls);
  const clear = (p, q) => walls.every(([wa, wb]) => !segmentsCross(p, q, wa, wb));

  // Roof nodes: the stair landing (0), the elevator landing (1), then the grid corners, joined
  // along the grid only (no diagonals, so the cells stay free for furniture)
  const pts = [...c.grid.values()];
  const nodes = [{ p: corner(-0.85, BD / 2 + 0.55), kind: "stairs" }, { p: corner(0.85, BD / 2 + 0.55), kind: "elevator" },
    ...pts.map((g) => ({ p: g.p, kind: "roof" }))];
  const key = new Map(pts.map((g, n) => [`${g.i},${g.j}`, n + 2]));
  const edges = [[0, 1]];
  pts.forEach((g, n) => {
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const m = key.get(`${g.i + di},${g.j + dj}`);
      if (m !== undefined && clear(g.p, nodes[m].p)) edges.push([n + 2, m]);
    }
  });
  for (const land of [0, 1]) {
    pts.forEach((g, n) => { if (dist(g.p, nodes[land].p) < CELL * 0.95 && clear(g.p, nodes[land].p)) edges.push([land, n + 2]); });
  }
  // Keep only what the elevator landing can reach
  const reach = new Set([1]), queue = [1];
  while (queue.length) {
    const cur = queue.pop();
    for (const [p, q] of edges) {
      const o = p === cur ? q : q === cur ? p : -1;
      if (o >= 0 && !reach.has(o)) { reach.add(o); queue.push(o); }
    }
  }

  // ---- Furniture in the cells
  const items = [], strings = [], people = [];
  const free = cells.slice(1);
  const person = (x, z, face, seated) => people.push({ x, z, y, yaw: face, seated, c: 1 + Math.floor(rand() * 1e6) });
  if (c.type === "bar") {
    // Counter in the cell next to the bulkhead, people standing at it
    free.sort((p, q) => dist(p.p, bulk.p) - dist(q.p, bulk.p));
    const counter = free.shift();
    // Only the cells near the counter are the bar; a big roof keeps its far end plain
    for (const cell of free.splice(14)) if (rand() < 0.3) items.push({ type: "ac", x: cell.p[0], z: cell.p[1] });
    const away = [(counter.p[0] - bulk.p[0]) / dist(counter.p, bulk.p), (counter.p[1] - bulk.p[1]) / dist(counter.p, bulk.p)];
    items.push({ type: "deck", x: counter.p[0], z: counter.p[1] });
    items.push({ type: "counter", x: counter.p[0], z: counter.p[1], yaw: yawOf([-away[1], away[0]]) });
    for (let s = -1.2; s <= 1.21; s += 0.8) {
      const px = counter.p[0] - away[1] * s + away[0] * 0.85, pz = counter.p[1] + away[0] * s + away[1] * 0.85;
      if (rand() < 0.75) person(px, pz, faceYaw([-away[0], -away[1]]), false);
    }
    // String light poles (in planters) in the four outermost cells, by u + v and u - v
    const scores = [(p) => p[0] * (S[0] + A[0]) + p[1] * (S[1] + A[1]), (p) => p[0] * (S[0] - A[0]) + p[1] * (S[1] - A[1])];
    const poles = [];
    for (const sc of scores) {
      for (const sign of [1, -1]) {
        const cell = free.slice().sort((p, q) => sign * (sc(q.p) - sc(p.p))).find((x) => !poles.includes(x));
        if (cell) poles.push(cell);
      }
    }
    const loop = [poles[0], poles[2], poles[1], poles[3]].filter(Boolean); // around the roof
    for (const pc of loop) items.push({ type: "pole", x: pc.p[0], z: pc.p[1] }, { type: "planter", x: pc.p[0], z: pc.p[1], big: true });
    const at = (cell) => [cell.p[0], y + 3.2, cell.p[1]];
    if (loop.length > 1) for (let i = 0; i < loop.length; i++) strings.push({ a: at(loop[i]), b: at(loop[(i + 1) % loop.length]) });
    if (loop.length === 4) strings.push({ a: at(loop[0]), b: at(loop[2]) }, { a: at(loop[1]), b: at(loop[3]) });
    // Tables everywhere else: some with an umbrella, chairs around, people on most chairs
    for (const cell of free) {
      items.push({ type: "deck", x: cell.p[0], z: cell.p[1] });
      if (loop.includes(cell)) continue;
      items.push({ type: "table", x: cell.p[0], z: cell.p[1] });
      if (rand() < 0.6) items.push({ type: "umbrella", x: cell.p[0], z: cell.p[1], color: UMBRELLAS[Math.floor(rand() * 4)] });
      const turn = rand() * Math.PI, chairs = 2 + Math.floor(rand() * 3);
      for (let s = 0; s < chairs; s++) {
        const a = turn + (s / chairs) * Math.PI * 2, d = [-Math.cos(a), -Math.sin(a)]; // d: toward the table
        const cx = cell.p[0] - d[0] * 0.85, cz = cell.p[1] - d[1] * 0.85;
        items.push({ type: "chair", x: cx, z: cz, face: d });
        if (rand() < 0.7) person(cx, cz, faceYaw(d), true);
      }
      if (rand() < 0.3) person(cell.p[0] + S[0] * 1.6, cell.p[1] + S[1] * 1.6, rand() * 6.28, false);
    }
  } else if (c.type === "garden") {
    // Gravel, planter boxes with shrubs, small trees, benches, a few visitors
    for (const cell of free) {
      const r = rand(), yaw = yawS + (rand() < 0.5 ? 0 : Math.PI / 2);
      items.push({ type: "gravel", x: cell.p[0], z: cell.p[1] });
      if (r < 0.35) {
        items.push({ type: "planter", x: cell.p[0], z: cell.p[1], big: true }, { type: "tree", x: cell.p[0], z: cell.p[1], s: 0.8 + rand() * 0.5 });
      } else if (r < 0.7) {
        const o = [Math.sin(yaw) * 1.1, Math.cos(yaw) * 1.1]; // across the planters
        items.push({ type: "planter", x: cell.p[0] + o[0], z: cell.p[1] + o[1], yaw }, { type: "planter", x: cell.p[0] - o[0], z: cell.p[1] - o[1], yaw });
      } else {
        items.push({ type: "bench", x: cell.p[0], z: cell.p[1], yaw });
        if (rand() < 0.6) person(cell.p[0], cell.p[1], yaw, true);
      }
    }
  } else {
    // Plain roof: AC units, sometimes somebody up there
    for (const cell of free) {
      if (rand() < 0.4) items.push({ type: "ac", x: cell.p[0], z: cell.p[1] });
      else if (rand() < 0.15) person(cell.p[0], cell.p[1], rand() * 6.28, false);
    }
  }

  // The rooftop bar node: the reachable roof node nearest the counter
  let barNode = -1;
  const counter = items.find((it) => it.type === "counter");
  if (counter) {
    let bestD = Infinity;
    for (const n of reach) {
      const d = dist(nodes[n].p, [counter.x, counter.z]);
      if (nodes[n].kind === "roof" && d < bestD) { bestD = d; barNode = n; }
    }
  }

  return {
    id: `roof-${k}`, type: c.type, level: 1 + b.index, y, h: b.h, building: b, rails, bulkWalls, bulkhead,
    // possible street doors, the longest street wall first (contribute picks the one nearest a sidewalk node)
    doors: [door, ...b.front.filter((e) => e !== door)].map((e) => {
      const m = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
      return { x: m[0] + e.n[0] * 0.6, z: m[1] + e.n[1] * 0.6, n: e.n, lobby: [m[0] - e.n[0] * 2.5, m[1] - e.n[1] * 2.5] };
    }),
    nodes, edges: edges.filter(([p, q]) => reach.has(p) && reach.has(q)), reach, barNode, items, strings, people,
  };
}

// Points along a sagging string light (it dips 0.45 m in the middle)
function stringPoints(s, step) {
  const L = Math.hypot(s.b[0] - s.a[0], s.b[2] - s.a[2]), n = Math.max(2, Math.round(L / step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] - 0.45 * 4 * t * (1 - t), s.a[2] + (s.b[2] - s.a[2]) * t]);
  }
  return out;
}

// ---- contribute: roof access in the nav graph, railings as barriers, lights in the registry
export function contribute(ctx) {
  if (!ctx.layout) return;
  const plan = getPlan(ctx.layout);
  const nav = ctx.nav;
  for (const roof of plan.roofs) {
    // Street door (flush with the sidewalk, no step) on the wall nearest a sidewalk node, the lobby behind it
    let pick = roof.doors[0], sw = -1, best = 12;
    for (const d of roof.doors) {
      const n = nav.nearest(d.x, d.z, { level: 0, kinds: ["sidewalk", "corner"] });
      const far = n < 0 ? Infinity : Math.hypot(nav.nodes[n].x - d.x, nav.nodes[n].z - d.z);
      if (far < best) { best = far; pick = d; sw = n; }
    }
    if (sw < 0) {
      // no street network here (yet): a sidewalk spot of our own in front of the door
      sw = nav.addNode({ x: pick.x + pick.n[0] * 1.5, y: SIDEWALK_Y, z: pick.z + pick.n[1] * 1.5, kind: "sidewalk", level: 0 });
    }
    const door = nav.addNode({ x: pick.x, y: SIDEWALK_Y, z: pick.z, kind: "door", level: 0, tag: `door:${roof.id}` });
    nav.addEdge(sw, door, { kind: "door", accessible: true });
    const lobby = nav.addNode({ x: pick.lobby[0], y: SIDEWALK_Y, z: pick.lobby[1], kind: "door", level: 0, tag: `lobby:${roof.id}` });
    nav.addEdge(door, lobby, { kind: "door", accessible: true });
    // Roof nodes (the stair landing, the elevator landing, then the grid), on the roof's own level
    const ids = new Map();
    for (const n of roof.reach) {
      const node = roof.nodes[n];
      const tag = n === roof.barNode ? "rooftop-bar" : node.kind === "roof" ? roof.id : `${node.kind}:${roof.id}`;
      ids.set(n, nav.addNode({ x: node.p[0], y: roof.y, z: node.p[1], kind: node.kind, level: roof.level, tag }));
    }
    // Up: stairs (not accessible, a longer climb) and the elevator (accessible, length = height)
    nav.addEdge(lobby, ids.get(0), { kind: "stairs", accessible: false, length: roof.h * 1.6 });
    nav.addEdge(lobby, ids.get(1), { kind: "elevator", accessible: true, length: roof.h });
    for (const [p, q] of roof.edges) nav.addEdge(ids.get(p), ids.get(q), { kind: "walk", accessible: true });
    // Railing all around the roof edge, and the bulkhead's walls
    for (const [a, b] of roof.rails) ctx.barriers.add({ a, b, level: roof.level, kind: "railing", height: RAIL_H });
    for (const [a, b] of roof.bulkWalls) ctx.barriers.add({ a, b, level: roof.level, kind: "wall", height: 3 });
    // String lights: a warm light every 3 m
    for (const s of roof.strings) {
      for (const p of stringPoints(s, 3)) ctx.lights.add({ kind: "string", x: p[0], y: p[1], z: p[2], color: "#ffc978", intensity: 0.6, radius: 3 });
    }
  }
  // Shop windows and signs (neon signs get a neon light in the letters' color)
  for (const s of plan.shops) {
    const [, bg, fg, style] = SHOPS[s.sign];
    // the shop window's light, tinted by the sign; neon signs add a light in the letters' color
    ctx.lights.add({ kind: "storefront", x: s.x + s.n[0] * 1.2, y: SIDEWALK_Y + 2.6, z: s.z + s.n[1] * 1.2, color: style === "neon" ? "#ffd7a0" : bg, intensity: 0.8, radius: 5 });
    if (style === "neon") ctx.lights.add({ kind: "neon", x: s.x + s.n[0] * 0.5, y: SIDEWALK_Y + 3.6, z: s.z + s.n[1] * 0.5, color: fg, intensity: 1, radius: 3 });
  }
  for (const w of plan.windows) ctx.lights.add({ kind: "window", x: w.x, y: w.y, z: w.z, color: "#ffcf8a", intensity: 0.5, radius: 0 });
}

// ---- Instancing: collect matrices and colors, then make one InstancedMesh
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);
class Batch {
  constructor() { this.m = []; this.c = []; }
  // center, size, yaw (about y), pitch (tilts local x up), roll (tilts local z down), color
  add(x, y, z, sx, sy, sz, yaw = 0, color = "#888888", pitch = 0, roll = 0) {
    _q.setFromAxisAngle(_Y, yaw);
    if (pitch) _q.multiply(_q2.setFromAxisAngle(_Z, pitch));
    if (roll) _q.multiply(_q2.setFromAxisAngle(_X, roll));
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    this.m.push(_m.clone());
    this.c.push(new THREE.Color(color));
  }
  mesh(geo, mat) {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, this.m.length));
    this.m.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, this.c[i]); });
    mesh.count = this.m.length;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

// ---- Sign atlas: 4 x 8 tiles of 512 x 128 (28 shop signs, then 4 shop window tiles)
function makeAtlas() {
  const cv = document.createElement("canvas");
  cv.width = 2048; cv.height = 1024;
  const g = cv.getContext("2d");
  SHOPS.forEach(([name, bg, fg, style], i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 128;
    g.fillStyle = bg; g.fillRect(x, y, 512, 128);
    g.strokeStyle = style === "neon" ? fg : "rgba(0,0,0,0.35)"; g.lineWidth = 6; g.strokeRect(x + 6, y + 6, 500, 116);
    g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
    const size = Math.min(64, Math.floor(880 / Math.max(8, name.length)));
    g.font = `${style === "neon" ? "italic " : ""}bold ${size}px ${i % 3 === 0 ? "Georgia, serif" : "Arial, sans-serif"}`;
    if (style === "neon") { g.shadowColor = fg; g.shadowBlur = 18; }
    g.fillText(name.toUpperCase(), x + 256, y + 66, 480);
    g.shadowBlur = 0;
  });
  // Shop windows: warm lit inside, shelves with goods, window frames
  for (let k = 0; k < 4; k++) {
    const i = 28 + k, x = (i % 4) * 512, y = Math.floor(i / 4) * 128;
    const grad = g.createLinearGradient(0, y, 0, y + 128);
    grad.addColorStop(0, ["#ffe2a8", "#fff1d0", "#ffd38a", "#e9f2ff"][k]); grad.addColorStop(1, "#7a5a3a");
    g.fillStyle = grad; g.fillRect(x, y, 512, 128);
    for (let s = 0; s < 40; s++) {
      g.fillStyle = `hsl(${(s * 47 + k * 90) % 360}, 45%, ${35 + (s % 4) * 10}%)`;
      g.fillRect(x + 10 + ((s * 61) % 490), y + 30 + (s % 3) * 30, 14, 16);
    }
    g.fillStyle = "#2a2622";
    for (let m = 0; m <= 4; m++) g.fillRect(x + m * 126, y, 8, 128);
    g.fillRect(x, y, 512, 6); g.fillRect(x, y + 122, 512, 6);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---- build: the meshes
export function build(ctx) {
  const group = new THREE.Group();
  group.name = "district-buildings";
  if (!ctx.layout) return { group, update() {} };
  const plan = getPlan(ctx.layout);
  const parts = { box: new Batch(), cyl: new Batch(), cone: new Batch(), ball: new Batch(), torso: new Batch(), bulb: new Batch() };
  const { box, cyl, cone, bulb } = parts;

  // ---- Usable roofs: railing, bulkhead, furniture, string lights, people
  for (const roof of plan.roofs) {
    const y = roof.y;
    for (const [a, b] of roof.rails) {
      const { t, n, L } = edgeFrame(roof.building.ring, a, b);
      const yaw = yawOf(t), ox = -n[0] * 0.15, oz = -n[1] * 0.15; // just inside the roof edge
      const mx = (a[0] + b[0]) / 2 + ox, mz = (a[1] + b[1]) / 2 + oz;
      box.add(mx, y + RAIL_H, mz, L, 0.06, 0.06, yaw, IRON);
      box.add(mx, y + RAIL_H * 0.5, mz, L, 0.04, 0.04, yaw, IRON);
      const posts = Math.max(1, Math.round(L / 1.6));
      for (let i = 0; i <= posts; i++) {
        const s = i / posts;
        box.add(a[0] + (b[0] - a[0]) * s + ox, y + RAIL_H / 2, a[1] + (b[1] - a[1]) * s + oz, 0.05, RAIL_H, 0.05, yaw, IRON);
      }
    }
    // Bulkhead: brick box, roof slab, a green stair door and a steel elevator door, machine room
    const bh = roof.bulkhead, yawB = yawOf(bh.side);
    box.add(bh.x, y + bh.h / 2, bh.z, bh.w, bh.h, bh.d, yawB, "#9a6a52");
    box.add(bh.x, y + bh.h + 0.08, bh.z, bh.w + 0.2, 0.16, bh.d + 0.2, yawB, "#5a5652");
    for (const [s, w, color] of [[-0.85, 0.9, "#3d4a3e"], [0.85, 1.0, "#aab2ba"]]) {
      box.add(bh.x + bh.side[0] * s + bh.f[0] * (bh.d / 2 + 0.03), y + 1.05, bh.z + bh.side[1] * s + bh.f[1] * (bh.d / 2 + 0.03), w, 2.1, 0.06, yawB, color);
    }
    box.add(bh.x - bh.f[0] * 0.4, y + bh.h + 0.75, bh.z - bh.f[1] * 0.4, 1.8, 1.2, 1.6, yawB, "#8a5d48");
    for (const it of roof.items) addItem(it, y, parts, plan.yawS);
    for (const s of roof.strings) {
      const pts = stringPoints(s, 0.8);
      pts.forEach((p, i) => {
        bulb.add(p[0], p[1] - 0.08, p[2], 0.09, 0.11, 0.09, 0, "#ffffff");
        if (i === 0) return;
        const q = pts[i - 1], L = Math.hypot(p[0] - q[0], p[2] - q[2]);
        box.add((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, Math.hypot(L, p[1] - q[1]), 0.02, 0.02,
          yawOf([p[0] - q[0], p[2] - q[2]]), "#1a1a1a", Math.atan2(p[1] - q[1], L));
      });
    }
    for (const person of roof.people) addPerson(person, parts);
  }

  // ---- Fire escapes: a landing every floor (slab, rails, posts), stairs between, a drop ladder
  for (const e of plan.escapes) {
    const yaw = yawOf(e.t);
    const at = (s, out) => [e.a[0] + e.t[0] * s + e.n[0] * out, e.a[1] + e.t[1] * s + e.n[1] * out];
    const floors = [];
    for (let fy = SIDEWALK_Y + 4.4; fy < e.top - 1.6; fy += 3.2) floors.push(fy);
    const posts = Math.max(2, Math.round(e.width / 1.2));
    floors.forEach((fy, k) => {
      let p = at(e.s0, 0.68);
      box.add(p[0], fy, p[1], e.width, 0.07, 1.25, yaw, IRON);
      p = at(e.s0, 1.28);
      box.add(p[0], fy + 0.95, p[1], e.width, 0.045, 0.045, yaw, IRON);
      box.add(p[0], fy + 0.5, p[1], e.width, 0.03, 0.03, yaw, IRON);
      for (let i = 0; i <= posts; i++) {
        const q = at(e.s0 - e.width / 2 + (i / posts) * e.width, 1.28);
        box.add(q[0], fy + 0.48, q[1], 0.035, 0.95, 0.035, yaw, IRON);
      }
      for (const end of [-1, 1]) {
        const q = at(e.s0 + (end * e.width) / 2, 0.68);
        box.add(q[0], fy + 0.95, q[1], 0.04, 0.04, 1.25, yaw, IRON);
      }
      if (k + 1 < floors.length) {
        // stairs up to the next landing, on alternating sides
        const dir = k % 2 ? -1 : 1, run = Math.min(2.4, e.width - 0.8);
        const q = at(e.s0 - dir * (e.width / 2 - 0.4) + (dir * run) / 2, 0.95);
        box.add(q[0], fy + 1.6, q[1], Math.hypot(run, 3.2), 0.1, 0.55, yaw, IRON, dir * Math.atan2(3.2, run));
      }
    });
    if (floors.length) {
      const q = at(e.s0 + e.width / 2 - 0.5, 1.1);
      box.add(q[0], floors[0] - 1.3, q[1], 0.45, 2.6, 0.04, yaw, IRON);
    }
  }

  // ---- Water towers: legs with cross braces, a deck, the wooden tank with hoops, a cone roof
  for (const w of plan.towers) {
    const top = w.y + w.legs;
    for (let i = 0; i < 4; i++) {
      const a = w.yaw + (i * Math.PI) / 2 + Math.PI / 4, r = w.r * 0.8;
      box.add(w.x + Math.cos(a) * r, w.y + w.legs / 2, w.z - Math.sin(a) * r, 0.22, w.legs, 0.22, w.yaw, "#3a3532");
    }
    box.add(w.x, w.y + w.legs * 0.5, w.z, w.r * 1.6, 0.08, 0.08, w.yaw, "#3a3532");
    box.add(w.x, w.y + w.legs * 0.5, w.z, 0.08, 0.08, w.r * 1.6, w.yaw, "#3a3532");
    box.add(w.x, top, w.z, w.r * 2.3, 0.2, w.r * 2.3, w.yaw, "#4a4440");
    cyl.add(w.x, top + 2.1, w.z, w.r, 4, w.r, 0, "#7c5a3c");
    for (const hy of [0.7, 1.9, 3.1]) cyl.add(w.x, top + 0.1 + hy, w.z, w.r + 0.04, 0.08, w.r + 0.04, 0, "#2c2a28");
    cone.add(w.x, top + 4.75, w.z, w.r * 1.08, 1.3, w.r * 1.08, 0, "#4b3a2c");
  }
  // ---- AC units and vents
  for (const a of plan.acs) {
    if (a.kind === "ac") { box.add(a.x, a.y + 0.55, a.z, 1.4, 1.1, 1.0, a.yaw, "#b4b8ba"); cyl.add(a.x, a.y + 1.12, a.z, 0.4, 0.06, 0.4, 0, "#5a5e60"); }
    else { cyl.add(a.x, a.y + 0.45, a.z, 0.22, 0.9, 0.22, 0, "#8e9294"); cone.add(a.x, a.y + 1.0, a.z, 0.34, 0.25, 0.34, 0, "#6e7274"); }
  }

  // ---- Storefronts: a sloped canvas awning, a sign board, textured sign and window quads
  const quads = [];
  const quad = (s, y0, y1, out, tile, w) => {
    const u0 = (tile % 4) / 4, v1 = 1 - Math.floor(tile / 4) / 8;
    const r = [s.n[1], -s.n[0]]; // the viewer's right when facing the wall
    const cx = s.x + s.n[0] * out, cz = s.z + s.n[1] * out, hx = r[0] * (w / 2), hz = r[1] * (w / 2);
    quads.push([cx - hx, y0, cz - hz, cx + hx, y1, cz + hz, u0, v1 - 0.125, u0 + 0.25, v1, s.n]);
  };
  for (const s of plan.shops) {
    const yaw = yawOf(s.t), w = s.w - 0.5, sw = Math.min(w, 6);
    quad(s, SIDEWALK_Y + 0.5, SIDEWALK_Y + 2.7, 0.08, 28 + s.win, w - 0.6); // shop window
    quad(s, SIDEWALK_Y + 3.25, SIDEWALK_Y + 4.0, 0.23, s.sign, sw); // sign
    box.add(s.x + s.n[0] * 0.12, SIDEWALK_Y + 3.62, s.z + s.n[1] * 0.12, sw + 0.2, 0.95, 0.2, yaw, "#2a2724"); // sign board
    box.add(s.x + s.n[0] * 0.06, SIDEWALK_Y + 0.25, s.z + s.n[1] * 0.06, w, 0.5, 0.12, yaw, "#3b3633"); // base under the window
    if (s.awning) {
      // local z of the box after the yaw is (-t.z, t.x); roll tips the side facing the street down
      const down = s.n[0] * -s.t[1] + s.n[1] * s.t[0] > 0 ? 1 : -1;
      box.add(s.x + s.n[0] * 0.75, SIDEWALK_Y + 2.95, s.z + s.n[1] * 0.75, w, 0.05, 1.55, yaw, s.awning, 0, down * 0.33);
      box.add(s.x + s.n[0] * 1.48, SIDEWALK_Y + 2.6, s.z + s.n[1] * 1.48, w, 0.3, 0.04, yaw, s.awning); // valance
    }
  }

  // ---- Meshes (7 draw calls)
  const lambert = () => new THREE.MeshLambertMaterial({ color: "#ffffff" });
  const ballGeo = new THREE.IcosahedronGeometry(1, 1);
  // A person's upper body from the hips (origin) to the shoulders, with arms; the head is a ball
  const chest = new THREE.CylinderGeometry(0.19, 0.15, 0.62, 8);
  chest.scale(1, 1, 0.62).translate(0, 0.31, 0);
  const armL = new THREE.CylinderGeometry(0.05, 0.045, 0.6, 5).translate(-0.24, 0.29, 0);
  const armR = armL.clone().translate(0.48, 0, 0);
  const bulbMat = new THREE.MeshBasicMaterial({ color: "#8a7f6a" });
  const meshes = [
    parts.box.mesh(new THREE.BoxGeometry(1, 1, 1), lambert()),
    parts.cyl.mesh(new THREE.CylinderGeometry(1, 1, 1, 12), lambert()),
    parts.cone.mesh(new THREE.ConeGeometry(1, 1, 12), lambert()),
    parts.ball.mesh(ballGeo, lambert()),
    parts.torso.mesh(mergeGeometries([chest, armL, armR]), lambert()),
    parts.bulb.mesh(ballGeo, bulbMat),
  ];
  for (const m of meshes) if (m.count > 0) group.add(m);

  // Signs and shop windows: one merged mesh with the canvas atlas, glowing at night
  let signMat = null;
  if (quads.length && typeof document !== "undefined") {
    const pos = new Float32Array(quads.length * 12), uv = new Float32Array(quads.length * 8), nor = new Float32Array(quads.length * 12);
    const idx = [];
    quads.forEach(([x0, y0, z0, x1, y1, z1, u0, v0, u1, v1, n], i) => {
      pos.set([x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0], i * 12);
      uv.set([u0, v0, u1, v0, u1, v1, u0, v1], i * 8);
      for (let k = 0; k < 4; k++) nor.set([n[0], 0, n[1]], i * 12 + k * 3);
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const tex = makeAtlas();
    signMat = new THREE.MeshLambertMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.25, side: THREE.DoubleSide });
    group.add(new THREE.Mesh(geo, signMat));
  }

  // Night: bulbs and signs brighten (the glows themselves come from lighting.js)
  const dim = new THREE.Color("#8a7f6a"), lit = new THREE.Color("#ffc46b").multiplyScalar(1.2);
  const setNight = (n) => {
    bulbMat.color.copy(dim).lerp(lit, n);
    if (signMat) signMat.emissiveIntensity = 0.25 + 0.95 * n;
  };
  setNight(ctx.dayNight ? ctx.dayNight.value : 0);
  return { group, update() {}, setNight };
}

// One furniture item (plain data from the plan) as instances
function addItem(it, y, { box, cyl, cone, ball }, yawS) {
  const yaw = it.yaw ?? yawS;
  const along = (s) => [it.x + Math.cos(yaw) * s, it.z - Math.sin(yaw) * s]; // along the item's local x
  switch (it.type) {
    case "deck": box.add(it.x, y + 0.04, it.z, CELL - 0.04, 0.08, CELL - 0.04, yawS, "#8a6a4a"); break;
    case "gravel": box.add(it.x, y + 0.03, it.z, CELL - 0.4, 0.06, CELL - 0.4, yawS, "#a9a397"); break;
    case "counter":
      box.add(it.x, y + 0.55, it.z, 3.6, 1.1, 0.7, yaw, "#5a3a26");
      box.add(it.x, y + 1.13, it.z, 3.8, 0.06, 0.85, yaw, "#d8d2c4");
      for (let i = 0; i < 9; i++) { const p = along(-1.4 + i * 0.35); box.add(p[0], y + 1.25, p[1], 0.07, 0.18, 0.07, 0, ["#3b7a3b", "#8a2a2a", "#d8c27a"][i % 3]); }
      break;
    case "table":
      cyl.add(it.x, y + 0.74, it.z, 0.45, 0.04, 0.45, 0, "#e6e1d6");
      cyl.add(it.x, y + 0.37, it.z, 0.04, 0.74, 0.04, 0, "#2a2a2a");
      break;
    case "umbrella":
      cyl.add(it.x, y + 1.2, it.z, 0.03, 2.4, 0.03, 0, "#e9e4da");
      cone.add(it.x, y + 2.3, it.z, 1.35, 0.45, 1.35, 0, it.color);
      break;
    case "chair": {
      const fy = faceYaw(it.face);
      box.add(it.x, y + 0.45, it.z, 0.44, 0.05, 0.44, fy, "#2e3438");
      box.add(it.x - it.face[0] * 0.2, y + 0.7, it.z - it.face[1] * 0.2, 0.44, 0.5, 0.04, fy, "#2e3438");
      box.add(it.x, y + 0.22, it.z, 0.36, 0.44, 0.36, fy, "#3a4044");
      break;
    }
    case "planter": {
      const L = it.big ? 1.6 : 2.6, W = it.big ? 1.6 : 0.7;
      box.add(it.x, y + 0.3, it.z, L, 0.6, W, yaw, "#6a4a32");
      ball.add(it.x, y + 0.7, it.z, L * 0.42, 0.35, W * 0.42, yaw, "#4f7a3a");
      if (!it.big) for (const s of [-0.8, 0.8]) { const p = along(s); ball.add(p[0], y + 0.85, p[1], 0.42, 0.45, 0.36, 0, "#3f6e34"); }
      break;
    }
    case "tree":
      cyl.add(it.x, y + 1.2 * it.s, it.z, 0.09, 2.4 * it.s, 0.09, 0, "#5a4030");
      ball.add(it.x, y + 2.6 * it.s, it.z, 1.1 * it.s, 1.0 * it.s, 1.1 * it.s, 0, "#4c7d3c");
      break;
    case "bench":
      box.add(it.x, y + 0.45, it.z, 1.8, 0.06, 0.45, yaw, "#7a5a3a");
      box.add(it.x - Math.sin(yaw) * 0.21, y + 0.72, it.z - Math.cos(yaw) * 0.21, 1.8, 0.4, 0.05, yaw, "#7a5a3a");
      for (const s of [-0.75, 0.75]) { const p = along(s); box.add(p[0], y + 0.22, p[1], 0.06, 0.44, 0.45, yaw, "#2a2a2a"); }
      break;
    case "pole": cyl.add(it.x, y + 1.7, it.z, 0.05, 3.4, 0.05, 0, "#1f1f1f"); break;
    case "ac":
      box.add(it.x, y + 0.6, it.z, 2.2, 1.2, 1.4, yaw, "#b4b8ba");
      cyl.add(it.x, y + 1.23, it.z, 0.45, 0.06, 0.45, 0, "#5a5e60");
      break;
    default:
  }
}

// One rooftop person at real scale (1.75 m): legs as boxes, the upper body, a head ball.
// yaw turns the person to face (sin yaw, cos yaw).
function addPerson(p, { box, ball, torso }) {
  let h = p.c;
  const pick = (list) => { h = (h * 16807) % 2147483647; return list[h % list.length]; };
  const shirt = pick(SHIRTS), pants = pick(PANTS), skin = pick(SKIN);
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), sx = Math.cos(p.yaw), sz = -Math.sin(p.yaw);
  const hip = p.seated ? 0.47 : 0.88;
  for (const side of [-0.1, 0.1]) {
    const lx = p.x + sx * side, lz = p.z + sz * side;
    if (p.seated) {
      box.add(lx + fx * 0.22, p.y + hip, lz + fz * 0.22, 0.13, 0.13, 0.46, p.yaw, pants); // thigh
      box.add(lx + fx * 0.45, p.y + hip / 2, lz + fz * 0.45, 0.12, hip, 0.12, p.yaw, pants); // shin
    } else {
      box.add(lx, p.y + hip / 2, lz, 0.13, hip, 0.14, p.yaw, pants);
    }
  }
  torso.add(p.x, p.y + hip, p.z, 1, 1, 1, p.yaw, shirt);
  // standing: the head's top at 1.75 m; seated: 0.41 m lower (hip on the seat)
  ball.add(p.x, p.y + PERSON_H - (p.seated ? 0.41 : 0) - 0.125, p.z, 0.105, 0.125, 0.11, 0, skin);
}
