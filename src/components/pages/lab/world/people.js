// People for the harbor world: tourists, walkers, joggers and bench sitters.
// buildPeople(shared) returns { group, ready, update(dt, view), setQuality(q), setNight(n) }.
//
// Where they are (and only there):
//   - Liberty Island: on the Fort Wood terrace around the statue and along the island's shore walk
//   - the Battery: the waterfront promenade of lower Manhattan (plus two Battery Park City stretches)
//   - the Brooklyn Bridge promenade (the raised walkway in the middle of the deck)
//   - the Manhattan Bridge walkway (south side of the roadway)
//   - Central Park paths (OpenStreetMap footways, see public/world/nyc/central_park_paths.json)
//
// How it works:
//   - One InstancedMesh for everybody, one low-poly figure (6 boxes, 72 triangles).
//   - Arms and legs swing in the vertex shader. Each person has a phase (so nobody is in step),
//     a gait (0 stand, 1 walk, 2 jog), a sit amount and a pose (taking a photo, or the torch pose).
//   - Each person is a small state machine (walk, idle, photo, sit) with random timers. Some stroll
//     back and forth on a short stretch, others walk a whole path end to end.
//   - Only people within NEAR meters of the camera are simulated and drawn. The ones that are drawn
//     are packed at the front of the instance buffer and mesh.count is cut to that number.
//   - Lighting is MeshLambertMaterial (so the scene lights and fog dim them like everything else),
//     with the walk cycle added through onBeforeCompile.
// The group must stay at the world origin (positions are world meters).
import * as THREE from "three";
import { MANHATTAN_BRIDGE_BUILT, MANHATTAN_BRIDGE_WALK } from "./traffic.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { toXZ, mulberry32, pointInPolygon, BRIDGE, bridgeRoadY, loadJSON, LAND_Y } from "./geo.js";

// The node test (verify-people.mjs) imports pointInPolygon from this file
export { pointInPolygon };

// The figure is 1.75 m tall. From 100+ m up a real-size person is a speck, so they are drawn
// bigger. 1.6 is the default; the lead can raise it (2 is still believable from the air).
export const SCALE = 1.6;

const PATHS_URL = "/world/nyc/central_park_paths.json";
const PARK_URL = "/world/nyc/central_park.json";
const NEAR = 1500; // people farther than this from the camera are not simulated or drawn
const SEED = 20261225; // seed for the crowd, so it is the same on every visit
const NEAR2 = NEAR * NEAR; // squared, so the distance checks need no square root

// How many people per area (total 2700)
// No Manhattan Bridge model exists yet, so nobody walks there (they would stand in the air over
// the East River); see MANHATTAN_BRIDGE_BUILT in traffic.js
export const BUDGET = { park: 1500, liberty: 250, battery: 400, brooklyn: 400, manhattan: MANHATTAN_BRIDGE_BUILT ? 150 : 0 };
// Share of people kept at each graphics quality (0 full, 1 reduced, 2 low)
const QUALITY = [1, 0.6, 0.35];

// ---- the Brooklyn Bridge deck (BRIDGE and bridgeRoadY come from geo.js, shared with bridge.js) ----
const END = BRIDGE.half + BRIDGE.side; // midspan to anchorage face
const PROMENADE = 5.5 + 0.175; // promenade slab center is 5.5 m above the road, slab is 0.35 thick
const TOWER_GAP = 13.5; // the model has no walkway through the stone towers, walkers are hidden there

// ---- hand-made walkways ----

// Battery: shore vertices of the Manhattan outline in land_all.json, moved 8 m inland.
// The water is on the left of the point order (negative lane side), benches on the right.
const BATTERY_LINES = [
  [[2438.6, -1332.7], [2429.1, -1342.4], [2419.2, -1355], [2401.9, -1373.9], [2391.3, -1387.1], [2378.9, -1403],
    [2368.6, -1416.1], [2343.1, -1451.5], [2336.7, -1460.4], [2327.7, -1475], [2316.3, -1492.5], [2306.7, -1506.1],
    [2301.2, -1515.2], [2294.6, -1526], [2286.8, -1540.6], [2283, -1549], [2280.3, -1556.3], [2276.9, -1569],
    [2274.4, -1576.4], [2272.8, -1585.8], [2272.3, -1612], [2273.7, -1622.3], [2274, -1631.2]],
  [[2131.5, -1857.9], [2141.6, -1913.4], [2150, -1957.9]],
  [[2191.4, -2175.2], [2205.2, -2246.8], [2215.9, -2304], [2222.5, -2337.4], [2232.5, -2390.4], [2235.4, -2406.2],
    [2240.9, -2441.2], [2246.6, -2486.7], [2251.3, -2518], [2255.4, -2548.5]],
];

// Liberty Island shore walk: the island outline from land_all.json moved 9 m inland, kept only
// where it is 66 to 152 m from the statue (outside the Fort Wood star, which reaches 61 m)
const LIBERTY_LINES = [
  [[79.2, -43.8], [78, -32.5], [76.8, -21.2], [75.7, -9.9], [74.5, 1.4], [72.6, 12.4], [70.3, 23.2], [68, 34],
    [65.7, 44.8], [58.9, 52.7], [49.8, 59.2], [40.7, 65.6], [29.1, 68], [17.6, 70.5], [6.1, 71.1], [-5.2, 68.1],
    [-16.6, 65.1], [-23.7, 61.9]],
  [[-47, 47], [-57, 40.6], [-67, 34.2], [-77, 27.7], [-87, 21.3], [-96.9, 14.9], [-106.9, 8.5], [-116.9, 2.1],
    [-126.9, -4.3], [-136.9, -10.7], [-145.8, -18.2], [-148, -21.5]],
  [[-31.4, -147.6], [-20.7, -142.2], [-10.5, -136.4], [-1.1, -129.9], [8.3, -123.5], [17.7, -117], [27.1, -110.6],
    [36.5, -104.1], [45.9, -97.6], [51.8, -88], [57.8, -78.3], [63.8, -68.6], [69.7, -58.9], [75.7, -49.3], [81.7, -39.6]],
];
// The Fort Wood terrace: the flat top of the star fort around the pedestal, 7.7 m above the
// statue's ground (2.5), from about 22 m (pedestal foot) out to 40 m (inner corners of the star)
const TERRACE_Y = 2.5 + 7.7;
const TERRACE_R = 32;

// Manhattan Bridge roadway (from traffic.js), anchorage ramps to anchorage ramps; [lat, lon, height]
const MB_WALK = 11; // the walkway runs 11 m to the right (south side) of the road center

// ---- paths ----
// A path is a polyline with heights: pts = [x, y, z, x, y, z, ...] and cum = distance along it.
// laneMin / laneMax: how far people may step to each side (right of the point order is +).
// bench: side for benches (+1 / -1), 0 for none, "any" for either side.
function makePath(points, opts) {
  const n = points.length;
  const pts = new Float64Array(n * 3);
  const cum = new Float64Array(n);
  points.forEach((p, i) => {
    pts.set(p, i * 3);
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(p[0] - points[i - 1][0], p[2] - points[i - 1][2]);
  });
  let length = cum[n - 1];
  if (opts.closed) length += Math.hypot(points[0][0] - points[n - 1][0], points[0][2] - points[n - 1][2]);
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  points.forEach((p) => {
    box.x0 = Math.min(box.x0, p[0]); box.x1 = Math.max(box.x1, p[0]);
    box.z0 = Math.min(box.z0, p[2]); box.z1 = Math.max(box.z1, p[2]);
  });
  return { pts, cum, n, length, box, closed: false, hide: [], laneMin: -1, laneMax: 1, bench: 0, ...opts };
}

// Point and direction at distance s along a path. seg is a starting guess (the person's last
// segment), so a walk step only looks at one or two segments. Writes into out, returns the segment.
function sample(path, s, seg, out) {
  const { pts, cum, n } = path;
  if (path.closed) s = ((s % path.length) + path.length) % path.length;
  else s = Math.min(Math.max(s, 0), cum[n - 1]);
  let i = Math.min(Math.max(seg, 0), n - 1);
  const segs = path.closed ? n : n - 1;
  const segEnd = (k) => (k + 1 < n ? cum[k + 1] : path.length);
  while (i < segs - 1 && s > segEnd(i)) i++;
  while (i > 0 && s < cum[i]) i--;
  const j = (i + 1) % n;
  const segLen = segEnd(i) - cum[i] || 1e-6;
  const t = Math.min(Math.max((s - cum[i]) / segLen, 0), 1);
  const ax = pts[i * 3], ay = pts[i * 3 + 1], az = pts[i * 3 + 2];
  const bx = pts[j * 3], by = pts[j * 3 + 1], bz = pts[j * 3 + 2];
  out.x = ax + (bx - ax) * t;
  out.y = ay + (by - ay) * t;
  out.z = az + (bz - az) * t;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  out.tx = (bx - ax) / len;
  out.tz = (bz - az) / len;
  return i;
}

// Build every walkway. park is the paths JSON (may be null if it failed to load).
function buildPaths(parkPaths) {
  const paths = { park: [], liberty: [], battery: [], brooklyn: [], manhattan: [] };

  // Liberty: the terrace ring (closed loop) and the shore walk
  const ring = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ring.push([Math.cos(a) * TERRACE_R, TERRACE_Y, Math.sin(a) * TERRACE_R]);
  }
  paths.liberty.push(makePath(ring, { area: "liberty", closed: true, laneMin: -4.5, laneMax: 4.5, terrace: true }));
  LIBERTY_LINES.forEach((l) => {
    paths.liberty.push(makePath(l.map(([x, z]) => [x, LAND_Y, z]), { area: "liberty", laneMin: -2.5, laneMax: 2.5 }));
  });

  // Battery promenade: people stay 2 m or more from the railing side, benches on the inland side
  BATTERY_LINES.forEach((l) => {
    paths.battery.push(makePath(l.map(([x, z]) => [x, LAND_Y, z]), { area: "battery", laneMin: -2, laneMax: 3, bench: 1 }));
  });

  // Brooklyn Bridge promenade, a straight line from the Manhattan anchorage to the Brooklyn one
  const mt = BRIDGE.manhattanTower, bt = BRIDGE.brooklynTower;
  const mid = { x: (mt.x + bt.x) / 2, z: (mt.z + bt.z) / 2 };
  const ax = bt.x - mt.x, az = bt.z - mt.z;
  const al = Math.hypot(ax, az);
  const bb = [];
  const reach = END - 3;
  for (let x = -reach; x <= reach + 0.01; x += 4) {
    bb.push([mid.x + (ax / al) * x, bridgeRoadY(x) + PROMENADE, mid.z + (az / al) * x]);
  }
  // Hidden stretches where the promenade would pass through the stone towers
  const hide = [-BRIDGE.half, BRIDGE.half].map((tx) => [tx + reach - TOWER_GAP, tx + reach + TOWER_GAP]);
  paths.brooklyn.push(makePath(bb, { area: "brooklyn", laneMin: -2, laneMax: 2, hide, jog: true }));

  // Manhattan Bridge walkway: the road center smoothed like traffic.js, then moved 11 m to the right
  const ctrl = MANHATTAN_BRIDGE_WALK.map(([lat, lon, y]) => {
    const p = toXZ(lat, lon);
    return new THREE.Vector3(p.x, y, p.z);
  });
  const curve = new THREE.CatmullRomCurve3(ctrl, false, "centripetal");
  const center = curve.getSpacedPoints(Math.ceil(curve.getLength() / 4));
  const walk = center.map((p, i) => {
    const a = center[Math.max(0, i - 1)], b = center[Math.min(center.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1;
    return [p.x - (tz / l) * MB_WALK, p.y, p.z + (tx / l) * MB_WALK];
  });
  paths.manhattan.push(makePath(walk, { area: "manhattan", laneMin: -1.4, laneMax: 1.4, jog: true }));

  // Central Park: every OSM path from the JSON (flat x, z lists)
  if (parkPaths && parkPaths.paths) {
    parkPaths.paths.forEach((flat) => {
      const pts = [];
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], LAND_Y, flat[i + 1]]);
      if (pts.length > 1) paths.park.push(makePath(pts, { area: "park", laneMin: -1.2, laneMax: 1.2, bench: "any", jog: true }));
    });
  }
  return paths;
}

// ---- clothes and skin ----
// Winter coats in the city: mostly dark and neutral, a few bright ones. Joggers wear brighter tops.
const COATS = ["#1f2a44", "#16181c", "#3a3d42", "#6b5b45", "#a8834f", "#7a1f24", "#2f4a34", "#8a8d90", "#b23a2e",
  "#d8c9a8", "#24507a", "#5a2f4f", "#c9a227", "#e0e0dc", "#3f6f6a", "#d0632a"];
const SPORT = ["#e83f6f", "#2fbf71", "#f2c80f", "#2a9df4", "#ff7a1a", "#f4f4f4", "#7d3cff"];
const PANTS = ["#1c2230", "#2b3a55", "#141414", "#4a4a4a", "#6f6550", "#3b3226", "#2d2d33"];

// ---- the crowd (plain data, no three.js objects, so the node test can run it) ----

// A water hole lookup for the park (lakes, the Reservoir, fountains), with bounding boxes for speed
function waterTest(park) {
  if (!park || !park.holes) return () => false;
  const holes = park.holes.filter((h) => h.kind === "water" && h.points && h.points.length > 2).map((h) => {
    const xs = h.points.map((p) => p[0]), zs = h.points.map((p) => p[1]);
    return { pts: h.points, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  return (x, z) => holes.some((h) => x >= h.x0 && x <= h.x1 && z >= h.z0 && z <= h.z1 && pointInPolygon(x, z, h.pts));
}

// Spot of a person right now (path point plus the sideways lane offset)
const _o = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
function placeOn(p, s, lane, out) {
  p.seg = sample(p.path, s, p.seg, out);
  out.x += -out.tz * lane;
  out.z += out.tx * lane;
  return out;
}

// Pick a path from a list, longer paths more often
function pickPath(list, rand) {
  const total = list.reduce((sum, p) => sum + p.length, 0);
  let r = rand() * total;
  for (const p of list) { r -= p.length; if (r <= 0) return p; }
  return list[list.length - 1];
}

const between = (rand, a, b) => a + rand() * (b - a);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

// Create every person. data = { paths: central_park_paths.json, park: central_park.json }, both optional.
export function createCrowd(data = {}, seed = SEED, budget = BUDGET) {
  const rand = mulberry32(seed);
  const paths = buildPaths(data.paths);
  const inWater = waterTest(data.park);
  const boundary = data.park && data.park.boundary;
  const people = [];

  for (const area of Object.keys(budget)) {
    const list = paths[area];
    if (!list.length) continue;
    for (let k = 0; k < budget[area]; k++) {
      const jogs = list[0].jog && rand() < 0.15;
      const p = {
        id: people.length, area, jog: jogs, path: null, s: 0, seg: 0, dir: rand() < 0.5 ? 1 : -1,
        speed: jogs ? between(rand, 2.5, 3) : between(rand, 1.2, 1.5),
        mode: "loop", a: 0, b: 0, state: "walk", timer: 0,
        lane: 0, laneTarget: 0, keepRight: between(rand, 0.3, 1),
        x: 0, y: 0, z: 0, yaw: 0, faceYaw: 0, hidden: false,
        // shader values: walk phase, gait, sit, pose (eased toward the targets each step)
        phase: rand() * Math.PI * 2, gait: 1, sit: 0, pose: 0, gaitT: 1, sitT: 0, poseT: 0,
        luck: rand(), t: 0,
        coat: jogs ? SPORT[Math.floor(rand() * SPORT.length)] : COATS[Math.floor(rand() * COATS.length)],
        pants: PANTS[Math.floor(rand() * PANTS.length)], skin: rand(),
        shade: between(rand, 0.8, 1.1),
      };
      // Find a start spot that is dry and inside the park (other areas are always fine)
      for (let tries = 0; tries < 30; tries++) {
        p.path = pickPath(list, rand);
        p.s = rand() * p.path.length;
        p.seg = 0;
        placeOn(p, p.s, clamp(p.dir * p.keepRight, p.path.laneMin, p.path.laneMax), _o);
        if (area !== "park") break;
        if (!inWater(_o.x, _o.z) && (!boundary || pointInPolygon(_o.x, _o.z, boundary))) break;
      }
      p.x = _o.x; p.y = _o.y; p.z = _o.z;
      // Joggers and about 40 percent of walkers do long trips, the rest stroll a short stretch
      p.mode = jogs || rand() < 0.4 ? "trip" : "loop";
      if (p.path.closed && rand() < 0.5) p.mode = "trip";
      const half = between(rand, 15, 80);
      p.a = p.path.closed ? p.s - half : Math.max(0, p.s - half);
      p.b = p.path.closed ? p.s + half : Math.min(p.path.length, p.s + half);
      p.lane = clamp(p.dir * p.keepRight, p.path.laneMin, p.path.laneMax);
      p.laneTarget = p.lane;
      p.gait = p.gaitT = jogs ? 2 : 1;
      p.timer = between(rand, 2, 40);
      // Start some people mid activity, so the first frames do not look staged
      if (!jogs && rand() < 0.3) startActivity(p, rand, inWater);
      people.push(p);
    }
  }
  const crowd = { people, paths, rand, inWater, time: 0 };
  // One zero step puts everyone at their start spot
  people.forEach((p) => stepPerson(crowd, p, 0));
  return crowd;
}

// What a person does when the walk timer runs out
function startActivity(p, rand, inWater) {
  const r = rand();
  const area = p.area;
  if (p.jog) {
    // Joggers rarely stop: a short breather now and then
    if (r < 0.15) setState(p, "idle", between(rand, 3, 8), rand);
    else p.timer = between(rand, 20, 60);
    return;
  }
  // Chances per area: [photo, sit, idle], the rest keep walking
  const odds = { liberty: [0.45, 0, 0.4], battery: [0.3, 0.25, 0.35], park: [0, 0.3, 0.45] }[area] || [0, 0, 0.55];
  if (r < odds[0]) setState(p, "photo", between(rand, 4, 12), rand);
  else if (r < odds[0] + odds[1] && sitDown(p, rand, inWater)) setState(p, "sit", between(rand, 20, 90), rand);
  else if (r < odds[0] + odds[1] + odds[2]) setState(p, "idle", between(rand, 2, 20), rand);
  else p.timer = between(rand, 8, 40); // keep walking
}

// Pick a bench side; returns false if there is none (park benches never stand in a lake)
function sitDown(p, rand, inWater) {
  const path = p.path;
  let side = path.bench === "any" ? (rand() < 0.5 ? 1 : -1) : path.bench;
  if (!side) return false;
  const off = (side > 0 ? path.laneMax : path.laneMin) + side * 0.8;
  if (path.area === "park") {
    placeOn(p, p.s, off, _o);
    if (inWater(_o.x, _o.z)) {
      side = -side;
      const off2 = (side > 0 ? path.laneMax : path.laneMin) + side * 0.8;
      placeOn(p, p.s, off2, _o);
      if (inWater(_o.x, _o.z)) return false;
      p.laneTarget = off2;
    } else p.laneTarget = off;
  } else p.laneTarget = off;
  p.benchSide = side;
  return true;
}

// Enter a state with a timer, and set where the person faces
function setState(p, state, time, rand) {
  p.state = state;
  p.timer = time;
  p.gaitT = 0;
  p.sitT = state === "sit" ? 1 : 0;
  p.poseT = 0;
  const toStatue = Math.atan2(-p.x, -p.z); // facing the Statue of Liberty
  placeOn(p, p.s, 0, _o);
  const across = Math.atan2(-_o.tz, _o.tx); // facing the right side of the path
  if (state === "sit") {
    // Benches face the path (and at the Battery, the water beyond it)
    p.faceYaw = p.benchSide > 0 ? across + Math.PI : across;
  } else if (state === "photo") {
    // Take a photo of the statue, or stand with your back to it and do the torch pose
    const torch = rand() < 0.35;
    p.poseT = torch ? -1 : 1;
    p.faceYaw = torch ? toStatue + Math.PI : toStatue;
  } else if (state === "idle") {
    if (p.area === "brooklyn" || p.area === "manhattan" || p.area === "battery") {
      // Step to the rail and look out at the water and the skyline
      const side = p.area === "battery" ? -1 : (rand() < 0.5 ? 1 : -1);
      p.laneTarget = side > 0 ? p.path.laneMax : p.path.laneMin;
      p.faceYaw = side > 0 ? across : across + Math.PI;
      if (p.area === "battery" && rand() < 0.5) p.faceYaw = toStatue;
    } else if (p.area === "liberty") p.faceYaw = rand() < 0.5 ? toStatue : toStatue + Math.PI;
    else p.faceYaw = rand() * Math.PI * 2;
  }
}

// Shortest turn from angle a to angle b
function turn(a, b, maxStep) {
  let d = b - a;
  d = ((((d + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return a + clamp(d, -maxStep, maxStep);
}

const ease = (v, target, rate) => v + clamp(target - v, -rate, rate);

// Move one person forward by dt seconds
export function stepPerson(crowd, p, dt) {
  const { rand, inWater } = crowd;
  const path = p.path;
  p.timer -= dt;
  if (p.state === "walk") {
    p.s += p.dir * p.speed * dt;
    const endA = p.mode === "loop" ? p.a : 0;
    const endB = p.mode === "loop" ? p.b : path.length;
    if (path.closed && p.mode === "trip") {
      p.s = ((p.s % path.length) + path.length) % path.length;
    } else if (p.s >= endB || p.s <= endA) {
      // Reached the end of the stretch: turn around, often with a short pause first
      p.s = clamp(p.s, endA, endB);
      p.dir = -p.dir;
      p.laneTarget = clamp(p.dir * p.keepRight, path.laneMin, path.laneMax);
      // After a long trip, some walkers settle into a short stroll where they are
      if (p.mode === "trip" && !p.jog && rand() < 0.4) {
        const half = between(rand, 15, 80);
        p.a = Math.max(0, p.s - half); p.b = Math.min(path.length, p.s + half);
        if (path.closed) { p.a = p.s - half; p.b = p.s + half; }
        p.mode = "loop";
      }
      if (rand() < 0.5) setState(p, "idle", between(rand, 1.5, 6), rand);
    } else if (p.timer <= 0) startActivity(p, rand, inWater);
  } else if (p.timer <= 0) {
    // Done standing or sitting: walk on (maybe the other way)
    p.state = "walk";
    p.gaitT = p.jog ? 2 : 1;
    p.sitT = 0;
    p.poseT = 0;
    if (rand() < 0.4) p.dir = -p.dir;
    p.laneTarget = clamp(p.dir * p.keepRight, path.laneMin, path.laneMax);
    p.timer = between(rand, 10, 60);
  }

  // Ease the sideways lane, the gait, the sit and the pose so nothing snaps
  p.lane = ease(p.lane, p.laneTarget, (p.state === "walk" ? 0.6 : 1.2) * dt);
  p.gait = ease(p.gait, p.gaitT, 3 * dt);
  // Sit down only once the person has reached the bench; stand up right away
  const atBench = Math.abs(p.lane - p.laneTarget) < 0.15;
  p.sit = ease(p.sit, p.sitT > 0 && atBench ? 1 : 0, 2 * dt);
  p.pose = ease(p.pose, p.poseT, 2.5 * dt);
  if (dt === 0) { p.lane = p.laneTarget; p.gait = p.gaitT; p.sit = p.sitT; p.pose = p.poseT; }

  // Position, heading and the tower gaps on the Brooklyn Bridge
  placeOn(p, p.s, p.lane, _o);
  p.x = _o.x; p.y = _o.y; p.z = _o.z;
  const moving = p.state === "walk" || Math.abs(p.lane - p.laneTarget) > 0.3;
  const want = moving && p.state === "walk" ? Math.atan2(_o.tx * p.dir, _o.tz * p.dir) : p.faceYaw;
  p.yaw = dt === 0 ? want : turn(p.yaw, want, 4 * dt);
  p.hidden = false;
  for (const [h0, h1] of path.hide) if (p.s > h0 && p.s < h1) p.hidden = true;
}

// ---- the figure ----
// Parts (aPart): 0 torso, 1 left leg, 2 right leg, 3 left arm, 4 right arm, 5 head.
// Feet at y = 0, facing +Z, 1.75 m tall. Hips pivot at 0.86 m, shoulders at 1.42 m.
export function buildFigureGeometry() {
  const parts = [
    [0, 0.4, 0.6, 0.22, 0, 1.16, 0], // torso
    [1, 0.14, 0.86, 0.16, 0.095, 0.43, 0], // left leg
    [2, 0.14, 0.86, 0.16, -0.095, 0.43, 0], // right leg
    [3, 0.1, 0.64, 0.12, 0.255, 1.12, 0], // left arm
    [4, 0.1, 0.64, 0.12, -0.255, 1.12, 0], // right arm
    [5, 0.2, 0.24, 0.22, 0, 1.63, 0], // head
  ];
  const list = parts.map(([id, sx, sy, sz, x, y, z]) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.deleteAttribute("uv");
    g.translate(x, y, z);
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(id), 1));
    return g;
  });
  return mergeGeometries(list, false);
}

// The walk cycle, added to MeshLambertMaterial's own shader
const SHADER_COMMON = `#include <common>
  attribute float aPart;
  attribute vec4 aMove; // x walk phase, y gait (0 stand, 1 walk, 2 jog), z sit (0 to 1), w pose (+1 photo, -1 torch pose)
  attribute vec4 aTone; // rgb trousers color, w skin shade
  uniform float uTime;
  float pAngle;
  float pPivot;
  float pBob;
  vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }`;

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
    float photo = max(aMove.w, 0.0);
    float torch = max(-aMove.w, 0.0);
    // Legs swing, arms swing the other way (bent forward a bit when jogging, a small sway when still)
    float leg = swing * side;
    float arm = -swing * side * 0.8 - jog * 0.5 + sin(uTime * 1.3 + aMove.x) * 0.03;
    // Sitting: legs stick forward, hands rest on the lap
    leg = mix(leg, -1.45, aMove.z);
    arm = mix(arm, -0.5, aMove.z);
    // Photo: both hands up in front of the face. Torch pose: right arm straight up.
    arm = mix(arm, -1.55, photo);
    arm = mix(arm, side < 0.0 ? -2.95 : -0.9, torch);
    // Joggers lean forward a little (torso and head turn around the hips)
    float lean = (1.0 - isLeg - isArm) * jog * 0.15;
    pAngle = isLeg * leg + isArm * arm + lean;
    pPivot = isArm > 0.5 ? 1.42 : 0.86;
    pBob = abs(cos(cycle)) * 0.035 * min(gait, 2.0);
    objectNormal = rotX(objectNormal, pAngle);
  }`;

const SHADER_VERTEX = `#include <begin_vertex>
  transformed.y -= pPivot;
  transformed = rotX(transformed, pAngle);
  transformed.y += pPivot;
  transformed.y += pBob - 0.42 * aMove.z;`;

const SHADER_COLOR = `#include <color_vertex>
  #ifdef USE_INSTANCING_COLOR
    if (aPart > 0.5 && aPart < 2.5) vColor.xyz = aTone.xyz;
    if (aPart > 4.5) vColor.xyz = mix(vec3(0.11, 0.045, 0.025), vec3(0.85, 0.57, 0.41), aTone.w);
  #endif`;

function peopleMaterial(uTime) {
  const material = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", SHADER_COMMON)
      .replace("#include <beginnormal_vertex>", SHADER_NORMAL)
      .replace("#include <begin_vertex>", SHADER_VERTEX)
      .replace("#include <color_vertex>", SHADER_COLOR);
  };
  material.customProgramCacheKey = () => "people-walk-v1";
  return material;
}

// ---- put it together ----
export function buildPeople(shared) {
  // shared is not needed (the people have their own clock), it is taken to match the other modules
  const group = new THREE.Group();
  group.name = "people";
  const uTime = { value: 0 };
  const max = Object.values(BUDGET).reduce((a, b) => a + b, 0);

  const geometry = buildFigureGeometry();
  const move = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const tone = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aMove", move);
  geometry.setAttribute("aTone", tone);
  const mesh = new THREE.InstancedMesh(geometry, peopleMaterial(uTime), max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = "people-mesh";
  group.add(mesh);
  // The per instance buffers and how many numbers each person takes in them
  const buffers = [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3], [move, 4], [tone, 4]];

  let crowd = null;
  let quality = 0;
  let night = 0;
  let frame = 0;
  let busy = false;
  // Per person colors in linear space, filled once the crowd exists
  let coat = null, legs = null;
  // Each area's box (with the walkway heights), so a whole far area is skipped at once
  let areas = [];

  const ready = (async () => {
    // Shared, cached downloads (geo.js); a missing file just means no park people
    const grab = (url) => loadJSON(url).catch(() => null);
    const [paths, park] = await Promise.all([grab(PATHS_URL), grab(PARK_URL)]);
    crowd = createCrowd({ paths, park });
    const c = new THREE.Color();
    coat = new Float32Array(crowd.people.length * 3);
    legs = new Float32Array(crowd.people.length * 4);
    crowd.people.forEach((p, i) => {
      c.set(p.coat).multiplyScalar(p.shade);
      coat.set([c.r, c.g, c.b], i * 3);
      c.set(p.pants);
      legs.set([c.r, c.g, c.b, p.skin], i * 4);
    });
    areas = Object.keys(BUDGET).map((name) => {
      const list = crowd.paths[name];
      const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, y: 0 };
      list.forEach((path) => {
        box.x0 = Math.min(box.x0, path.box.x0 - 10); box.x1 = Math.max(box.x1, path.box.x1 + 10);
        box.z0 = Math.min(box.z0, path.box.z0 - 10); box.z1 = Math.max(box.z1, path.box.z1 + 10);
        box.y = Math.max(box.y, path.pts[1]);
      });
      return { name, box, people: crowd.people.filter((p) => p.area === name) };
    });
  })();

  const setQuality = (q) => { quality = q; };
  const setNight = (n) => { night = clamp(n, 0, 1); };

  const update = (dt, view) => {
    if (!crowd || !view) return;
    const cam = view.pos || view.position;
    // Nobody is drawn while the camera is under water
    if (cam.y < 0) { group.visible = false; return; }
    group.visible = true;
    const step = Math.min(dt, 0.1);
    crowd.time += step;
    uTime.value = crowd.time;
    frame += 1;
    // A fixed random share is kept: fewer on slow machines, about a third at night
    const keep = (QUALITY[quality] ?? 1) * (1 - night * 0.67);
    const mat = mesh.instanceMatrix.array, col = mesh.instanceColor.array;
    let k = 0, nearCount = 0;
    const s = SCALE;
    for (const area of areas) {
      // Skip the whole area if its box is out of range
      const b = area.box;
      const bx = Math.max(b.x0 - cam.x, 0, cam.x - b.x1), bz = Math.max(b.z0 - cam.z, 0, cam.z - b.z1);
      const by = Math.max(cam.y - b.y, 0);
      if ((bx * bx) + (bz * bz) + (by * by) > NEAR2) continue;
      for (let i = 0; i < area.people.length; i++) {
        const p = area.people[i];
        if (p.luck >= keep) continue;
        const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z;
        if ((dx * dx) + (dy * dy) + (dz * dz) > NEAR2) continue;
        nearCount += 1;
        // When a lot of people are near, each one moves every other frame (with twice the step)
        if (!busy || (i & 1) === (frame & 1)) {
          stepPerson(crowd, p, Math.min(crowd.time - p.t, 0.5));
          p.t = crowd.time;
        }
        if (p.hidden) continue;
        // Matrix: turn around Y by yaw, uniform scale, then move to the spot
        const c = Math.cos(p.yaw) * s, sn = Math.sin(p.yaw) * s;
        const o = k * 16;
        mat[o] = c; mat[o + 1] = 0; mat[o + 2] = -sn; mat[o + 3] = 0;
        mat[o + 4] = 0; mat[o + 5] = s; mat[o + 6] = 0; mat[o + 7] = 0;
        mat[o + 8] = sn; mat[o + 9] = 0; mat[o + 10] = c; mat[o + 11] = 0;
        mat[o + 12] = p.x; mat[o + 13] = p.y; mat[o + 14] = p.z; mat[o + 15] = 1;
        const id = p.id;
        col[k * 3] = coat[id * 3]; col[k * 3 + 1] = coat[id * 3 + 1]; col[k * 3 + 2] = coat[id * 3 + 2];
        move.array[k * 4] = p.phase; move.array[k * 4 + 1] = p.gait; move.array[k * 4 + 2] = p.sit; move.array[k * 4 + 3] = p.pose;
        tone.array.set(legs.subarray(id * 4, id * 4 + 4), k * 4);
        k += 1;
      }
    }
    busy = nearCount > 2000;
    mesh.count = k;
    // Only upload the part of each buffer that is in use
    for (const [attr, size] of buffers) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, Math.max(1, k) * size);
      attr.needsUpdate = true;
    }
  };

  return { group, ready, update, setQuality, setNight };
}
