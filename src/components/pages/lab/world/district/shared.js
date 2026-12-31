// The street-level district: one living patch of Chelsea (the West 20s, around 9th Avenue) where
// the city is simulated at human scale. Cars stop at red lights, people cross at crosswalks,
// wheelchair users take ramps and elevators, and barriers really block the way.
//
// This file holds the pieces every district file shares. The lead owns it: ask before changing
// anything here, so the five district files keep fitting together.
//
//   DISTRICT       where the district is, for culling (layout.json has the exact street grid)
//   STREET_Y ...   the heights of road, curb and sidewalk
//   NavGraph       the walkable network: sidewalks, crosswalks, ramps, stairs, elevators, roofs
//   SignalClock    one timed light cycle for every intersection, cars and walk signals together
//   DayNight       0 by day to 1 at night, set by world.js every frame
//   LightRegistry  every light in the district (lamps, signals, headlights, signs, windows)
//   Barriers       line segments nothing may walk or drive through (guardrails, railings, bollards)
//   Monitor        counts rule breaks (a car past a red stop line, a person through a barrier),
//                  so a test run can prove there were none
//
// Coordinates: world meters, +X east, +Z south, +Y up (the Statue of Liberty is at the origin).
// Nothing in this file uses three.js, so the simulation test (scripts/district-sim.mjs) can run
// it in node without a browser.

// ---- Where it is
// center: middle of the district; radius: everything district-related fits inside this circle;
// active: the camera must be this close for the district to be drawn and simulated
export const DISTRICT = { center: [3672, -6140], radius: 340, active: 1800 }; // matches district.json's center

// ---- Heights (meters). Land is 1.2 in the rest of the world.
export const STREET_Y = 1.6; // road surface (matches traffic.js)
export const CURB_H = 0.15; // curb step from road to sidewalk
export const SIDEWALK_Y = STREET_Y + CURB_H;

// ---- Walkable network
// A node is a spot a person can stand: { id, x, y, z, kind, level, tag }
//   kind: "sidewalk" | "corner" | "crosswalk" | "ramp" | "stairs" | "elevator" | "door" | "roof" | "venue" | "subway"
//   level: 0 street, 1+ floors or roofs, -1 subway
// An edge joins two nodes: { id, a, b, length, kind, accessible, crosswalk, blocked }
//   kind: "walk" | "crosswalk" | "curb" | "ramp" | "stairs" | "elevator" | "door"
//   accessible: false for anything a wheelchair cannot use (a curb step, stairs, a gap under 1.5 m)
//   crosswalk: the crosswalk id when the edge crosses a road, so walkers can ask the signal first
//   blocked: true when a barrier crosses it (applyBarriers) or something is in the way
export class NavGraph {
  constructor() {
    this.nodes = [];
    this.edges = [];
    this.adj = []; // adj[node] = list of edge ids
  }

  addNode({ x, y = SIDEWALK_Y, z, kind = "sidewalk", level = 0, tag = null }) {
    const id = this.nodes.length;
    this.nodes.push({ id, x, y, z, kind, level, tag });
    this.adj.push([]);
    return id;
  }

  addEdge(a, b, { kind = "walk", accessible = kind !== "curb" && kind !== "stairs", crosswalk = null, length = null } = {}) {
    const na = this.nodes[a], nb = this.nodes[b];
    const id = this.edges.length;
    const len = length ?? Math.hypot(na.x - nb.x, na.y - nb.y, na.z - nb.z);
    this.edges.push({ id, a, b, length: len, kind, accessible, crosswalk, blocked: false });
    this.adj[a].push(id);
    this.adj[b].push(id);
    return id;
  }

  other(edge, node) {
    return edge.a === node ? edge.b : edge.a;
  }

  // The closest node to (x, z), optionally only on one level and of some kinds
  nearest(x, z, { level = 0, kinds = null } = {}) {
    let best = -1, bestD = Infinity;
    for (const n of this.nodes) {
      if (n.level !== level || (kinds && !kinds.includes(n.kind))) continue;
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) { bestD = d; best = n.id; }
    }
    return best;
  }

  // Shortest path from node to node (A*, by length). accessible: only edges a wheelchair can use.
  // Returns the list of node ids, or null if there is no way.
  findPath(from, to, { accessible = false } = {}) {
    const goal = this.nodes[to];
    const h = (i) => Math.hypot(this.nodes[i].x - goal.x, this.nodes[i].y - goal.y, this.nodes[i].z - goal.z);
    const g = new Map([[from, 0]]), came = new Map();
    const open = new Set([from]);
    const f = new Map([[from, h(from)]]);
    while (open.size) {
      // the open node with the lowest estimate (a plain scan: the graph has a few thousand nodes)
      let cur = -1, curF = Infinity;
      for (const n of open) if (f.get(n) < curF) { curF = f.get(n); cur = n; }
      if (cur === to) {
        const path = [cur];
        while (came.has(cur)) { cur = came.get(cur); path.push(cur); }
        return path.reverse();
      }
      open.delete(cur);
      for (const eid of this.adj[cur]) {
        const e = this.edges[eid];
        if (e.blocked || (accessible && !e.accessible)) continue;
        const nxt = this.other(e, cur);
        const cost = g.get(cur) + e.length;
        if (cost < (g.get(nxt) ?? Infinity)) {
          came.set(nxt, cur);
          g.set(nxt, cost);
          f.set(nxt, cost + h(nxt));
          open.add(nxt);
        }
      }
    }
    return null;
  }

  // Block every edge that a barrier crosses on the same level
  applyBarriers(barriers) {
    let n = 0;
    for (const e of this.edges) {
      const a = this.nodes[e.a], b = this.nodes[e.b];
      if (a.level !== b.level) continue; // stairs and elevators go between levels on purpose
      if (barriers.crosses([a.x, a.z], [b.x, b.z], a.level)) { e.blocked = true; n++; }
    }
    return n;
  }
}

// ---- Traffic signals: one cycle for the whole district
// Two vehicle phases: "A" (cars on the avenues go) and "S" (cars on the cross streets go).
// A crosswalk is walked together with the cars driving parallel to it: its walkWith is "A" or "S".
// Times in seconds within the 60 s cycle:
//   0 to 24   A green, S red        walk for "A" crosswalks 0 to 14, then flashing don't walk to 24
//   24 to 27  A yellow
//   27 to 30  all red
//   30 to 54  S green, A red        walk for "S" crosswalks 30 to 44, flashing to 54
//   54 to 57  S yellow
//   57 to 60  all red
export const SIGNAL = { cycle: 60, green: 24, yellow: 3, allRed: 3, walk: 14 };

export class SignalClock {
  constructor(start = 0) {
    this.t = start;
  }

  update(dt) {
    this.t = (this.t + dt) % SIGNAL.cycle;
  }

  // Where phase p is in its own half of the cycle (0 to 30 s)
  local(p, offset = 0) {
    const half = SIGNAL.cycle / 2;
    const t = (this.t + offset + SIGNAL.cycle) % SIGNAL.cycle;
    return p === "A" ? t : (t - half + SIGNAL.cycle) % SIGNAL.cycle;
  }

  // "green" | "yellow" | "red" for the cars of phase p
  car(p, offset = 0) {
    const t = this.local(p, offset);
    if (t < SIGNAL.green) return "green";
    if (t < SIGNAL.green + SIGNAL.yellow) return "yellow";
    return "red";
  }

  // "walk" | "flash" | "dont" for crosswalks walked with phase p
  walk(p, offset = 0) {
    const t = this.local(p, offset);
    if (t < SIGNAL.walk) return "walk";
    if (t < SIGNAL.green) return "flash";
    return "dont";
  }

  // Seconds until phase p's cars may go again (0 while green)
  untilGreen(p, offset = 0) {
    const t = this.local(p, offset);
    return t < SIGNAL.green ? 0 : SIGNAL.cycle - t;
  }
}

// ---- Day and night: world.js copies its night amount here every frame
export const dayNight = { value: 0 };

// ---- Lights: every light source in the district registers here, so the lighting file can draw
// its glow (in the light's own color) and light the pavement around it.
// A light: { id, kind, x, y, z, color: "#rrggbb", intensity, radius, nightOnly, on }
//   kind: "streetlamp" | "signal" | "walk" | "headlight" | "taillight" | "window" | "neon" | "storefront" | "string"
//   radius: how far it lights the ground (meters, 0 for glow only)
//   nightOnly: off by day (lamps, signs); signals and car lights are always on
// Moving lights (cars) update x, y, z, on and color in place every frame; static ones are set once.
export class LightRegistry {
  constructor() {
    this.lights = [];
  }

  add({ kind, x, y, z, color = "#ffd9a0", intensity = 1, radius = 0, nightOnly = true, on = true }) {
    const light = { id: this.lights.length, kind, x, y, z, color, intensity, radius, nightOnly, on };
    this.lights.push(light);
    return light;
  }

  byKind(kind) {
    return this.lights.filter((l) => l.kind === kind);
  }
}

// ---- Barriers: line segments on one level that block walking and driving
// A barrier: { id, a: [x, z], b: [x, z], level, kind, height }
//   kind: "guardrail" | "railing" | "bollard" | "fence" | "wall" | "scaffold"
export class Barriers {
  constructor() {
    this.list = [];
  }

  add({ a, b, level = 0, kind = "guardrail", height = 1.1 }) {
    const bar = { id: this.list.length, a, b, level, kind, height };
    this.list.push(bar);
    return bar;
  }

  // Does the move from p to q (on a level) cross any barrier?
  crosses(p, q, level = 0) {
    for (const bar of this.list) {
      if (bar.level === level && segmentsCross(p, q, bar.a, bar.b)) return bar;
    }
    return null;
  }
}

// Do segments p-q and a-b cross? (the standard orientation test)
export function segmentsCross(p, q, a, b) {
  const side = (o, s, t) => (s[0] - o[0]) * (t[1] - o[1]) - (s[1] - o[1]) * (t[0] - o[0]);
  const d1 = side(a, b, p), d2 = side(a, b, q), d3 = side(p, q, a), d4 = side(p, q, b);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

// ---- Rule monitor: simulations report here instead of only trusting themselves
// report("redLight", {...}) when a car crosses a stop line while its light is red
// report("barrier", {...}) when a person or car moves through a barrier
// report("dontWalk", {...}) when a person starts crossing on a solid don't walk
// report("yield", {...}) when a car drives into a crosswalk that has someone on it
export class Monitor {
  constructor() {
    this.reset();
  }

  reset() {
    this.counts = { redLight: 0, barrier: 0, dontWalk: 0, yield: 0 };
    this.checks = { stopLines: 0, crossings: 0, moves: 0 };
    this.log = [];
  }

  report(kind, info = {}) {
    this.counts[kind] = (this.counts[kind] || 0) + 1;
    if (this.log.length < 50) this.log.push({ kind, ...info });
  }

  // count that a rule was checked (so a run that checked nothing cannot pass by accident)
  checked(what, n = 1) {
    this.checks[what] = (this.checks[what] || 0) + n;
  }
}

// ---- What every district file is handed (built in district/index.js)
// ctx = { layout, nav, signals, dayNight, lights, barriers, monitor, rand, shared, crosswalkUse }
//   crosswalkUse: Map crosswalk id -> people on it now (life.js writes it, vehicles.js yields to it)
// Each district file exports:
//   contribute(ctx)  add its nodes, edges and barriers (plain data, no three.js), in this order:
//                    streets -> access -> buildings; then index.js applies the barriers
//   build(ctx)       make its meshes; returns { group, update(dt, t, view), setNight(n) }
// The two files that move things also export a simulation that works without three.js:
//   vehicles.js  createVehicleSim(ctx)  -> { step(dt), cars }
//   life.js      createPedestrianSim(ctx) -> { step(dt), people }
