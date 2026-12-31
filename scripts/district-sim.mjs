// District simulation test: runs the street district for 10 simulated minutes without a browser and
// checks the rules independently of the simulations' own bookkeeping.
//   node scripts/district-sim.mjs            (from the blog folder)
//
// What it proves:
//   1. no car crosses a stop line while its light is red (checked here from each car's lane
//      position, not only from what vehicles.js reports)
//   2. no person moves through a barrier (each step's move is tested against every barrier)
//   3. a wheelchair route exists from the street to a rooftop bar: an accessible path in the
//      walkable network that uses no stairs or curb steps, and reaches the roof by elevator
// It also prints how many checks ran, so a run that checked nothing cannot pass by accident.
import fs from "node:fs";
import { NavGraph, SignalClock, dayNight, LightRegistry, Barriers, Monitor } from "../src/components/pages/lab/world/district/shared.js";
import { mulberry32 } from "../src/components/pages/lab/world/geo.js";
import * as streets from "../src/components/pages/lab/world/district/streets.js";
import * as access from "../src/components/pages/lab/world/district/access.js";
import * as buildings from "../src/components/pages/lab/world/district/buildings.js";
import { createVehicleSim } from "../src/components/pages/lab/world/district/vehicles.js";
import { createPedestrianSim } from "../src/components/pages/lab/world/district/life.js";

const layout = JSON.parse(fs.readFileSync(new URL("../public/world/nyc/district.json", import.meta.url), "utf8"));
const ctx = {
  layout, nav: new NavGraph(), signals: new SignalClock(), dayNight, lights: new LightRegistry(),
  barriers: new Barriers(), monitor: new Monitor(), rand: mulberry32(2026), shared: null,
  crosswalkUse: new Map(),
};
for (const file of [streets, access, buildings]) file.contribute(ctx);
const blocked = ctx.nav.applyBarriers(ctx.barriers);

const cars = createVehicleSim(ctx);
const people = createPedestrianSim(ctx);

// Stop lines by lane, for the independent red light check
const stopsByLane = new Map();
for (const sl of layout.stopLines || []) {
  if (!stopsByLane.has(sl.lane)) stopsByLane.set(sl.lane, []);
  stopsByLane.get(sl.lane).push(sl);
}

const DT = 1 / 30, SECONDS = 600;
let redRuns = 0, stopChecks = 0, barrierHits = 0, moveChecks = 0;
const before = new Map();
for (let i = 0; i < SECONDS / DT; i++) {
  // where everyone was before this step
  for (const c of cars.cars) before.set(c, { lane: c.lane, s: c.s });
  for (const p of people.people) before.set(p, { x: p.x, z: p.z, level: p.level ?? 0 });
  // the light each car saw before the step (a car may legally enter on yellow)
  const lightBefore = new Map();
  for (const c of cars.cars) for (const sl of stopsByLane.get(c.lane) || []) lightBefore.set(`${c.id}:${sl.id}`, ctx.signals.car(sl.phase));
  ctx.signals.update(DT);
  cars.step(DT);
  people.step(DT);
  for (const c of cars.cars) {
    const b = before.get(c);
    if (!b || b.lane !== c.lane) continue; // changed lane or turned: the stop line was checked on its old lane
    for (const sl of stopsByLane.get(c.lane) || []) {
      stopChecks++;
      if (b.s < sl.s && c.s >= sl.s && lightBefore.get(`${c.id}:${sl.id}`) === "red") {
        redRuns++;
        if (redRuns <= 5) console.log("RED RUN", c.id, c.kind, "lane", c.lane, "stop", sl.id);
      }
    }
  }
  for (const p of people.people) {
    const b = before.get(p);
    if (!b || b.level !== (p.level ?? 0)) continue; // went up or down (stairs, elevator)
    moveChecks++;
    const bar = ctx.barriers.crosses([b.x, b.z], [p.x, p.z], b.level);
    if (bar) {
      barrierHits++;
      if (barrierHits <= 5) console.log("THROUGH BARRIER", p.id, p.kind, bar.kind, bar.id);
    }
  }
}

// A wheelchair route from the street to a rooftop bar
const nav = ctx.nav;
const starts = nav.nodes.filter((n) => n.level === 0 && (n.kind === "sidewalk" || n.kind === "corner"));
const bars = nav.nodes.filter((n) => n.tag === "rooftop-bar");
let route = null;
if (starts.length && bars.length) {
  const start = starts[Math.floor(starts.length / 2)];
  route = nav.findPath(start.id, bars[0].id, { accessible: true });
}
const edgeBetween = (a, b) => nav.adj[a].map((e) => nav.edges[e]).find((e) => nav.other(e, a) === b);
const routeEdges = route ? route.slice(1).map((n, i) => edgeBetween(route[i], n)) : [];
const usesElevator = routeEdges.some((e) => e && e.kind === "elevator");
const allAccessible = routeEdges.every((e) => e && e.accessible && !e.blocked);

const result = {
  layout: { streets: (layout.streets || []).length, crosswalks: (layout.crosswalks || []).length, stopLines: (layout.stopLines || []).length },
  nav: { nodes: nav.nodes.length, edges: nav.edges.length, blockedByBarriers: blocked, barriers: ctx.barriers.list.length },
  cars: cars.cars.length, people: people.people.length,
  checks: { stopLineChecks: stopChecks, personMoves: moveChecks },
  redLightRuns: redRuns, throughBarrier: barrierHits, monitor: ctx.monitor.counts,
  wheelchairRoute: route ? { nodes: route.length, usesElevator, allAccessible, meters: Math.round(routeEdges.reduce((s, e) => s + (e ? e.length : 0), 0)) } : null,
};
console.log(JSON.stringify(result, null, 2));
const pass = redRuns === 0 && barrierHits === 0 && stopChecks > 0 && moveChecks > 0 && route && usesElevator && allAccessible
  && Object.values(ctx.monitor.counts).every((n) => n === 0);
console.log(pass ? "PASS" : "FAIL");
process.exit(pass ? 0 : 1);
