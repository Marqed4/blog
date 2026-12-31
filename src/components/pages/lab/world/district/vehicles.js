// Vehicles (Agent 1): yellow cabs, cars, delivery trucks, buses and cyclists that stop on red, keep
// their distance and wait for people on the crosswalks.
//
// createVehicleSim(ctx) is plain JS (no WebGL), so scripts/district-sim.mjs can run it in node.
// Every vehicle is { id, kind, lane, s, speed }: s is the FRONT of the vehicle in meters along its
// lane (district.json lanes are straight, from points[0] to points[1]).
// Rules, every step:
//   - keep a gap to the vehicle ahead (2 m plus about a second of travel), never overlap
//   - red: stop at the stop line. Yellow: stop if it can brake comfortably, else go, but only when
//     it will reach the line before red. A light that just turned green counts one step later.
//   - green: do not enter the intersection while a car from the cross street is still in it, while
//     someone is on the crosswalk on the far side, or when there is no room after it
//   - never drive into a crosswalk while ctx.crosswalkUse says someone is on it
//   - at the lane end, come back at the start of a lane of the same kind (out of sight first)
// ctx.monitor gets "redLight" or "yield" reports if any of that ever fails.
//
// build(ctx) draws the same sim: all vehicle types and parked cars share one THREE.BatchedMesh
// (one multi-draw call), and every moving vehicle registers its head and taillights in ctx.lights.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SIGNAL, STREET_Y } from "./shared.js";
import { gridFrame, gridRoads } from "./streets.js";

// ---- Kinds of vehicle (meters, m/s, m/s2)
export const TYPES = {
  cab: { len: 4.8, wid: 1.85, vmax: 12, acc: 2.6, lightY: 0.78 },
  car: { len: 4.6, wid: 1.84, vmax: 11.5, acc: 2.4, lightY: 0.78 },
  truck: { len: 7.4, wid: 2.35, vmax: 9.5, acc: 1.5, lightY: 0.9 },
  bus: { len: 12.2, wid: 2.6, vmax: 9, acc: 1.1, lightY: 0.95 },
  bike: { len: 1.8, wid: 0.6, vmax: 5.5, acc: 1.2, lightY: 0.95 },
};
const MIX = [["cab", 16], ["car", 24], ["truck", 7], ["bus", 3], ["bike", 8]];
const BRAKE = 3; // comfortable braking
const HARD = 7; // hardest braking
const MIN_GAP = 2; // bumper to bumper when stopped
const HEADWAY = 0.9; // seconds of travel kept free on top of MIN_GAP
const LOOK = 70; // how far ahead a driver looks at lights and crosswalks

// Lanes with what lies along them: stop lines and the crosswalks that cross them
function prepLanes(layout) {
  const lanes = layout.lanes.map((l) => {
    const p0 = l.points[0], p1 = l.points[l.points.length - 1];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    return { ...l, p0, dx: (p1[0] - p0[0]) / len, dz: (p1[1] - p0[1]) / len, len, stops: [], walks: [] };
  });
  const byId = new Map(lanes.map((l) => [l.id, l]));
  for (const sl of layout.stopLines) byId.get(sl.lane)?.stops.push({ ...sl });
  for (const lane of lanes) {
    for (const cw of layout.crosswalks) {
      if (cw.street !== lane.street) continue;
      const mx = (cw.a[0] + cw.b[0]) / 2, mz = (cw.a[1] + cw.b[1]) / 2;
      const s = (mx - lane.p0[0]) * lane.dx + (mz - lane.p0[1]) * lane.dz;
      lane.walks.push({ id: cw.id, intersection: cw.intersection, s0: s - cw.width / 2 - 0.4, s1: s + cw.width / 2 + 0.4 });
    }
    lane.walks.sort((a, b) => a.s0 - b.s0);
    lane.stops.sort((a, b) => a.s - b.s);
    // each stop line: the crosswalk on the far side of the intersection and where the box ends
    for (const st of lane.stops) {
      const here = lane.walks.filter((w) => w.intersection === st.intersection);
      const far = here[here.length - 1];
      st.far = far ? far.id : null;
      st.boxEnd = far ? far.s1 : st.s + 20;
    }
  }
  return { lanes, byId };
}

// ---- The simulation
export function createVehicleSim(ctx) {
  const { layout, signals, monitor } = ctx;
  const rand = ctx.rand || Math.random;
  const { lanes, byId } = prepLanes(layout);
  const pools = {
    car: lanes.filter((l) => l.kind === "car"),
    // buses: the 8th Ave bus lane, and the curbside lanes of 23rd St (a crosstown route)
    bus: lanes.filter((l) => l.kind === "bus" || (l.street === "23st" && l.kind === "car" && Math.abs(l.offset) > 4)),
    bike: lanes.filter((l) => l.kind === "bike"),
  };
  const poolOf = (kind) => (kind === "bus" ? pools.bus : kind === "bike" ? pools.bike : pools.car);
  const cars = [];
  const inLane = (lane) => cars.filter((c) => c.laneRef === lane);
  const tail = (lane, not) => {
    let t = null;
    for (const c of cars) if (c.laneRef === lane && c !== not && (!t || c.s < t.s)) t = c;
    return t;
  };

  // spread them out along their lanes, never overlapping
  let id = 0;
  for (const [kind, n] of MIX) {
    for (let i = 0; i < n; i++) {
      const T = TYPES[kind];
      const pool = poolOf(kind);
      // the first bus goes in the bus lane
      const lane = kind === "bus" && i < 2 ? pools.bus.find((l) => l.kind === "bus") : pool[Math.floor(rand() * pool.length)];
      let s = null;
      for (let k = 0; k < 40 && s === null; k++) {
        const t = 5 + rand() * (lane.len - 10);
        if (inLane(lane).every((o) => Math.abs(o.s - t) > Math.max(o.len, T.len) + 10)) s = t;
      }
      if (s === null) { const t = tail(lane); s = t ? Math.min(0, t.s - t.len - 8) : 0; }
      cars.push({ id: id++, kind, lane: lane.id, laneRef: lane, s, speed: T.vmax * 0.7, len: T.len, braking: false });
    }
  }

  const respawn = (v) => {
    let best = null, room = -Infinity;
    for (const l of poolOf(v.kind)) {
      const t = tail(l, v);
      const r = (t ? t.s - t.len : l.len) + rand() * 40;
      if (r > room) { room = r; best = l; }
    }
    const t = tail(best, v);
    v.lane = best.id;
    v.laneRef = best;
    v.s = Math.min(-rand() * 25, t ? t.s - t.len - 8 : 0);
    v.speed = TYPES[v.kind].vmax * 0.7;
  };

  const use = (cw) => (cw && ctx.crosswalkUse ? ctx.crosswalkUse.get(cw) || 0 : 0);
  const boxes = new Map(); // intersection -> streets with a vehicle inside it now
  let prev = { A: signals.car("A"), S: signals.car("S") };

  function move(v, leader, lane, light, dt) {
    const T = TYPES[v.kind];
    let vt = T.vmax, hard = Infinity;
    const stopAt = (p) => {
      hard = Math.min(hard, p);
      vt = Math.min(vt, Math.sqrt(2 * BRAKE * Math.max(0, p - v.s)));
    };
    // the vehicle ahead
    if (leader) {
      const back = leader.s - leader.len;
      hard = Math.min(hard, back - 1);
      const gap = back - v.s - MIN_GAP - v.speed * HEADWAY;
      vt = Math.min(vt, gap < 0 ? Math.max(0, leader.speed + gap) : Math.sqrt(leader.speed * leader.speed + 2 * BRAKE * gap));
    }
    // the next stop line
    const st = lane.stops.find((x) => x.s >= v.s);
    if (st && st.s - v.s < LOOK) {
      const d = st.s - v.s;
      let stop = false;
      if (light === "red") stop = true;
      else if (light === "yellow") {
        const left = SIGNAL.green + SIGNAL.yellow - signals.local(lane.phase);
        const comfy = (v.speed * v.speed) / (2 * BRAKE) <= d + 0.7;
        const makesIt = d < v.speed * (left - 0.15);
        stop = comfy || !makesIt;
      } else if ((v.speed * v.speed) / (2 * HARD) <= d - 0.3) {
        // green, but do not block the box
        const inBox = boxes.get(st.intersection);
        if (inBox && [...inBox].some((s) => s !== lane.street)) stop = true;
        if (use(st.far) > 0) stop = true;
        if (leader && leader.s - leader.len < st.boxEnd + v.len + 1.5 && leader.speed < 2) stop = true;
      }
      if (stop) stopAt(st.s - 0.3);
    }
    // people on a crosswalk ahead
    for (const w of lane.walks) {
      if (w.s0 < v.s) continue; // already on it: keep going and clear it
      if (w.s0 - v.s > LOOK) break;
      if (use(w.id) > 0) { stopAt(w.s0 - 0.3); break; }
    }
    // speed and position (the hard limit is never passed, and nobody rolls backward)
    const before = v.speed;
    if (v.speed < vt) v.speed = Math.min(vt, v.speed + T.acc * dt);
    else v.speed = Math.max(vt, v.speed - HARD * 1.5 * dt);
    let ns = v.s + v.speed * dt;
    if (ns > hard) ns = Math.max(v.s, hard);
    v.speed = Math.min(v.speed, (ns - v.s) / dt);
    v.braking = v.speed < before - 0.4 * dt || v.speed < 0.3;
    // the rule checks, from this step's move
    for (const x of lane.stops) {
      if (v.s < x.s && ns >= x.s) {
        monitor.checked("stopLines");
        if (light === "red") monitor.report("redLight", { id: v.id, kind: v.kind, lane: lane.id, stop: x.id });
      }
    }
    for (const w of lane.walks) {
      if (v.s < w.s0 && ns >= w.s0 && use(w.id) > 0) monitor.report("yield", { id: v.id, kind: v.kind, crosswalk: w.id });
    }
    v.s = ns;
  }

  function step(dt) {
    if (!(dt > 0)) return;
    const now = { A: signals.car("A"), S: signals.car("S") };
    const light = { A: prev.A === "red" ? "red" : now.A, S: prev.S === "red" ? "red" : now.S };
    prev = now;
    // who is inside each intersection right now
    for (const set of boxes.values()) set.clear();
    for (const c of cars) {
      for (const st of c.laneRef.stops) {
        if (c.s > st.s && c.s - c.len < st.boxEnd) {
          if (!boxes.has(st.intersection)) boxes.set(st.intersection, new Set());
          boxes.get(st.intersection).add(c.laneRef.street);
        }
      }
    }
    // each lane from the front vehicle back
    for (const lane of lanes) {
      const list = inLane(lane).sort((a, b) => b.s - a.s);
      let leader = null;
      for (const v of list) {
        move(v, leader, lane, light[lane.phase], dt);
        leader = v;
      }
    }
    for (const v of cars) if (v.s - v.len > v.laneRef.len + 1) respawn(v);
  }

  return { cars, step, lanes, byId };
}

// ---- Models: boxes with vertex colors, +x forward, y up, z across
// a part: [length, height, width, x, y, z, color]
function model(parts) {
  const color = new THREE.Color();
  const geos = parts.map(([sx, sy, sz, x, y, z, hex]) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(x, y, z);
    color.set(hex);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return g;
  });
  return mergeGeometries(geos);
}

const GLASS = "#1b222a", TIRE = "#121212", HEAD = "#fff4d6", TAIL = "#b0140e", TRIM = "#2a2a2a";
const wheels = (xs, w, r = 0.33) => xs.flatMap((x) => [[r * 2, r * 2, 0.24, x, r, w / 2 - 0.12, TIRE], [r * 2, r * 2, 0.24, x, r, -w / 2 + 0.12, TIRE]]);
const lights = (L, y, w) => [
  [0.04, 0.14, 0.36, L / 2 + 0.01, y, w / 2 - 0.3, HEAD], [0.04, 0.14, 0.36, L / 2 + 0.01, y, -w / 2 + 0.3, HEAD],
  [0.04, 0.16, 0.3, -L / 2 - 0.01, y + 0.04, w / 2 - 0.28, TAIL], [0.04, 0.16, 0.3, -L / 2 - 0.01, y + 0.04, -w / 2 + 0.28, TAIL],
];

function carModel(body, cab = false) {
  const { len: L, wid: W } = cab ? TYPES.cab : TYPES.car;
  const parts = [
    [L, 0.7, W, 0, 0.62, 0, body],
    [2.3, 0.58, W - 0.14, -0.25, 1.26, 0, GLASS],
    [1.95, 0.06, W - 0.2, -0.3, 1.57, 0, body],
    [0.12, 0.22, W + 0.02, L / 2 - 0.03, 0.38, 0, TRIM],
    [0.12, 0.22, W + 0.02, -L / 2 + 0.03, 0.38, 0, TRIM],
    ...wheels([L / 2 - 0.95, -L / 2 + 0.95], W),
    ...lights(L, 0.78, W),
  ];
  if (cab) parts.push([0.9, 0.28, 0.3, -0.3, 1.74, 0, "#f6f2dc"], [L + 0.01, 0.08, W + 0.01, 0, 0.72, 0, "#1a1a1a"]);
  return model(parts);
}

function truckModel(cabHex) {
  const { len: L, wid: W } = TYPES.truck;
  return model([
    [1.9, 1.6, W - 0.1, L / 2 - 0.95, 1.35, 0, cabHex],
    [0.05, 0.7, W - 0.35, L / 2 + 0.01, 1.75, 0, GLASS],
    [5.3, 2.55, W, -L / 2 + 2.65, 1.98, 0, "#e9e8e3"],
    [5.4, 0.3, W - 0.3, -L / 2 + 2.7, 0.6, 0, TRIM],
    [0.15, 0.25, W, L / 2 - 0.05, 0.5, 0, TRIM],
    ...wheels([L / 2 - 1.0, -L / 2 + 1.2, -L / 2 + 2.2], W, 0.42),
    ...lights(L, 0.9, W),
  ]);
}

function busModel() {
  const { len: L, wid: W } = TYPES.bus;
  return model([
    [L, 2.45, W, 0, 1.58, 0, "#e8ebee"],
    [L - 1.3, 0.95, W + 0.02, -0.35, 2.12, 0, GLASS],
    [0.04, 1.35, W - 0.25, L / 2 + 0.01, 1.9, 0, GLASS],
    [L + 0.02, 0.26, W + 0.02, 0, 1.32, 0, "#2160c4"],
    [3.2, 0.3, 1.8, -1, 2.95, 0, "#c9cdd1"],
    [0.04, 0.26, 1.6, L / 2 + 0.03, 2.62, 0, "#ffae00"],
    ...wheels([L / 2 - 2.6, -L / 2 + 3.2], W, 0.48),
    ...lights(L, 0.95, W),
  ]);
}

function bikeModel(shirt) {
  return model([
    [0.68, 0.68, 0.05, 0.53, 0.34, 0, TIRE], [0.68, 0.68, 0.05, -0.53, 0.34, 0, TIRE],
    [1.0, 0.07, 0.06, 0, 0.62, 0, "#3d4047"], [0.07, 0.4, 0.06, 0.45, 0.85, 0, "#3d4047"],
    [0.3, 0.78, 0.3, -0.08, 0.78, 0, "#2b3340"], // legs
    [0.42, 0.6, 0.38, 0.1, 1.38, 0, shirt], // body
    [0.4, 0.09, 0.44, 0.33, 1.2, 0, shirt], // arms to the bars
    [0.22, 0.24, 0.2, 0.26, 1.8, 0, "#b98a68"], // head
    [0.28, 0.1, 0.24, 0.26, 1.95, 0, "#e2e2e2"], // helmet
  ]);
}

const CAR_COLORS = ["#e6e6e2", "#151515", "#7b7e82", "#5c1616", "#1c2b4c", "#b9bcbf"];

export function build(ctx) {
  const group = new THREE.Group();
  group.name = "district-vehicles";
  const sim = createVehicleSim(ctx);
  const rand = ctx.rand || Math.random;

  // models in one batch
  const geos = {
    cab: [carModel("#f3b400", true)],
    car: CAR_COLORS.map((c) => carModel(c)),
    truck: [truckModel("#c8352b"), truckModel("#2d5c9a"), truckModel("#f0f0ea")],
    bus: [busModel()],
    bike: [bikeModel("#d8452e"), bikeModel("#2f8f6a"), bikeModel("#f2c230")],
  };

  // parked cars along the parking lanes, clear of the intersections
  const F = gridFrame(ctx.layout), R = gridRoads(ctx.layout, F);
  const parked = [];
  for (const road of [...R.aves, ...R.sts]) {
    const crossing = road.ave ? R.sts : R.aves;
    const dir = (road.strips.find((s) => s.kind === "car") || { dir: 1 }).dir;
    const cuts = crossing.map((c) => [c.at - c.half - 11, c.at + c.half + 11]);
    for (const s of road.strips) {
      if (s.kind !== "parking") continue;
      const off = road.at + (s.from + s.to) / 2;
      for (let p = road.lo + 3; p + 5 < road.hi; p += 6.4) {
        if (cuts.some(([a, b]) => p + 6 > a && p < b) || rand() > 0.55) continue;
        const mid = p + 3.2 + (rand() - 0.5) * 0.6;
        const [x, z] = road.ave ? F.toXZ(off, mid) : F.toXZ(mid, off);
        const [fx, fz] = road.ave ? [F.A[0] * dir, F.A[1] * dir] : [F.S[0] * dir, F.S[1] * dir];
        parked.push({ x, z, fx, fz, kind: rand() < 0.12 ? "cab" : "car" });
      }
    }
  }

  const all = Object.values(geos).flat();
  const verts = all.reduce((n, g) => n + g.attributes.position.count, 0);
  const index = all.reduce((n, g) => n + g.index.count, 0);
  const batch = new THREE.BatchedMesh(sim.cars.length + parked.length, verts, index, new THREE.MeshLambertMaterial({ vertexColors: true }));
  batch.name = "district-vehicle-batch";
  batch.frustumCulled = false; // the vehicles move; each one is still culled on its own
  const ids = {};
  for (const [k, list] of Object.entries(geos)) ids[k] = list.map((g) => batch.addGeometry(g));
  const pick = (list) => list[Math.floor(rand() * list.length)];
  group.add(batch);

  const m = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const pose = (inst, x, z, fx, fz) => {
    pos.set(x, STREET_Y, z);
    quat.setFromAxisAngle(up, Math.atan2(-fz, fx)); // turns local +x toward (fx, fz)
    batch.setMatrixAt(inst, m.compose(pos, quat, one));
  };
  for (const p of parked) pose(batch.addInstance(pick(ids[p.kind])), p.x, p.z, p.fx, p.fz);

  // moving vehicles with their lights
  const movers = sim.cars.map((c) => {
    const bike = c.kind === "bike";
    const n = bike ? 1 : 2;
    const mk = (kind, color, intensity, radius) => Array.from({ length: n }, () => ctx.lights.add({ kind, x: 0, y: 0, z: 0, color, intensity, radius, nightOnly: false, on: false }));
    return { c, inst: batch.addInstance(pick(ids[c.kind])), heads: mk("headlight", "#fff2d6", bike ? 0.4 : 0.8, bike ? 0 : 5), tails: mk("taillight", "#ff2a1a", 0.5, 0) };
  });

  const draw = () => {
    for (const v of movers) {
      const { c } = v, lane = c.laneRef, T = TYPES[c.kind];
      const shown = c.s > 0 && c.s - c.len < lane.len;
      batch.setVisibleAt(v.inst, shown);
      const mid = c.s - c.len / 2;
      const x = lane.p0[0] + lane.dx * mid, z = lane.p0[1] + lane.dz * mid;
      if (shown) pose(v.inst, x, z, lane.dx, lane.dz);
      // lights at the corners of the front and back (one each for a bike)
      const rx = -lane.dz, rz = lane.dx; // to the right of travel
      const side = v.heads.length > 1 ? T.wid / 2 - 0.3 : 0;
      for (const [list, along, bright] of [[v.heads, c.len / 2 + 0.05, null], [v.tails, -c.len / 2 - 0.05, c.braking ? 1.3 : 0.5]]) {
        list.forEach((l, i) => {
          const sgn = list.length > 1 ? (i === 0 ? 1 : -1) : 0;
          l.x = x + lane.dx * along + rx * side * sgn;
          l.z = z + lane.dz * along + rz * side * sgn;
          l.y = STREET_Y + T.lightY;
          l.on = shown;
          if (bright !== null) l.intensity = c.kind === "bike" ? bright * 0.6 : bright;
        });
      }
    }
  };
  draw();

  return {
    group,
    sim,
    update(dt) {
      if (!(dt > 0)) return; // calm: nothing moves
      // small steps, so a slow frame never jumps a car past a stop line
      const n = Math.min(6, Math.ceil(dt / 0.05));
      for (let i = 0; i < n; i++) sim.step(dt / n);
      draw();
    },
    setNight() {},
  };
}
