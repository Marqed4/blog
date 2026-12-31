// Street props (Agent 4): carts, a bodega, a newsstand, hydrants, benches, street trees, a bike
// share dock, trash bags, a sidewalk shed, manhole steam and pigeons.
//
// Where things go: every sidewalk side of a block is a "face" (a strip from the curb to the
// building line). A prop sits at (t, d) on a face: t meters along it, d meters in from the curb.
// The strip next to the curb (d up to about 1.2 m) is the furniture zone; walkers keep to the middle.
// Every prop that takes up sidewalk space adds a barrier footprint, and a spot is only used when the
// footprint stays clear of every walkway edge and every other barrier, so no walking route is cut.
//
// Draw calls:
//   1 everything solid (one merged mesh with vertex colors)
//   1 signs (one canvas atlas, lit up at night)
//   1 manhole steam (soft points)
//   1 pigeons (instanced, wings flap in the shader)
//
// life.js reads the bench seats, the cart queues and the performer spot from ensureProps(ctx).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STREET_Y, SIDEWALK_Y, segmentsCross } from "./shared.js";
import { gridFrame, gridRoads } from "./streets.js";
import { mulberry32 } from "../geo.js";

const END_GAP = 10; // keep props this far from the ends of a face (corners, curb ramps, crosswalks)

// ---- Faces: the sidewalk strips along each block side
export function sidewalkFaces(layout) {
  const F = gridFrame(layout), R = gridRoads(layout, F);
  const faces = [];
  for (const sw of layout.sidewalks) {
    const box = (poly) => {
      const uv = poly.map(F.toUV);
      const us = uv.map((p) => p[0]), vs = uv.map((p) => p[1]);
      return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
    };
    const c = box(sw.polygon), b = box(sw.inner);
    const street = {};
    for (const side of sw.sides) {
      const st = R.byId[side.street];
      if (!st) continue;
      if (st.ave) street[st.at < (c.u0 + c.u1) / 2 ? "w" : "e"] = st;
      else street[st.at < (c.v0 + c.v1) / 2 ? "s" : "n"] = st;
    }
    const wu0 = (c.u0 + b.u0) / 2, wu1 = (c.u1 + b.u1) / 2, wv0 = (c.v0 + b.v0) / 2, wv1 = (c.v1 + b.v1) / 2;
    for (const f of ["s", "n", "w", "e"]) {
      const st = street[f];
      if (!st) continue;
      const alongU = f === "s" || f === "n";
      const curb = { s: c.v0, n: c.v1, w: c.u0, e: c.u1 }[f];
      const inSign = f === "s" || f === "w" ? 1 : -1; // d grows toward the building
      const w = Math.abs({ s: b.v0, n: b.v1, w: b.u0, e: b.u1 }[f] - curb);
      const lo = alongU ? wu0 : wv0, hi = alongU ? wu1 : wv1;
      // grid point of (t, d) and the world directions
      const uv = (t, d) => (alongU ? [t, curb + inSign * d] : [curb + inSign * d, t]);
      const along = alongU ? F.S : F.A;
      const inward = alongU ? [F.A[0] * inSign, F.A[1] * inSign] : [F.S[0] * inSign, F.S[1] * inSign];
      faces.push({
        id: `${sw.id}-${f}`, block: sw.block, side: f, street: st.id, ave: st.ave, w, lo, hi, along, inward, road: st,
        xz: (t, d) => F.toXZ(...uv(t, d)),
        // (t, d) of a world point on this face's frame
        local: ([x, z]) => {
          const [u, v] = F.toUV([x, z]);
          return alongU ? [u, (v - curb) * inSign] : [v, (u - curb) * inSign];
        },
      });
    }
  }
  return { faces, F, R };
}

// ---- Placing: rectangles on faces that must not cut any walkway edge or touch another barrier
function planner(ctx, faces) {
  const nav = ctx.nav;
  const edges0 = nav.edges.filter((e) => nav.nodes[e.a].level === 0 && nav.nodes[e.b].level === 0);
  const bars0 = ctx.barriers.list.filter((b) => b.level === 0);
  const taken = new Map(); // face id -> [[t0, t1, d0, d1]]
  const corners = (f, t0, t1, d0, d1) => [f.xz(t0, d0), f.xz(t1, d0), f.xz(t1, d1), f.xz(t0, d1)];
  const sides = (pts) => pts.map((p, i) => [p, pts[(i + 1) % 4]]);
  const inside = (f, p, t0, t1, d0, d1, pad) => {
    const [t, d] = f.local(p);
    return t > t0 - pad && t < t1 + pad && d > d0 - pad && d < d1 + pad;
  };
  // can a t0..t1 by d0..d1 box go here?
  const fits = (f, t0, t1, d0, d1, gap = 0.6) => {
    if (t0 < f.lo + END_GAP || t1 > f.hi - END_GAP || d1 > f.w - 0.05) return false;
    for (const r of taken.get(f.id) || []) if (t0 < r[1] + gap && t1 > r[0] - gap && d0 < r[3] + gap && d1 > r[2] - gap) return false;
    const segs = sides(corners(f, t0, t1, d0, d1));
    for (const e of edges0) {
      const a = nav.nodes[e.a], b = nav.nodes[e.b];
      for (const [p, q] of segs) if (segmentsCross(p, q, [a.x, a.z], [b.x, b.z])) return false;
      if (inside(f, [a.x, a.z], t0, t1, d0, d1, 0.3)) return false;
    }
    for (const bar of bars0) {
      if (inside(f, bar.a, t0, t1, d0, d1, 1) || inside(f, bar.b, t0, t1, d0, d1, 1)) return false;
      for (const [p, q] of segs) if (segmentsCross(p, q, bar.a, bar.b)) return false;
    }
    return true;
  };
  const take = (f, t0, t1, d0, d1) => {
    if (!taken.has(f.id)) taken.set(f.id, []);
    taken.get(f.id).push([t0, t1, d0, d1]);
  };
  // the first t near `want` (searching outward) where the box fits
  const find = (f, want, len, d0, d1, gap) => {
    for (let k = 0; k < 40; k++) {
      const t = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.5;
      if (fits(f, t - len / 2, t + len / 2, d0, d1, gap)) return t;
    }
    return null;
  };
  return { fits, take, find, corners, sides };
}

// ---- contribute: barriers for the props, and the spots life.js uses (plain data, no three.js)
// index.js does not call this yet (props is not in its CONTRIBUTORS list), so ensureProps runs it
// once from build() or from createPedestrianSim() and then blocks the nav edges again.
export function contribute(ctx) {
  if (ctx.props) return ctx.props;
  const { faces } = sidewalkFaces(ctx.layout);
  const rand = mulberry32(4242);
  const P = planner(ctx, faces);
  const items = []; // { type, face, t, d, yaw, ... } for build()
  const barriers0 = ctx.barriers.list.length;
  const block = (f, t0, t1, d0, d1, kind = "fence") => {
    P.take(f, t0, t1, d0, d1);
    for (const [a, b] of P.sides(P.corners(f, t0, t1, d0, d1))) ctx.barriers.add({ a, b, level: 0, kind, height: 1 });
  };
  const yawIn = (f) => Math.atan2(f.inward[0], f.inward[1]); // local +z points at the building
  const add = (type, f, t, d, extra = {}) => {
    const [x, z] = f.xz(t, d);
    const it = { type, face: f, t, d, x, z, yaw: yawIn(f), ...extra };
    items.push(it);
    return it;
  };
  const aves = faces.filter((f) => f.ave && f.hi - f.lo > 60);
  const wide = faces.filter((f) => !f.ave && f.w > 4.7 && f.hi - f.lo > 60); // 23rd St
  const narrow = faces.filter((f) => !f.ave && f.w <= 4.7 && f.hi - f.lo > 40);
  const mid = (f) => (f.lo + f.hi) / 2;
  const pickFace = (list, i) => list[((i % list.length) + list.length) % list.length];

  // Carts: a hot dog cart with an umbrella and a fruit cart, each with a queue along the sidewalk
  const queues = [];
  const cart = (type, list, i, want) => {
    for (let k = 0; k < list.length; k++) {
      const f = pickFace(list, i + k);
      const t = P.find(f, want(f), 2.0, 0.3, 1.15, 0.8);
      if (t === null) continue;
      block(f, t - 1.0, t + 1.0, 0.3, 1.15, "cart");
      add(type, f, t, 0.72);
      // queue: first spot beside the cart's window, the rest line up along the sidewalk
      const slots = [];
      for (let s = 0; s < 5; s++) slots.push(f.xz(t + 1.6 + s * 0.8, 1.75));
      const face = [-f.inward[0] * 0.6 - f.along[0] * 0.8, -f.inward[1] * 0.6 - f.along[1] * 0.8];
      queues.push({ type, x: f.xz(t, 0.7)[0], z: f.xz(t, 0.7)[1], slots, yaw: Math.atan2(face[0], face[1]), face: f });
      return;
    }
  };
  cart("hotdog", aves, 1, (f) => mid(f) - 12);
  cart("fruit", aves, 4, (f) => mid(f) + 15);

  // Newsstand kiosk on 23rd St (the wide sidewalk), a performer spot further along
  const lights = [];
  let performer = null;
  for (const f of wide) {
    const t = P.find(f, mid(f) - 20, 2.8, 0.3, 1.6, 1);
    if (t === null) continue;
    block(f, t - 1.4, t + 1.4, 0.3, 1.6, "kiosk");
    add("newsstand", f, t, 0.95);
    const [x, z] = f.xz(t, 0.95);
    lights.push(ctx.lights.add({ kind: "storefront", x, y: SIDEWALK_Y + 1.6, z, color: "#ffe0a8", intensity: 0.7, radius: 4, nightOnly: true }));
    lights.push(ctx.lights.add({ kind: "neon", x, y: SIDEWALK_Y + 2.75, z, color: "#5fe3ff", intensity: 1, radius: 3, nightOnly: true }));
    break;
  }
  for (const f of [...wide].reverse()) {
    const want = mid(f) + 18;
    if (want > f.hi - 25) continue;
    const d = f.w - 0.9;
    const [x, z] = f.xz(want, d);
    // watchers stand in a loose arc toward the curb
    const watch = [];
    for (let k = 0; k < 7; k++) {
      const a = -1.1 + (k / 6) * 2.2;
      watch.push(f.xz(want + Math.sin(a) * 2.6, d - Math.cos(a) * 2.3));
    }
    performer = { x, z, yaw: Math.atan2(-f.inward[0], -f.inward[1]), watch, face: f, t: want };
    add("performer", f, want, d);
    P.take(f, want - 3, want + 3, d - 2.6, f.w);
    break;
  }

  // Bodega on a cross street: awning, sign, and fruit crates by the door, where no other shop is
  let bodega = null;
  const shopLights = ctx.lights.byKind("storefront");
  for (const f of narrow) {
    for (let k = 0; k < 12 && !bodega; k++) {
      const want = f.lo + END_GAP + 4 + k * 8;
      if (want > f.hi - END_GAP - 4) break;
      const [x, z] = f.xz(want, f.w);
      if (shopLights.some((l) => Math.hypot(l.x - x, l.z - z) < 9)) continue;
      if (!P.fits(f, want - 3.2, want + 3.2, f.w - 0.75, f.w - 0.05, 0.5)) continue;
      // the crates take the building side of the sidewalk (the door stays open in the middle)
      block(f, want - 3.2, want - 1.0, f.w - 0.75, f.w - 0.05, "crates");
      block(f, want + 1.0, want + 3.2, f.w - 0.75, f.w - 0.05, "crates");
      bodega = add("bodega", f, want, f.w);
      const [sx, sz] = f.xz(want, f.w - 0.4);
      lights.push(ctx.lights.add({ kind: "storefront", x: sx, y: SIDEWALK_Y + 1.6, z: sz, color: "#ffd36b", intensity: 0.9, radius: 5, nightOnly: true }));
      const [nx, nz] = f.xz(want, f.w - 0.15);
      lights.push(ctx.lights.add({ kind: "neon", x: nx, y: SIDEWALK_Y + 3.35, z: nz, color: "#ff3a4a", intensity: 1, radius: 3, nightOnly: true }));
    }
    if (bodega) break;
  }

  // Bike share dock, bikes parallel to the curb in the furniture zone of an avenue
  for (let k = 0; k < aves.length; k++) {
    const f = pickFace(aves, 2 + k);
    const t = P.find(f, mid(f) + 2, 11.5, 0.3, 1.0, 0.8);
    if (t === null) continue;
    block(f, t - 5.75, t + 5.75, 0.3, 1.0, "dock");
    add("bikedock", f, t, 0.65);
    break;
  }

  // Sidewalk shed (scaffolding) over one stretch: posts at the curb and at the building line
  for (let k = 0; k < narrow.length; k++) {
    const f = pickFace(narrow, 3 + k);
    const len = 24, t0 = mid(f) - len / 2;
    if (t0 < f.lo + END_GAP || t0 + len > f.hi - END_GAP) continue;
    const posts = [];
    for (let s = 0; s <= len + 0.01; s += 3) {
      for (const d of [0.35, f.w - 0.2]) {
        if (P.fits(f, t0 + s - 0.1, t0 + s + 0.1, d - 0.1, d + 0.1, 0.1)) {
          block(f, t0 + s - 0.1, t0 + s + 0.1, d - 0.1, d + 0.1, "scaffold");
          posts.push([t0 + s, d]);
        }
      }
    }
    if (posts.length < 10) continue;
    add("shed", f, t0, 0, { len, posts });
    break;
  }

  // Benches in the furniture zone, seat facing the building, back to the street
  const seats = [];
  const benchFaces = [...aves, ...wide];
  for (let i = 0; i < 7; i++) {
    const f = pickFace(benchFaces, i * 3 + 1);
    const want = f.lo + END_GAP + 3 + rand() * (f.hi - f.lo - 2 * END_GAP - 6);
    const t = P.find(f, want, 1.9, 0.3, 0.95, 0.8);
    if (t === null) continue;
    // the back is the barrier; the seat side stays open so people can sit down
    P.take(f, t - 0.95, t + 0.95, 0.3, 0.95);
    const [a, b] = [f.xz(t - 0.95, 0.35), f.xz(t + 0.95, 0.35)];
    ctx.barriers.add({ a, b, level: 0, kind: "fence", height: 0.9 });
    for (const end of [-0.95, 0.95]) ctx.barriers.add({ a: f.xz(t + end, 0.35), b: f.xz(t + end, 0.8), level: 0, kind: "fence", height: 0.6 });
    add("bench", f, t, 0.62);
    for (const s of [-0.45, 0.45]) {
      const [x, z] = f.xz(t + s, 0.72);
      seats.push({ x, z, yaw: yawIn(f), face: f, t: t + s, taken: null });
    }
  }

  // Hydrants (one near the middle of most faces) and street trees in tree pits every ~9 m
  faces.forEach((f, i) => {
    if (f.hi - f.lo < 2 * END_GAP + 4) return;
    if (i % 3 !== 2) {
      const t = P.find(f, f.lo + END_GAP + 6 + rand() * 10, 0.4, 0.35, 0.75, 0.5);
      if (t !== null) { block(f, t - 0.2, t + 0.2, 0.35, 0.75, "hydrant"); add("hydrant", f, t, 0.55); }
    }
    // side streets are tree lined, the avenues have a few
    const gap = f.ave ? 26 : 14;
    for (let t = f.lo + END_GAP + 3 + rand() * 6; t < f.hi - END_GAP - 1; t += gap + rand() * 3) {
      if (!P.fits(f, t - 0.7, t + 0.7, 0.25, 1.05, 0.6)) continue;
      block(f, t - 0.7, t + 0.7, 0.25, 1.05, "treepit");
      add("tree", f, t, 0.65, { h: 5 + rand() * 2.5, r: 1.6 + rand() * 0.8, tone: rand() });
    }
  });

  // Trash bags piled at the curb (low, outside the walking lanes, so no barrier)
  for (let i = 0; i < 7; i++) {
    const f = pickFace(narrow, i * 2);
    const want = f.lo + END_GAP + 2 + rand() * (f.hi - f.lo - 2 * END_GAP - 4);
    const t = P.find(f, want, 1.8, 0.2, 0.85, 0.3);
    if (t === null) continue;
    P.take(f, t - 0.9, t + 0.9, 0.2, 0.85);
    const bags = [];
    for (let k = 0; k < 3 + Math.floor(rand() * 4); k++) bags.push([t - 0.7 + rand() * 1.4, 0.3 + rand() * 0.45, 0.26 + rand() * 0.14, rand()]);
    add("trash", f, t, 0.5, { bags });
  }

  // Manholes in the road, mid block, a little off the center line (steam comes out)
  const manholes = [];
  const { R } = sidewalkFaces(ctx.layout);
  const roads = [...R.sts.slice(1, 4), R.aves[0]];
  for (const road of roads) {
    const crossing = road.ave ? R.sts : R.aves;
    const ats = crossing.map((c) => c.at).sort((a, b) => a - b);
    const along = ats.length > 1 ? (ats[0] + ats[1]) / 2 + (rand() - 0.5) * 20 : (road.lo + road.hi) / 2;
    const off = (rand() - 0.5) * 2;
    const F = gridFrame(ctx.layout);
    const [x, z] = road.ave ? F.toXZ(road.at + off, along) : F.toXZ(along, road.at + off);
    manholes.push({ x, z });
  }

  // Pigeon flocks: on the walkway near the benches, the hot dog cart and the performer
  const flocks = [];
  const flockAt = (f, t) => {
    if (!f) return;
    const birds = [];
    for (let k = 0; k < 7; k++) {
      const bt = t + (rand() - 0.5) * 5, bd = Math.min(f.w - 0.5, 1.4 + rand() * (f.w - 1.9));
      birds.push(f.xz(bt, bd));
    }
    flocks.push({ face: f, t, birds });
  };
  if (queues[0]) flockAt(queues[0].face, queues[0].face.local([queues[0].x, queues[0].z])[0] - 5);
  if (seats[0]) flockAt(seats[0].face, seats[0].t + 4);
  if (performer) flockAt(performer.face, performer.t - 7);

  ctx.props = { items, seats, queues: queues.map((q) => ({ ...q, line: [] })), performer, manholes, flocks, lights, barriers: ctx.barriers.list.length - barriers0, faces };
  return ctx.props;
}

// Runs contribute once (if index.js did not) and blocks any edge the new barriers cut
export function ensureProps(ctx) {
  if (ctx.props) return ctx.props;
  const before = ctx.nav.edges.filter((e) => e.blocked).length;
  contribute(ctx);
  ctx.nav.applyBarriers(ctx.barriers);
  ctx.props.blockedEdges = ctx.nav.edges.filter((e) => e.blocked).length - before;
  return ctx.props;
}

// The bench seats (for life.js): { x, z, yaw } with yaw facing the way a sitter looks
export function benchSeats(ctx) {
  return ensureProps(ctx).seats;
}

// ---- Meshes
class Parts {
  constructor() {
    this.list = [];
    this.m = new THREE.Matrix4();
  }

  // add a geometry in a prop's local frame (x along, y up, z toward the building), in one color
  add(geo, color, base, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g.attributes.uv) g.deleteAttribute("uv");
    const local = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")).setPosition(x, y, z);
    g.applyMatrix4(this.m.copy(base).multiply(local));
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.list.push(g);
  }

  mesh(material) {
    return new THREE.Mesh(mergeGeometries(this.list, false), material);
  }
}

// Sign atlas: one canvas, each sign in its own row band (v from 0 at the bottom)
const SIGNS = {
  bodega: [0, 0.75, 1, 1],
  open: [0, 0.625, 0.4, 0.75],
  news: [0.4, 0.625, 1, 0.75],
  hotdog: [0, 0.5, 0.5, 0.625],
  fruit: [0.5, 0.5, 1, 0.625],
  bikes: [0, 0.375, 0.5, 0.5],
  window: [0.5, 0.375, 1, 0.5],
  mags: [0, 0.25, 0.5, 0.375],
  shed: [0.5, 0.25, 1, 0.375],
};

function signAtlas() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 1024;
  const g = c.getContext("2d");
  const rect = ([u0, v0, u1, v1]) => [u0 * 1024, (1 - v1) * 1024, (u1 - u0) * 1024, (v1 - v0) * 1024];
  const text = (key, bg, fg, words, font, sub) => {
    const [x, y, w, h] = rect(SIGNS[key]);
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = font;
    g.fillText(words, x + w / 2, y + h * (sub ? 0.4 : 0.52), w - 20);
    if (sub) { g.font = `bold ${Math.round(h * 0.2)}px Arial, sans-serif`; g.fillText(sub, x + w / 2, y + h * 0.8, w - 20); }
  };
  text("bodega", "#b3161f", "#ffd84a", "CORNER MOON DELI", "bold 120px Arial Black, Arial, sans-serif", "GROCERY  .  HOT FOOD  .  ATM");
  text("open", "#120608", "#ff3a4a", "OPEN 24 HRS", "bold 70px Arial, sans-serif");
  text("news", "#0f3550", "#5fe3ff", "PAPER LANTERN NEWS", "bold 66px Arial, sans-serif");
  text("hotdog", "#f4f1e6", "#c2261c", "HOT DOGS  PRETZELS", "bold 62px Arial, sans-serif");
  text("fruit", "#2f7a3a", "#fff6d0", "FRUTA FRESCA $1", "bold 66px Arial, sans-serif");
  text("bikes", "#ff7a1a", "#ffffff", "LOOP BIKES", "bold 80px Arial, sans-serif");
  // shop window: warm inside with shelves
  {
    const [x, y, w, h] = rect(SIGNS.window);
    g.fillStyle = "#f2c779"; g.fillRect(x, y, w, h);
    for (let r = 0; r < 4; r++) {
      g.fillStyle = "#6b4a2a"; g.fillRect(x, y + 16 + r * 30, w, 5);
      for (let k = 0; k < 26; k++) {
        g.fillStyle = ["#d23b2a", "#2a6bd2", "#f0e04a", "#3aa05a", "#ffffff"][(k * 7 + r * 3) % 5];
        g.fillRect(x + 8 + k * 19, y + 2 + r * 30, 12, 14);
      }
    }
  }
  // magazine rack: rows of covers
  {
    const [x, y, w, h] = rect(SIGNS.mags);
    g.fillStyle = "#2a2a2a"; g.fillRect(x, y, w, h);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 9; k++) {
      g.fillStyle = ["#e94b3c", "#f5d33a", "#2f8fd8", "#f2f2f2", "#9b59b6", "#3cb371"][(k * 5 + r * 2) % 6];
      g.fillRect(x + 6 + k * 56, y + 6 + r * 41, 48, 36);
    }
  }
  text("shed", "#2f5d3a", "#ffffff", "POST NO BILLS", "bold 56px Arial, sans-serif");
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// a flat sign quad in a prop's local frame, facing local -z (out toward the street) unless flipped
function signQuad(list, key, base, x, y, z, w, h, ry = 0) {
  const g = new THREE.PlaneGeometry(w, h);
  const [u0, v0, u1, v1] = SIGNS[key];
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
  g.applyMatrix4(new THREE.Matrix4().copy(base).multiply(new THREE.Matrix4().makeRotationY(ry + Math.PI).setPosition(x, y, z)));
  list.push(g.toNonIndexed());
}

export function build(ctx) {
  const props = ensureProps(ctx);
  const group = new THREE.Group();
  group.name = "district-props";
  const parts = new Parts();
  const signs = [];
  const B = new THREE.BoxGeometry(1, 1, 1);
  const box = (base, color, sx, sy, sz, x, y, z, ry = 0, rx = 0, rz = 0) => {
    const g = B.clone();
    g.scale(sx, sy, sz);
    parts.add(g, color, base, x, y, z, ry, rx, rz);
  };
  const cyl = (base, color, r0, r1, h, x, y, z, seg = 8, rx = 0, rz = 0) => parts.add(new THREE.CylinderGeometry(r0, r1, h, seg), color, base, x, y, z, 0, rx, rz);
  const frame = (it, y = SIDEWALK_Y) => new THREE.Matrix4().makeRotationY(it.yaw).setPosition(it.x, y, it.z);

  for (const it of props.items) {
    const M = frame(it);
    if (it.type === "hotdog" || it.type === "fruit") {
      // cart body on wheels, the long side along the curb (local x)
      box(M, it.type === "hotdog" ? "#c9ccd1" : "#2f7a3a", 1.8, 0.9, 0.75, 0, 0.75, 0);
      box(M, "#8b9096", 1.84, 0.06, 0.79, 0, 1.22, 0);
      for (const sx of [-0.65, 0.65]) cyl(M, "#1d1d1d", 0.22, 0.22, 0.08, sx, 0.22, -0.36, 10, 0, Math.PI / 2);
      box(M, "#3a3a3a", 0.08, 0.5, 0.08, -0.95, 0.5, 0);
      signQuad(signs, it.type, M, 0, 0.82, 0.38, 1.6, 0.4, Math.PI); // faces the walkway
      if (it.type === "hotdog") {
        // umbrella: a pole and a striped cone
        cyl(M, "#d8d8d8", 0.025, 0.025, 1.6, 0.6, 2.05, 0.1);
        parts.add(new THREE.ConeGeometry(1.15, 0.45, 8, 1, true), "#e8c02a", M, 0.6, 2.95, 0.1);
        parts.add(new THREE.ConeGeometry(1.16, 0.45, 8, 1, true), "#2a62b8", M, 0.6, 2.951, 0.1, Math.PI / 8);
        box(M, "#a33a1a", 0.6, 0.25, 0.4, -0.4, 1.38, 0); // grill
      } else {
        // fruit pile and a tarp roof
        const fruit = ["#e23b2a", "#f2a325", "#f5e04a", "#6cbf3a", "#7a3a8a"];
        for (let k = 0; k < 10; k++) box(M, fruit[k % 5], 0.3, 0.12, 0.3, -0.75 + (k % 5) * 0.37, 1.31 + Math.floor(k / 5) * 0.08, -0.17 + Math.floor(k / 5) * 0.32);
        for (const sx of [-0.85, 0.85]) cyl(M, "#cfcfcf", 0.02, 0.02, 1.1, sx, 1.8, 0);
        box(M, "#e9e3cf", 2.0, 0.04, 1.1, 0, 2.36, 0, 0, 0.12);
      }
    } else if (it.type === "newsstand") {
      box(M, "#1f5a4a", 2.7, 2.2, 1.25, 0, 1.1, 0);
      box(M, "#173f35", 2.9, 0.12, 1.45, 0, 2.26, 0);
      box(M, "#e8e2c8", 1.6, 0.8, 0.05, 0, 1.25, 0.64); // service window, on the walkway side
      signQuad(signs, "news", M, 0, 2.55, -0.62, 2.6, 0.42);
      signQuad(signs, "mags", M, 0, 0.75, 0.66, 2.3, 0.6, Math.PI);
      signQuad(signs, "news", M, 0, 2.55, 0.62, 2.6, 0.42, Math.PI);
    } else if (it.type === "bodega") {
      // a shop front on the building line: the frame, the window, an awning and a sign over it
      box(M, "#3b2a22", 6.8, 3.2, 0.3, 0, 1.6, 0.1);
      signQuad(signs, "window", M, -1.9, 1.35, -0.07, 2.5, 1.8);
      signQuad(signs, "window", M, 1.9, 1.35, -0.07, 2.5, 1.8);
      box(M, "#181412", 1.1, 2.3, 0.05, 0, 1.15, -0.06); // door
      box(M, "#b3161f", 6.6, 0.06, 1.5, 0, 2.95, -0.7, 0, -0.35);
      box(M, "#8e1018", 6.6, 0.28, 0.04, 0, 2.62, -1.42);
      signQuad(signs, "bodega", M, 0, 3.55, -0.08, 5.8, 0.9);
      signQuad(signs, "open", M, 1.9, 2.15, -0.08, 1.1, 0.34);
      // fruit and flower crates on stands by the window
      const crate = ["#e23b2a", "#f2a325", "#6cbf3a", "#ff6fb0", "#f5e04a"];
      for (const side of [-1, 1]) {
        box(M, "#6b4a2a", 2.1, 0.7, 0.65, side * 2.1, 0.35, -0.4);
        for (let k = 0; k < 4; k++) box(M, crate[(k + (side > 0 ? 2 : 0)) % 5], 0.45, 0.14, 0.5, side * 2.1 - 0.75 + k * 0.5, 0.78, -0.4, 0, -0.25);
      }
    } else if (it.type === "bikedock") {
      // a long base rail, a pay kiosk at one end, bikes parked along it
      box(M, "#3a3a3a", 11, 0.08, 0.3, 0, 0.04, 0.25);
      box(M, "#ff7a1a", 0.45, 1.6, 0.3, -5.5, 0.8, 0.25);
      signQuad(signs, "bikes", M, -5.5, 1.35, 0.09, 0.42, 0.32);
      for (let k = 0; k < 6; k++) {
        const bx = -4.2 + k * 1.75;
        box(M, "#ff7a1a", 0.15, 0.55, 0.12, bx + 0.75, 0.35, 0.25); // dock post
        if (k === 4) continue; // one empty dock
        for (const wx of [-0.55, 0.55]) parts.add(new THREE.TorusGeometry(0.31, 0.035, 4, 12), "#1e1e1e", M, bx + wx, 0.33, -0.05, Math.PI / 2);
        box(M, "#ff7a1a", 1.0, 0.07, 0.07, bx, 0.6, -0.05, 0, 0, 0.15);
        box(M, "#ff7a1a", 0.06, 0.45, 0.06, bx - 0.25, 0.55, -0.05, 0, 0, 0.3);
        box(M, "#ff7a1a", 0.06, 0.5, 0.06, bx + 0.45, 0.62, -0.05, 0, 0, -0.3);
        box(M, "#1e1e1e", 0.25, 0.06, 0.12, bx - 0.32, 0.82, -0.05);
        box(M, "#1e1e1e", 0.06, 0.06, 0.5, bx + 0.52, 0.95, -0.05);
        box(M, "#d9d9d9", 0.35, 0.18, 0.28, bx + 0.62, 0.8, -0.05); // basket
      }
    } else if (it.type === "shed") {
      // sidewalk shed: posts at both edges, a plywood deck at 3 m with a parapet
      const f = it.face;
      const deckY = 3.0;
      for (const [t, d] of it.posts) {
        const [x, z] = f.xz(t, d);
        const P0 = new THREE.Matrix4().makeRotationY(it.yaw).setPosition(x, SIDEWALK_Y, z);
        box(P0, "#2c5a3a", 0.12, deckY, 0.12, 0, deckY / 2, 0);
      }
      const [cx, cz] = f.xz(it.t + it.len / 2, f.w / 2);
      const S = new THREE.Matrix4().makeRotationY(it.yaw).setPosition(cx, SIDEWALK_Y, cz);
      const span = f.w - 0.4;
      box(S, "#c49a5a", it.len + 0.4, 0.12, span + 0.3, 0, deckY + 0.06, -0.08);
      box(S, "#2c5a3a", it.len + 0.4, 0.25, 0.15, 0, deckY - 0.1, -span / 2 - 0.05);
      box(S, "#2c5a3a", it.len + 0.4, 0.25, 0.15, 0, deckY - 0.1, span / 2 - 0.05);
      box(S, "#b08850", it.len + 0.4, 0.9, 0.05, 0, deckY + 0.55, -span / 2 - 0.2); // parapet
      for (let k = 0; k < 4; k++) signQuad(signs, "shed", S, -it.len / 2 + 3 + k * 6, deckY + 0.55, -span / 2 - 0.24, 2.2, 0.5);
      // lights under the deck (dim by day, registered for the night)
      for (let s = 2; s < it.len; s += 6) {
        const [lx, lz] = f.xz(it.t + s, f.w / 2);
        props.lights.push(ctx.lights.add({ kind: "streetlamp", x: lx, y: SIDEWALK_Y + deckY - 0.15, z: lz, color: "#fff1cf", intensity: 0.5, radius: 3, nightOnly: true }));
        box(new THREE.Matrix4().setPosition(lx, SIDEWALK_Y, lz), "#f4efe0", 0.5, 0.05, 0.12, 0, deckY - 0.05, 0);
      }
    } else if (it.type === "bench") {
      // seat facing the building (local +z), back toward the street
      box(M, "#5a3a22", 1.9, 0.06, 0.45, 0, 0.45, 0.1);
      box(M, "#5a3a22", 1.9, 0.4, 0.05, 0, 0.75, -0.18, 0, -0.15);
      for (const sx of [-0.85, 0.85]) box(M, "#2a2a2a", 0.06, 0.45, 0.5, sx, 0.22, 0.05);
    } else if (it.type === "hydrant") {
      cyl(M, "#c0281e", 0.12, 0.14, 0.6, 0, 0.3, 0);
      cyl(M, "#c0281e", 0.15, 0.15, 0.08, 0, 0.62, 0);
      parts.add(new THREE.SphereGeometry(0.12, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), "#c0281e", M, 0, 0.66, 0);
      cyl(M, "#c0281e", 0.05, 0.05, 0.36, 0, 0.45, 0, 6, 0, Math.PI / 2);
      cyl(M, "#d0a01e", 0.06, 0.06, 0.12, 0, 0.45, -0.12, 6, Math.PI / 2);
    } else if (it.type === "tree") {
      box(M, "#4a3826", 1.4, 0.04, 0.8, 0, 0.02, 0); // soil in the pit
      for (const [sx, sz, lx, lz] of [[1.4, 0.06, 0, -0.4], [1.4, 0.06, 0, 0.4], [0.06, 0.8, -0.7, 0], [0.06, 0.8, 0.7, 0]]) box(M, "#6d6a62", sx, 0.12, sz, lx, 0.06, lz);
      cyl(M, "#4f3b2a", 0.09, 0.14, it.h * 0.55, 0, it.h * 0.27, 0, 6);
      const leaf = new THREE.Color().setHSL(0.26 + it.tone * 0.06, 0.45, 0.24 + it.tone * 0.08);
      parts.add(new THREE.IcosahedronGeometry(it.r, 1), leaf, M, 0, it.h * 0.72, 0);
      parts.add(new THREE.IcosahedronGeometry(it.r * 0.75, 0), leaf.clone().offsetHSL(0, 0, 0.04), M, 0.4, it.h * 0.9, 0.2);
    } else if (it.type === "trash") {
      const f = it.face;
      for (const [t, d, r, s] of it.bags) {
        const [x, z] = f.xz(t, d);
        const Mb = new THREE.Matrix4().makeRotationY(s * 6).setPosition(x, SIDEWALK_Y, z);
        const g = new THREE.IcosahedronGeometry(r, 0);
        g.scale(1, 0.8, 1.1);
        parts.add(g, s < 0.75 ? "#151515" : "#d8d8d8", Mb, 0, r * 0.75, 0);
      }
    } else if (it.type === "performer") {
      // an open guitar case and a small speaker on the ground by the performer
      box(M, "#1a1a1a", 0.9, 0.1, 0.35, -0.8, 0.05, -0.6, 0.3);
      box(M, "#8a1a2a", 0.8, 0.02, 0.28, -0.8, 0.11, -0.6, 0.3);
      box(M, "#2b2b2b", 0.35, 0.5, 0.3, 0.9, 0.25, -0.1);
    }
  }
  // manhole covers (steam comes from these)
  for (const m of props.manholes) cyl(new THREE.Matrix4().setPosition(m.x, STREET_Y, m.z), "#3b3a37", 0.36, 0.36, 0.03, 0, 0.012, 0, 12);

  const solid = parts.mesh(new THREE.MeshLambertMaterial({ vertexColors: true }));
  solid.name = "district-props-solid";
  group.add(solid);

  // Signs: lit at night through the emissive map
  let signMat = null;
  if (signs.length) {
    const atlas = signAtlas();
    signMat = new THREE.MeshLambertMaterial({ map: atlas, emissiveMap: atlas, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.12, side: THREE.DoubleSide });
    const signMesh = new THREE.Mesh(mergeGeometries(signs, false), signMat);
    signMesh.name = "district-props-signs";
    group.add(signMesh);
  }

  const steam = buildSteam(props.manholes);
  group.add(steam.points);
  const pigeons = buildPigeons(props.flocks);
  group.add(pigeons.mesh);

  return {
    group,
    update(dt) {
      if (!(dt > 0)) return; // calm: steam and pigeons hold still
      const step = Math.min(dt, 0.1);
      steam.update(step);
      pigeons.update(step, ctx.pedestrians ? ctx.pedestrians.people : []);
    },
    setNight(n) {
      if (signMat) signMat.emissiveIntensity = 0.12 + n * 0.75;
      steam.setNight(n);
    },
  };
}

// ---- Steam: soft points rising from each manhole and fading out
function buildSteam(manholes) {
  const per = 18;
  const n = manholes.length * per;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  manholes.forEach((m, i) => {
    for (let k = 0; k < per; k++) {
      const j = i * per + k;
      pos.set([m.x, STREET_Y + 0.05, m.z], j * 3);
      seed[j] = (k + 0.37 * i) / per;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: { value: 0 }, uNight: { value: 0 }, uScale: { value: 900 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aSeed;
      uniform float uTime;
      uniform float uScale;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 0.16 + aSeed);
        float s = aSeed * 43.7;
        vec3 p = position;
        p.y += t * 4.2;
        p.x += sin(s) * 0.25 + t * t * 1.4 + sin(uTime * 0.7 + s) * 0.25 * t;
        p.z += cos(s) * 0.25 + t * 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.7 + t * 2.6) * uScale / max(1.0, -mv.z);
        vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - t) * 0.42;
      }`,
    fragmentShader: `
      uniform float uNight;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = dot(c, c) * 4.0;
        float a = vAlpha * (1.0 - smoothstep(0.2, 1.0, r));
        vec3 col = mix(vec3(0.92, 0.92, 0.9), vec3(0.42, 0.42, 0.46), uNight);
        gl_FragColor = vec4(col, a);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = "district-props-steam";
  points.frustumCulled = false;
  return {
    points,
    update(dt) { uniforms.uTime.value += dt; },
    setNight(n) { uniforms.uNight.value = n; },
  };
}

// ---- Pigeons: peck around, flutter off when a person comes within 2 m, land a little further on
// A pure step so it can be tested in node: stepPigeons(birds, people, dt, time)
export function makePigeons(flocks, seed = 77) {
  const rand = mulberry32(seed);
  const birds = [];
  for (const fl of flocks) {
    for (const [x, z] of fl.birds) {
      birds.push({ x, z, y: SIDEWALK_Y, home: [x, z], face: fl.face, state: "peck", t: 0, yaw: rand() * 6.28, phase: rand() * 6.28, from: null, to: null, dur: 0, rest: 0, flights: 0 });
    }
  }
  return { birds, rand, time: 0 };
}

export function stepPigeons(flock, people, dt) {
  const { birds, rand } = flock;
  flock.time += dt;
  for (const b of birds) {
    if (b.state === "fly") {
      b.t += dt;
      const k = Math.min(1, b.t / b.dur);
      b.x = b.from[0] + (b.to[0] - b.from[0]) * k;
      b.z = b.from[1] + (b.to[1] - b.from[1]) * k;
      b.y = SIDEWALK_Y + Math.sin(k * Math.PI) * b.lift;
      if (k >= 1) { b.state = "peck"; b.rest = 1.5; b.y = SIDEWALK_Y; }
      continue;
    }
    b.rest -= dt;
    // anyone close? (people on the street level only)
    let near = null;
    for (const p of people) {
      if (p.level !== 0 || p.hidden) continue;
      const dx = b.x - p.x, dz = b.z - p.z;
      if (dx * dx + dz * dz < 4) { near = p; break; }
    }
    if (near && b.rest <= 0) {
      // flutter off away from the person, to a new spot on the same sidewalk near home
      const f = b.face;
      const [t0] = f.local(b.home);
      const [tp] = f.local([near.x, near.z]);
      const [tb] = f.local([b.x, b.z]);
      const away = tb >= tp ? 1 : -1;
      let t = tb + away * (4 + rand() * 6);
      if (Math.abs(t - t0) > 12) t = t0 - away * (3 + rand() * 4);
      t = Math.max(f.lo + 3, Math.min(f.hi - 3, t));
      const d = Math.min(f.w - 0.4, 1.0 + rand() * (f.w - 1.4));
      b.from = [b.x, b.z];
      b.to = f.xz(t, d);
      b.dur = 1.2 + rand() * 0.8;
      b.lift = 1.6 + rand() * 2.2;
      b.t = 0;
      b.state = "fly";
      b.flights++;
      b.yaw = Math.atan2(b.to[0] - b.x, b.to[1] - b.z);
      continue;
    }
    // pecking: a slow shuffle and a turn now and then
    if (rand() < dt * 0.4) b.yaw += (rand() - 0.5) * 2;
    const sp = 0.12 * Math.max(0, Math.sin(flock.time * 0.8 + b.phase));
    b.x += Math.sin(b.yaw) * sp * dt;
    b.z += Math.cos(b.yaw) * sp * dt;
    // stay near the spot they landed on
    const hx = b.home[0] - b.x, hz = b.home[1] - b.z;
    if (hx * hx + hz * hz > 64) b.yaw = Math.atan2(hx, hz);
  }
}

function buildPigeons(flocks) {
  const flock = makePigeons(flocks);
  const n = Math.max(1, flock.birds.length);
  const parts = [];
  const part = (g, wing, color) => {
    const ng = g.toNonIndexed();
    ng.deleteAttribute("uv");
    const c = new THREE.Color(color);
    const cnt = ng.attributes.position.count;
    ng.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cnt * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    ng.setAttribute("aWing", new THREE.BufferAttribute(new Float32Array(cnt).fill(wing), 1));
    parts.push(ng);
  };
  const body = new THREE.BoxGeometry(0.13, 0.13, 0.3); body.translate(0, 0.13, 0);
  const head = new THREE.BoxGeometry(0.08, 0.08, 0.09); head.translate(0, 0.24, 0.15);
  const beak = new THREE.BoxGeometry(0.025, 0.025, 0.05); beak.translate(0, 0.23, 0.21);
  const tail = new THREE.BoxGeometry(0.1, 0.03, 0.12); tail.translate(0, 0.14, -0.2);
  const wl = new THREE.BoxGeometry(0.26, 0.015, 0.16); wl.translate(0.13 + 0.06, 0.18, -0.01);
  const wr = new THREE.BoxGeometry(0.26, 0.015, 0.16); wr.translate(-0.13 - 0.06, 0.18, -0.01);
  part(body, 0, "#7d8088"); part(head, 0, "#5d6070"); part(beak, 0, "#3a3a3a"); part(tail, 0, "#55585f");
  part(wl, 1, "#8a8e96"); part(wr, -1, "#8a8e96");
  const geo = mergeGeometries(parts, false);
  const flap = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aFlap", flap);
  const uTime = { value: 0 };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aWing;\nattribute vec2 aFlap;\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        if (abs(aWing) > 0.5) {
          // wings fold flat on the ground and beat in flight (turned around the body's long axis)
          float a = aFlap.x * sin(uTime * 26.0 + aFlap.y) * 0.9 * aWing;
          float c = cos(a), s = sin(a);
          vec3 p = transformed - vec3(0.0, 0.18, 0.0);
          transformed = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z) + vec3(0.0, 0.18, 0.0);
          transformed.x = mix(transformed.x * 0.35, transformed.x, aFlap.x);
        }`);
  };
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.name = "district-props-pigeons";
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const draw = () => {
    flock.birds.forEach((b, i) => {
      const flying = b.state === "fly";
      const peck = flying ? 0 : Math.max(0, Math.sin(flock.time * 4 + b.phase)) * 0.45;
      e.set(peck, b.yaw, 0, "YXZ");
      mesh.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q.setFromEuler(e), one));
      flap.setXY(i, flying ? 1 : 0, b.phase);
    });
    mesh.count = flock.birds.length;
    mesh.instanceMatrix.needsUpdate = true;
    flap.needsUpdate = true;
  };
  draw();
  return {
    mesh,
    flock,
    update(dt, people) {
      uTime.value += dt;
      stepPigeons(flock, people, dt);
      draw();
    },
  };
}
