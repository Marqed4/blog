// Street life (Agent 4): walkers, joggers, wheelchair users, parents with strollers, cane users and
// a street performer, on the district's walking network (see shared.js).
//
// createPedestrianSim(ctx) is plain JS (no WebGL), so scripts/district-sim.mjs can run it:
//   - everyone picks a goal (a sidewalk spot, a building lobby, a rooftop bar, the subway, a bench,
//     a cart queue, the performer) and follows nav.findPath to it; wheelchair and stroller users
//     only use accessible edges, cane users prefer them
//   - crosswalks: people wait at the corner and only start on "walk"; ctx.crosswalkUse counts who is
//     on each crosswalk (from stepping off the curb until back on a sidewalk), so cars yield
//   - every move is tested against ctx.barriers first; a move that would cross one is not made
//   - level changes only happen on stairs and elevator edges (inside the building, so hidden)
// build(ctx) draws the same sim with 4 instanced meshes (walkers, wheelchairs, strollers, canes),
// real size (1.75 m), with the walk cycle in the vertex shader.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SIDEWALK_Y, segmentsCross } from "./shared.js";
import { ensureProps } from "./props.js";
import { mulberry32 } from "../geo.js";

const COUNT = 150;
const SPEED = { walker: 1.3, jogger: 2.6, wheelchair: 1.0, stroller: 1.2, cane: 0.9, performer: 0 };
const MIX = [["wheelchair", 0.08], ["stroller", 0.06], ["cane", 0.04], ["jogger", 0.035]]; // the rest walk
const PLAN_MS = 4; // path searches per step stop after this many milliseconds (at least 2 run)
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

// No walkway edges added by this file: people use what streets, access and buildings made
// eslint-disable-next-line no-unused-vars
export function contribute(ctx) {}

// ---- The simulation
export function createPedestrianSim(ctx) {
  const props = ensureProps(ctx);
  const { nav, signals, monitor, layout } = ctx;
  const use = ctx.crosswalkUse || (ctx.crosswalkUse = new Map());
  const rand = mulberry32(1919);
  const cwById = new Map((layout.crosswalks || []).map((c) => [c.id, c]));
  const N = nav.nodes, E = nav.edges;

  // edge between two nodes
  const edgeKey = new Map();
  for (const e of E) edgeKey.set(Math.min(e.a, e.b) * 100000 + Math.max(e.a, e.b), e);
  const edgeOf = (a, b) => edgeKey.get(Math.min(a, b) * 100000 + Math.max(a, b));

  // connected parts of the network (all usable edges, and accessible edges only), so goals are
  // only picked where a path exists
  const components = (ok) => {
    const comp = new Int32Array(N.length).fill(-1);
    let c = 0;
    for (const n of N) {
      if (comp[n.id] >= 0) continue;
      const stack = [n.id];
      comp[n.id] = c;
      while (stack.length) {
        const cur = stack.pop();
        for (const eid of nav.adj[cur]) {
          const e = E[eid];
          if (e.blocked || !ok(e)) continue;
          const o = nav.other(e, cur);
          if (comp[o] < 0) { comp[o] = c; stack.push(o); }
        }
      }
      c++;
    }
    return comp;
  };
  const allComp = components(() => true);
  const accComp = components((e) => e.accessible);

  // how far to the side of an edge people may walk (keeps them in the walkway, off the furniture zone)
  const laneMax = new Float32Array(E.length);
  for (const e of E) {
    const a = N[e.a], b = N[e.b];
    if (a.level !== 0 || b.level !== 0) continue;
    if (e.kind === "crosswalk") { laneMax[e.id] = 1.1; continue; }
    if (e.kind !== "walk") continue;
    const mid = [(a.x + b.x) / 2, (a.z + b.z) / 2];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    laneMax[e.id] = 0;
    for (const f of props.faces) {
      // only edges running along the sidewalk (not the short ones into doors, kiosks and venues)
      const along = Math.abs(((b.x - a.x) * f.along[0] + (b.z - a.z) * f.along[1]) / len);
      const [t, d] = f.local(mid);
      if (along > 0.95 && t > f.lo - 1 && t < f.hi + 1 && Math.abs(d - f.w / 2) < 0.6) { laneMax[e.id] = Math.max(0.15, Math.min(0.8, f.w / 2 - 1.25)); break; }
    }
    // closer to the middle where a barrier comes near the edge (kiosks, railings, bollards, tree pits)
    if (laneMax[e.id] > 0) {
      const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
      for (const bar of ctx.barriers.list) {
        if (bar.level !== 0) continue;
        for (let k = 0; k <= 4; k++) {
          const x = bar.a[0] + (bar.b[0] - bar.a[0]) * (k / 4) - a.x, z = bar.a[1] + (bar.b[1] - bar.a[1]) * (k / 4) - a.z;
          const t = x * dx + z * dz;
          if (t < -0.6 || t > len + 0.6) continue;
          laneMax[e.id] = Math.max(0, Math.min(laneMax[e.id], Math.abs(x * dz - z * dx) - 0.4));
        }
      }
    }
  }

  // goal lists
  const street = N.filter((n) => n.level === 0 && (n.kind === "sidewalk" || n.kind === "corner")).map((n) => n.id);
  // building lobbies and the venues (access.js) are places to go inside for a while
  const lobbies = N.filter((n) => n.tag && (n.tag.startsWith("lobby:") || n.tag.startsWith("venue:"))).map((n) => n.id);
  const bars = N.filter((n) => n.tag === "rooftop-bar").map((n) => n.id);
  const subwayAll = N.filter((n) => n.kind === "subway");
  const deepest = subwayAll.length ? Math.min(...subwayAll.map((n) => n.level)) : 0;
  const subway = subwayAll.filter((n) => n.level === deepest).map((n) => n.id);
  const nearestStreet = (x, z) => nav.nearest(x, z, { level: 0, kinds: ["sidewalk", "corner"] });
  // a seat is reached from straight in front of it (the bench ends are barriers)
  const seats = props.seats.map((s) => ({ ...s, node: nearestStreet(s.x, s.z), taken: null, front: s.face.xz(s.t, Math.min(s.face.w / 2, 1.6)) }));
  const queues = props.queues.map((q) => ({ ...q, node: nearestStreet(q.slots[0][0], q.slots[0][1]), line: [] }));
  const perf = props.performer;
  const watch = perf ? perf.watch.map(([x, z]) => ({ x, z, node: nearestStreet(x, z), taken: null })) : [];
  const elevators = E.filter((e) => e.kind === "elevator");

  const stats = {
    crossings: { walk: 0, flash: 0, dont: 0 }, sit: 0, queue: 0, served: 0, watch: 0, inside: 0, bar: 0, barByElevator: 0,
    subway: 0, elevatorRides: 0, stairs: 0, maxOnCrosswalk: 0, plans: 0, noPath: 0, blockedMoves: 0, stuckRepaths: 0, blockedBy: {},
  };

  // ---- People
  const people = [];
  const kinds = [];
  for (const [k, share] of MIX) for (let i = 0; i < Math.round(COUNT * share); i++) kinds.push(k);
  if (perf) kinds.push("performer");
  while (kinds.length < COUNT) kinds.push("walker");
  const startEdges = E.filter((e) => e.kind === "walk" && !e.blocked && N[e.a].level === 0 && N[e.b].level === 0
    && street.includes(e.a) && street.includes(e.b));
  kinds.forEach((kind, id) => {
    const p = {
      id, kind, x: 0, y: SIDEWALK_Y, z: 0, level: 0, state: "walk", hidden: false,
      speed: SPEED[kind] * (0.9 + rand() * 0.2), lane: 0.25 + rand() * 0.45, laneCur: 0, push: 0, slow: 1,
      path: null, i: 0, s: 0, node: -1, edge: -1, goal: null, act: null, timer: 0, spot: null,
      yaw: rand() * 6.28, phase: rand() * 6.28, gait: 0, sit: 0, pose: 0, cw: null, cwRoad: false,
      waitCw: null, stuck: 0, mustAcc: kind === "wheelchair" || kind === "stroller", likesAcc: kind === "cane",
      usedElevator: false, perp: [0, 0], dir: [0, 1],
    };
    if (kind === "performer") {
      Object.assign(p, { x: perf.x, z: perf.z, yaw: perf.yaw, state: "perform", node: nearestStreet(perf.x, perf.z) });
    } else {
      const e = startEdges[Math.floor(rand() * startEdges.length)];
      const [a, b] = rand() < 0.5 ? [e.a, e.b] : [e.b, e.a];
      p.path = [a, b];
      p.node = a;
      p.s = rand() * e.length;
      p.edge = e.id;
      const k = p.s / e.length;
      p.x = N[a].x + (N[b].x - N[a].x) * k;
      p.z = N[a].z + (N[b].z - N[a].z) * k;
    }
    people.push(p);
  });

  // ---- Goals and paths
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const sameComp = (p, node, acc) => node >= 0 && (acc ? accComp : allComp)[node] === (acc ? accComp : allComp)[p.node];

  // what to do next: returns { node, type, act } or null
  function chooseGoal(p, acc) {
    const r = rand();
    const ok = (n) => sameComp(p, n, acc);
    const jog = p.kind === "jogger";
    const walkerish = p.kind === "walker" || p.kind === "cane";
    if (!jog) {
      if (r < 0.08 && bars.length) { const n = pick(bars); if (ok(n)) return { node: n, type: "bar" }; }
      if (r >= 0.08 && r < 0.18 && lobbies.length) { const n = pick(lobbies); if (ok(n)) return { node: n, type: "inside" }; }
      if (r >= 0.18 && r < 0.24 && subway.length) { const n = pick(subway); if (ok(n)) return { node: n, type: "subway" }; }
      if (r >= 0.24 && r < 0.36 && (walkerish || p.kind === "stroller")) {
        const s = seats.filter((q) => !q.taken && ok(q.node));
        if (s.length) { const seat = pick(s); seat.taken = p.id; return { node: seat.node, type: "sit", act: seat }; }
      }
      if (r >= 0.36 && r < 0.45) {
        const qs = queues.filter((q) => q.line.length < q.slots.length && ok(q.node));
        if (qs.length) { const q = pick(qs); q.line.push(p.id); return { node: q.node, type: "queue", act: q }; }
      }
      if (r >= 0.45 && r < 0.53) {
        const w = watch.filter((q) => !q.taken && ok(q.node));
        if (w.length) { const spot = pick(w); spot.taken = p.id; return { node: spot.node, type: "watch", act: spot }; }
      }
    }
    // a sidewalk spot somewhere (joggers pick the farthest of a few)
    let best = null, far = -1;
    for (let k = 0; k < (jog ? 4 : 6); k++) {
      const n = pick(street);
      if (!ok(n) || n === p.node) continue;
      const d = Math.hypot(N[n].x - p.x, N[n].z - p.z);
      if (!jog) return { node: n, type: "street" };
      if (d > far) { far = d; best = n; }
    }
    return best !== null ? { node: best, type: "street" } : null;
  }

  function release(p) {
    const g = p.goal;
    if (!g || !g.act) return;
    if (g.type === "sit" || g.type === "watch") { if (g.act.taken === p.id) g.act.taken = null; }
    if (g.type === "queue") { const i = g.act.line.indexOf(p.id); if (i >= 0) g.act.line.splice(i, 1); }
  }

  function plan(p) {
    stats.plans++;
    if (p.node < 0) p.node = nearestStreet(p.x, p.z);
    for (let tries = 0; tries < 4; tries++) {
      const acc = p.mustAcc || (p.likesAcc && rand() < 0.85 && accComp[p.node] >= 0);
      const g = chooseGoal(p, acc);
      if (!g) continue;
      // some walkers going up take the stairs
      const stairs = !acc && (g.type === "bar" || N[g.node].level !== 0) && p.kind === "walker" && rand() < 0.3;
      if (stairs) for (const e of elevators) e.blocked = true;
      let path = nav.findPath(p.node, g.node, { accessible: acc });
      if (stairs) for (const e of elevators) e.blocked = false;
      if (!path && !p.mustAcc && acc) path = nav.findPath(p.node, g.node);
      if (!path) { stats.noPath++; p.goal = g; release(p); p.goal = null; continue; }
      p.goal = g;
      p.path = path;
      p.i = 0;
      p.s = 0;
      p.usedElevator = false;
      enterEdge(p);
      return true;
    }
    p.state = "idle";
    p.timer = 1 + rand() * 2;
    return false;
  }

  // ---- Crosswalks
  // the crosswalk the person is about to use: the current edge, or one just after a curb or ramp
  function crossingAhead(p) {
    for (let k = p.i; k < Math.min(p.path.length - 1, p.i + 3); k++) {
      const e = edgeOf(p.path[k], p.path[k + 1]);
      if (!e) return null;
      if (e.crosswalk) return { id: e.crosswalk, at: k };
      if (e.kind !== "curb" && e.kind !== "ramp") return null;
    }
    return null;
  }
  // meters from here to the far sidewalk of that crossing
  function crossingLength(p, at) {
    let m = 0;
    for (let k = p.i; k < p.path.length - 1 && k <= at + 3; k++) {
      const e = edgeOf(p.path[k], p.path[k + 1]);
      m += e.length;
      if (k > at && N[p.path[k + 1]].y >= SIDEWALK_Y - 0.05) break;
    }
    return m;
  }
  function canStart(p, cwId, meters) {
    const cw = cwById.get(cwId);
    if (!cw) return true;
    if (signals.walk(cw.walkWith) !== "walk") return false;
    // slow walkers start early in the walk phase, everyone else when there is time to finish
    const t = signals.local(cw.walkWith);
    return t < 4 || (30 - t) * p.speed >= meters;
  }
  function startCrossing(p, cwId) {
    const cw = cwById.get(cwId);
    const light = cw ? signals.walk(cw.walkWith) : "walk";
    monitor.checked("crossings");
    stats.crossings[light]++;
    if (light === "dont") monitor.report("dontWalk", { id: p.id, kind: p.kind, crosswalk: cwId });
    use.set(cwId, (use.get(cwId) || 0) + 1);
    stats.maxOnCrosswalk = Math.max(stats.maxOnCrosswalk, use.get(cwId));
    p.cw = cwId;
    p.cwRoad = false;
  }
  function endCrossing(p) {
    use.set(p.cw, Math.max(0, (use.get(p.cw) || 0) - 1));
    p.cw = null;
    p.cwRoad = false;
  }
  const aheadHas = (p, cwId) => {
    for (let k = p.i; k < p.path.length - 1; k++) { const e = edgeOf(p.path[k], p.path[k + 1]); if (e && e.crosswalk === cwId) return true; }
    return false;
  };

  // ---- Starting the next edge of the path
  function enterEdge(p) {
    const a = p.path[p.i], b = p.path[p.i + 1];
    if (b === undefined) { arrive(p); return; }
    const e = edgeOf(a, b);
    p.edge = e.id;
    p.s = 0;
    if (e.kind === "elevator") {
      p.state = "elevator"; p.hidden = true; p.timer = 4 + rand() * 4; p.usedElevator = true; stats.elevatorRides++;
      return;
    }
    if (e.kind === "stairs") {
      p.state = "stairs"; p.hidden = true; p.timer = e.length / Math.max(0.5, p.speed); stats.stairs++;
      return;
    }
    if (!p.cw) {
      const c = crossingAhead(p);
      if (c && !canStart(p, c.id, crossingLength(p, c.at))) {
        // wait at the corner, a little apart from the others
        p.state = "wait";
        p.waitCw = c;
        const ang = rand() * 6.28, r = 0.3 + rand() * 0.9;
        p.spot = [N[a].x + Math.cos(ang) * r, N[a].z + Math.sin(ang) * r];
        return;
      }
      if (c) startCrossing(p, c.id);
    }
    p.state = "walk";
    p.hidden = isLobbyEdge(e);
  }
  const isLobbyEdge = (e) => e.kind === "door" && ((N[e.a].tag || "").startsWith("lobby:") || (N[e.b].tag || "").startsWith("lobby:"));

  function arriveAtNode(p, n) {
    p.node = n;
    if (p.cw) {
      if (N[n].y < SIDEWALK_Y - 0.05) p.cwRoad = true;
      else if (p.cwRoad || !aheadHas(p, p.cw)) endCrossing(p);
    }
  }

  // reached the end of the path
  function arrive(p) {
    const g = p.goal;
    p.edge = -1;
    if (!g) { p.state = "plan"; return; }
    if (g.act) {
      p.state = "toSpot";
      p.via = g.act.front || null;
      p.spot = g.type === "queue" ? g.act.slots[Math.max(0, g.act.line.indexOf(p.id))] : [g.act.x, g.act.z];
      return;
    }
    if (g.type === "inside") { p.state = "inside"; p.hidden = true; p.timer = 8 + rand() * 20; stats.inside++; return; }
    if (g.type === "bar") {
      p.state = "bar"; p.timer = 30 + rand() * 50; stats.bar++;
      if (p.usedElevator) stats.barByElevator++;
      return;
    }
    if (g.type === "subway") { p.state = "subway"; p.hidden = p.level < 0; p.timer = 15 + rand() * 25; stats.subway++; return; }
    p.state = "idle";
    p.timer = rand() * 2;
    p.goal = null;
  }

  // ---- Moving, always tested against the barriers first
  // The same test as ctx.barriers.crosses, but only with the barriers in the grid cells the move
  // touches (there are a few thousand barriers, a move is a few centimeters)
  const CELL = 4;
  let grid = null, gridSize = -1;
  const cellKey = (i, j) => i * 100003 + j;
  function barrierGrid() {
    const list = ctx.barriers.list;
    if (list.length === gridSize) return grid;
    grid = new Map();
    gridSize = list.length;
    for (const bar of list) {
      const i0 = Math.floor(Math.min(bar.a[0], bar.b[0]) / CELL), i1 = Math.floor(Math.max(bar.a[0], bar.b[0]) / CELL);
      const j0 = Math.floor(Math.min(bar.a[1], bar.b[1]) / CELL), j1 = Math.floor(Math.max(bar.a[1], bar.b[1]) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = cellKey(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(bar);
      }
    }
    return grid;
  }
  function crosses(p, q, level) {
    const g = barrierGrid();
    const i0 = Math.floor(Math.min(p[0], q[0]) / CELL), i1 = Math.floor(Math.max(p[0], q[0]) / CELL);
    const j0 = Math.floor(Math.min(p[1], q[1]) / CELL), j1 = Math.floor(Math.max(p[1], q[1]) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      for (const bar of g.get(cellKey(i, j)) || []) if (bar.level === level && segmentsCross(p, q, bar.a, bar.b)) return bar;
    }
    return null;
  }
  function tryMove(p, x, z) {
    if (x === p.x && z === p.z) return true;
    const bar = crosses([p.x, p.z], [x, z], p.level);
    if (bar) {
      stats.blockedMoves++;
      const key = `${bar.kind}/${p.state}/${p.edge >= 0 ? E[p.edge].kind : "-"}`;
      stats.blockedBy[key] = (stats.blockedBy[key] || 0) + 1;
      return false;
    }
    p.x = x;
    p.z = z;
    return true;
  }
  // straight toward a point; true when there
  function moveTo(p, tx, tz, dt, speed) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const k = Math.min(1, (speed * dt) / d);
    if (tryMove(p, p.x + dx * k, p.z + dz * k)) {
      p.stuck = 0;
      if (d > 0.1) p.yawTo = Math.atan2(dx, dz);
    } else p.stuck += dt;
    return d < 0.05 + speed * dt;
  }

  function walkStep(p, dt) {
    const a = N[p.path[p.i]], b = N[p.path[p.i + 1]];
    const e = E[p.edge];
    const L = Math.max(0.01, Math.hypot(b.x - a.x, b.z - a.z));
    const dir = [(b.x - a.x) / L, (b.z - a.z) / L];
    p.dir = dir;
    p.perp = [-dir[1], dir[0]]; // the walker's right
    // keep right, pushed aside by people close by, inside the walkway
    const max = laneMax[e.id];
    const want = p.noLane === e.id ? 0 : Math.max(-max, Math.min(max, p.lane * Math.min(1, max / 0.5) + p.push));
    p.laneCur += Math.max(-0.8 * dt, Math.min(0.8 * dt, want - p.laneCur));
    if (Math.abs(p.laneCur) > max) p.laneCur = Math.sign(p.laneCur) * max;
    // the point on the edge, then the person chases it (so turns and lane changes are smooth)
    const target = (s) => [a.x + dir[0] * s + p.perp[0] * p.laneCur, a.z + dir[1] * s + p.perp[1] * p.laneCur];
    let [tx, tz] = target(p.s);
    if (Math.hypot(tx - p.x, tz - p.z) < 0.6) {
      p.s = Math.min(L, p.s + p.speed * p.slow * dt);
      [tx, tz] = target(p.s);
    }
    const there = moveTo(p, tx, tz, dt, p.speed * 1.5);
    if (p.stuck > 0) {
      // blocked: drop the side offset for this edge and step straight across to its middle line
      p.noLane = e.id;
      p.laneCur = 0;
      p.s = Math.max(0, Math.min(L, (p.x - a.x) * dir[0] + (p.z - a.z) * dir[1]));
      moveTo(p, a.x + dir[0] * p.s, a.z + dir[1] * p.s, dt, p.speed);
      if (p.stuck > 3) {
        // still stuck: go back to the last node and find another way
        stats.stuckRepaths++;
        p.stuck = 0;
        p.path = [p.path[p.i + 1], p.path[p.i]];
        p.i = 0;
        p.s = Math.max(0, L - p.s);
        p.edge = e.id;
        p.goal = null;
      }
    }
    const k = p.s / L;
    p.y = a.y + (b.y - a.y) * k;
    if (p.s >= L && there) {
      p.i++;
      arriveAtNode(p, p.path[p.i]);
      enterEdge(p);
    }
  }

  // ---- Separation: walkers step aside and slow down behind someone
  function separate() {
    for (const p of people) { p.push *= 0.9; p.slow = 1; }
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      if (p.hidden) continue;
      for (let j = i + 1; j < people.length; j++) {
        const q = people[j];
        if (q.hidden || q.level !== p.level) continue;
        const dx = p.x - q.x, dz = p.z - q.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 1.0) continue;
        const d = Math.sqrt(d2) || 0.01;
        for (const [m, o, sx, sz] of [[p, q, dx, dz], [q, p, -dx, -dz]]) {
          if (m.state !== "walk") continue;
          const side = sx * m.perp[0] + sz * m.perp[1];
          m.push += (side >= 0 ? 1 : -1) * (1 - d) * 0.25;
          const ahead = -(sx * m.dir[0] + sz * m.dir[1]);
          if (ahead > 0.2 && d < 0.9) {
            const same = o.state === "walk" ? o.dir[0] * m.dir[0] + o.dir[1] * m.dir[1] : 0;
            m.slow = Math.min(m.slow, same > 0.5 ? Math.min(1, o.speed / m.speed) * 0.9 : 0.6);
          }
        }
        // people standing in a group spread out a little
        if ((p.state === "wait" || p.state === "watch") && d < 0.55 && p.spot) { p.spot[0] += (dx / d) * 0.02; p.spot[1] += (dz / d) * 0.02; }
        if ((q.state === "wait" || q.state === "watch") && d < 0.55 && q.spot) { q.spot[0] -= (dx / d) * 0.02; q.spot[1] -= (dz / d) * 0.02; }
      }
    }
  }

  // ---- One step
  let time = 0;
  const planQueue = [];
  function step(dt) {
    if (!(dt > 0)) return; // calm: nobody moves
    dt = Math.min(dt, 0.1);
    time += dt;
    separate();
    // path searches, a few per step
    const t0 = now();
    let done = 0;
    for (const p of people) if (p.state === "plan" && !planQueue.includes(p)) planQueue.push(p);
    while (planQueue.length && (done < 2 || now() - t0 < PLAN_MS)) {
      const p = planQueue.shift();
      if (p.state !== "plan") continue;
      plan(p);
      done++;
    }
    for (const p of people) {
      const st = p.state;
      if (st === "walk") walkStep(p, dt);
      else if (st === "wait") {
        moveTo(p, p.spot[0], p.spot[1], dt, p.speed * 0.6);
        const c = p.waitCw;
        if (canStart(p, c.id, crossingLength(p, c.at))) { startCrossing(p, c.id); p.state = "walk"; p.waitCw = null; p.lane = 0.25 + rand() * 0.45; }
      } else if (st === "elevator" || st === "stairs") {
        p.timer -= dt;
        if (p.timer <= 0) {
          // out of the elevator or off the stairs: at the far node, on its level
          const n = N[p.path[p.i + 1]];
          p.x = n.x; p.y = n.y; p.z = n.z; p.level = n.level;
          p.i++;
          arriveAtNode(p, n.id);
          p.hidden = false;
          enterEdge(p);
        }
      } else if (st === "toSpot") {
        const g = p.goal;
        if (g.type === "queue") {
          const k = g.act.line.indexOf(p.id);
          p.spot = g.act.slots[Math.max(0, k)];
        }
        if (p.via) {
          if (moveTo(p, p.via[0], p.via[1], dt, p.speed * 0.8)) p.via = null;
        } else if (moveTo(p, p.spot[0], p.spot[1], dt, p.speed * 0.8)) {
          p.state = g.type;
          p.timer = g.type === "sit" ? 25 + rand() * 45 : g.type === "watch" ? 20 + rand() * 30 : 5 + rand() * 6;
          if (g.type === "sit") { stats.sit++; p.yawTo = g.act.yaw; }
          if (g.type === "queue") stats.queue++;
          if (g.type === "watch") stats.watch++;
        } else if (p.stuck > 4) { release(p); p.goal = null; p.state = "back"; }
      } else if (st === "sit" || st === "watch") {
        if (st === "watch" && perf) p.yawTo = Math.atan2(perf.x - p.x, perf.z - p.z);
        else p.yawTo = p.goal.act.yaw;
        moveTo(p, p.spot[0], p.spot[1], dt, 0.3);
        p.timer -= dt;
        if (p.timer <= 0) { release(p); p.state = "back"; p.via = p.goal.act.front || null; }
      } else if (st === "queue") {
        const q = p.goal.act;
        const k = q.line.indexOf(p.id);
        p.spot = q.slots[Math.max(0, k)];
        moveTo(p, p.spot[0], p.spot[1], dt, 0.8);
        p.yawTo = q.yaw;
        if (k === 0) p.timer -= dt; // only the one at the window gets served
        if (p.timer <= 0) { stats.served++; release(p); p.state = "back"; }
      } else if (st === "back") {
        // from a seat, queue or watching spot back to the walkway node
        const n = N[p.node];
        if (p.via) { if (moveTo(p, p.via[0], p.via[1], dt, p.speed * 0.8) || p.stuck > 4) p.via = null; }
        else if (moveTo(p, n.x, n.z, dt, p.speed * 0.8) || p.stuck > 4) { p.goal = null; p.state = "plan"; p.stuck = 0; }
      } else if (st === "inside" || st === "bar" || st === "subway" || st === "idle") {
        p.timer -= dt;
        if (p.timer <= 0) { p.hidden = p.level < 0; p.goal = null; p.state = "plan"; }
      } else if (st === "perform") {
        p.yawTo = perf.yaw + Math.sin(time * 0.4) * 0.6;
      }
      // after a goal is reached without an activity (street goals), plan next
      if (p.state === "walk" && !p.path) p.state = "plan";
    }
  }

  return { people, step, stats, use };
}

// ---- Figures
// Parts (aPart): 0 torso, 1 left leg, 2 right leg, 3 left arm, 4 right arm, 5 head (these move),
// 6 still legs, 7 metal, 8 white cane, 9 stroller cloth, 10 tires, 11 still arms.
// Feet at y = 0, facing +Z, 1.75 m tall (real size).
function boxPart(list, id, sx, sy, sz, x, y, z, rx = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.deleteAttribute("uv");
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(id), 1));
  list.push(g);
}
function wheelPart(list, id, r, w, x, y, z) {
  const g = new THREE.CylinderGeometry(r, r, w, 10);
  g.deleteAttribute("uv");
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(id), 1));
  list.push(g);
}
function standing(list) {
  boxPart(list, 0, 0.4, 0.6, 0.22, 0, 1.16, 0);
  boxPart(list, 1, 0.14, 0.86, 0.16, 0.095, 0.43, 0);
  boxPart(list, 2, 0.14, 0.86, 0.16, -0.095, 0.43, 0);
  boxPart(list, 3, 0.1, 0.64, 0.12, 0.255, 1.12, 0);
  boxPart(list, 4, 0.1, 0.64, 0.12, -0.255, 1.12, 0);
  boxPart(list, 5, 0.2, 0.24, 0.22, 0, 1.63, 0);
}
function figureGeometry(style) {
  const list = [];
  if (style === "wheelchair") {
    // the chair
    boxPart(list, 7, 0.46, 0.05, 0.44, 0, 0.5, 0);
    boxPart(list, 7, 0.44, 0.42, 0.04, 0, 0.76, -0.22, -0.1);
    boxPart(list, 7, 0.4, 0.04, 0.16, 0, 0.12, 0.38);
    for (const s of [-1, 1]) {
      wheelPart(list, 10, 0.3, 0.04, s * 0.29, 0.3, -0.06);
      wheelPart(list, 7, 0.26, 0.02, s * 0.315, 0.3, -0.06); // push rim
      wheelPart(list, 10, 0.07, 0.04, s * 0.2, 0.07, 0.3);
      boxPart(list, 7, 0.03, 0.4, 0.03, s * 0.2, 0.3, 0.28);
    }
    // the rider, seated
    boxPart(list, 0, 0.4, 0.56, 0.22, 0, 0.81, -0.08);
    boxPart(list, 5, 0.2, 0.24, 0.22, 0, 1.24, -0.06);
    for (const s of [-1, 1]) {
      boxPart(list, 6, 0.14, 0.14, 0.46, s * 0.1, 0.6, 0.12);
      boxPart(list, 6, 0.13, 0.44, 0.14, s * 0.1, 0.36, 0.33);
      boxPart(list, 11, 0.1, 0.5, 0.12, s * 0.26, 0.8, 0.0, -0.35);
    }
  } else if (style === "stroller") {
    standing(list);
    // the stroller in front, its handle where the pushing hands are
    boxPart(list, 7, 0.5, 0.04, 0.04, 0, 1.05, 0.6);
    for (const s of [-1, 1]) {
      boxPart(list, 7, 0.03, 0.7, 0.03, s * 0.23, 0.72, 0.78, -0.55);
      wheelPart(list, 10, 0.1, 0.04, s * 0.22, 0.1, 0.78);
      wheelPart(list, 10, 0.1, 0.04, s * 0.22, 0.1, 1.28);
    }
    boxPart(list, 9, 0.44, 0.32, 0.66, 0, 0.55, 1.05);
    boxPart(list, 9, 0.46, 0.3, 0.34, 0, 0.82, 0.86, 0.5);
  } else {
    standing(list);
    if (style === "cane") {
      // a long white cane from the right hand (arm held a bit forward) to the ground ahead
      const from = new THREE.Vector3(-0.255, 0.84, 0.21), to = new THREE.Vector3(-0.2, 0.02, 0.85);
      const len = from.distanceTo(to);
      const g = new THREE.BoxGeometry(0.022, len, 0.022);
      g.deleteAttribute("uv");
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
      g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      g.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(8), 1));
      list.push(g);
    }
  }
  return mergeGeometries(list, false);
}

// The walk cycle, added to MeshLambertMaterial's own shader (same idea as people.js)
const SHADER_COMMON = `#include <common>
  attribute float aPart;
  attribute vec4 aMove; // x walk phase, y gait (0 stand, 1 walk, 2 jog), z sit (0 to 1), w pose
  attribute vec4 aTone; // rgb trousers color, w skin shade
  uniform float uTime;
  float pAngle;
  float pPivot;
  float pBob;
  vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }`;

// pose: 0 free, 1 pushing a stroller, 2 holding a cane, 3 performing, 4 riding a wheelchair
const SHADER_NORMAL = `#include <beginnormal_vertex>
  {
    float gait = aMove.y;
    float jog = max(gait - 1.0, 0.0);
    float amp = min(gait, 1.0) * 0.45 + jog * 0.35;
    float w = gait > 1.5 ? 8.8 : 5.7;
    float cycle = uTime * w + aMove.x;
    float swing = sin(cycle) * amp;
    float isLeg = step(0.5, aPart) * step(aPart, 2.5);
    float isArm = step(2.5, aPart) * step(aPart, 4.5);
    float side = mod(aPart, 2.0) * 2.0 - 1.0; // left +1, right -1
    float pose = aMove.w;
    float push = step(0.5, pose) * step(pose, 1.5);
    float cane = step(1.5, pose) * step(pose, 2.5);
    float dance = step(2.5, pose) * step(pose, 3.5);
    float leg = swing * side;
    float arm = -swing * side * 0.8 - jog * 0.5 + sin(uTime * 1.3 + aMove.x) * 0.03;
    leg = mix(leg, -1.45, aMove.z);
    arm = mix(arm, -0.5, aMove.z);
    arm = mix(arm, -1.15, push);
    arm = mix(arm, side < 0.0 ? -0.35 : arm, cane);
    arm = mix(arm, -2.5 + sin(uTime * 4.0 + side * 1.7 + aMove.x) * 0.45, dance);
    float lean = (1.0 - isLeg - isArm) * jog * 0.15;
    pAngle = isLeg * leg + isArm * arm + lean * step(aPart, 5.5);
    pPivot = isArm > 0.5 ? 1.42 : 0.86;
    pBob = abs(cos(cycle)) * 0.035 * min(gait, 2.0) * step(pose, 3.5);
    objectNormal = rotX(objectNormal, pAngle);
  }`;

const SHADER_VERTEX = `#include <begin_vertex>
  transformed.y -= pPivot;
  transformed = rotX(transformed, pAngle);
  transformed.y += pPivot;
  transformed.y += pBob - 0.42 * aMove.z;`;

const SHADER_COLOR = `#include <color_vertex>
  #ifdef USE_INSTANCING_COLOR
    if ((aPart > 0.5 && aPart < 2.5) || abs(aPart - 6.0) < 0.5) vColor.xyz = aTone.xyz;
    if (abs(aPart - 5.0) < 0.5) vColor.xyz = mix(vec3(0.11, 0.045, 0.025), vec3(0.85, 0.57, 0.41), aTone.w);
    if (abs(aPart - 7.0) < 0.5) vColor.xyz = vec3(0.09, 0.09, 0.1);
    if (abs(aPart - 8.0) < 0.5) vColor.xyz = vec3(0.92, 0.92, 0.9);
    if (abs(aPart - 9.0) < 0.5) vColor.xyz = vec3(0.06, 0.09, 0.2);
    if (abs(aPart - 10.0) < 0.5) vColor.xyz = vec3(0.02, 0.02, 0.02);
  #endif`;

function lifeMaterial(uTime) {
  const material = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", SHADER_COMMON)
      .replace("#include <beginnormal_vertex>", SHADER_NORMAL)
      .replace("#include <begin_vertex>", SHADER_VERTEX)
      .replace("#include <color_vertex>", SHADER_COLOR);
  };
  material.customProgramCacheKey = () => "district-life-v1";
  return material;
}

const COATS = ["#2b2f3a", "#6b2a2a", "#2e4a6b", "#3d3d3d", "#7a5a2a", "#1f4d3a", "#8a8a8a", "#a33b2e", "#c9b79c", "#3a2b4d", "#d8d2c4", "#20262e"];
const PANTS = ["#1c2230", "#2a2a2a", "#3b4a63", "#5a4a3a", "#1a1a1a", "#6b6b6b"];
const STYLE = { walker: "walker", jogger: "walker", performer: "walker", wheelchair: "wheelchair", stroller: "stroller", cane: "cane" };

// ---- Meshes
export function build(ctx) {
  const sim = createPedestrianSim(ctx);
  ctx.pedestrians = sim; // props.js scares the pigeons with it
  const group = new THREE.Group();
  group.name = "district-life";
  const uTime = { value: 0 };
  const material = lifeMaterial(uTime);
  const rand = mulberry32(55);
  const c = new THREE.Color();
  const look = sim.people.map((p) => {
    const coat = p.kind === "jogger" ? ["#e8432e", "#2fb8e8", "#f2d22e"][p.id % 3] : COATS[Math.floor(rand() * COATS.length)];
    const pants = p.kind === "jogger" ? "#151515" : PANTS[Math.floor(rand() * PANTS.length)];
    c.set(coat).multiplyScalar(0.8 + rand() * 0.3);
    const coatRGB = [c.r, c.g, c.b];
    c.set(pants);
    return { coat: coatRGB, tone: [c.r, c.g, c.b, rand()] };
  });

  const meshes = {};
  for (const style of ["walker", "wheelchair", "stroller", "cane"]) {
    const list = sim.people.filter((p) => STYLE[p.kind] === style);
    const max = Math.max(1, list.length);
    const geo = figureGeometry(style);
    const move = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const tone = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aMove", move);
    geo.setAttribute("aTone", tone);
    const mesh = new THREE.InstancedMesh(geo, material, max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.name = `district-life-${style}`;
    group.add(mesh);
    meshes[style] = { mesh, list, move, tone };
  }

  const POSE = { stroller: 1, cane: 2, performer: 3, wheelchair: 4 };
  const draw = (dt) => {
    for (const { mesh, list, move, tone } of Object.values(meshes)) {
      const mat = mesh.instanceMatrix.array, col = mesh.instanceColor.array;
      let k = 0;
      for (const p of list) {
        // smooth turns and gait
        if (p.state === "walk" && p.dir) p.yawTo = Math.atan2(p.dir[0], p.dir[1]);
        if (p.yawTo !== undefined) {
          let d = p.yawTo - p.yaw;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          p.yaw += d * Math.min(1, dt * 6);
        }
        const moving = p.state === "walk" || p.state === "toSpot" || p.state === "back";
        const gaitTo = p.kind === "wheelchair" ? 0 : p.state === "perform" ? 0.6 : moving ? (p.kind === "jogger" ? 2 : 1) * (p.slow < 0.7 ? 0.7 : 1) : 0;
        p.gait += (gaitTo - p.gait) * Math.min(1, dt * 5);
        p.sit += ((p.state === "sit" ? 1 : 0) - p.sit) * Math.min(1, dt * 3);
        if (p.hidden) continue;
        const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw);
        const o = k * 16;
        mat[o] = cs; mat[o + 1] = 0; mat[o + 2] = -sn; mat[o + 3] = 0;
        mat[o + 4] = 0; mat[o + 5] = 1; mat[o + 6] = 0; mat[o + 7] = 0;
        mat[o + 8] = sn; mat[o + 9] = 0; mat[o + 10] = cs; mat[o + 11] = 0;
        mat[o + 12] = p.x; mat[o + 13] = p.y; mat[o + 14] = p.z; mat[o + 15] = 1;
        const lk = look[p.id];
        col[k * 3] = lk.coat[0]; col[k * 3 + 1] = lk.coat[1]; col[k * 3 + 2] = lk.coat[2];
        move.array[k * 4] = p.phase; move.array[k * 4 + 1] = p.gait; move.array[k * 4 + 2] = p.sit; move.array[k * 4 + 3] = POSE[p.kind] || 0;
        tone.array.set(lk.tone, k * 4);
        k++;
      }
      mesh.count = k;
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor, move, tone]) attr.needsUpdate = true;
    }
  };
  draw(0);

  return {
    group,
    sim,
    update(dt) {
      if (!(dt > 0)) return; // calm: nobody moves
      const step = Math.min(dt, 0.1);
      sim.step(step);
      uTime.value += step;
      draw(step);
    },
    setNight() {},
  };
}
