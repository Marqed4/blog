// Debug overlay (Agent 2): shows the walkable network and what is wrong with it.
// Off by default. Shift+D toggles it, or set window.__districtDebug = true / false.
//   green lines    nav edges a wheelchair can use
//   orange lines   nav edges it cannot (curb steps, stairs)
//   red lines      nav edges blocked by a barrier
//   bright red     barriers, drawn 1 m above their level
//   pulsing red    unsafe spots: a roof node near the roof edge with no railing in between, or a
//                  street node near a drop (the subway opening, the cellar hole) with no guardrail
//   magenta        nodes with no accessible path to the main street network
// window.__districtAudit() returns the same findings as plain data.
// Built only when it is switched on (a few LineSegments and Points), not every frame.
import * as THREE from "three";
import { SIDEWALK_Y } from "./shared.js";
import { pointInPolygon } from "../geo.js";

// The debug overlay adds nothing to the network
export function contribute() {}

const ROOF_NEAR = 2.0; // a roof node this close to the roof edge needs a railing in between
const DROP_NEAR = 1.0; // a street node this close to a drop needs a guardrail in between

// ---- Small 2D helpers ([x, z] points)
function closestOnSeg(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [a[0] + t * dx, a[1] + t * dz];
}
// a point a little past q, going from p through q
const past = (p, q, d) => {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  return [q[0] + ((q[0] - p[0]) / L) * d, q[1] + ((q[1] - p[1]) / L) * d];
};

// Is there a barrier on the way from p to (just past) q? Also tries two rays 5 cm to each side,
// because a ray through the exact joint of two railing pieces counts as crossing neither
function guarded(barriers, p, q, level) {
  const t = past(p, q, 0.3);
  if (barriers.crosses(p, t, level)) return true;
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const nx = -(q[1] - p[1]) / L * 0.05, nz = (q[0] - p[0]) / L * 0.05;
  return !!(barriers.crosses(p, [t[0] + nx, t[1] + nz], level) && barriers.crosses(p, [t[0] - nx, t[1] - nz], level));
}

// ---- Accessible components: flood fill over edges a wheelchair can use and nothing blocks
function components(nav) {
  const comp = new Int32Array(nav.nodes.length).fill(-1);
  let count = 0;
  for (let i = 0; i < nav.nodes.length; i++) {
    if (comp[i] >= 0) continue;
    const stack = [i];
    comp[i] = count;
    while (stack.length) {
      const cur = stack.pop();
      for (const id of nav.adj[cur]) {
        const e = nav.edges[id];
        if (e.blocked || !e.accessible) continue;
        const o = nav.other(e, cur);
        if (comp[o] < 0) { comp[o] = count; stack.push(o); }
      }
    }
    count++;
  }
  return { comp, count };
}

// The drops on the street level: the subway opening and the cellar hole (from access.js's plan),
// as rings of [x, z] points
function streetDrops(ctx) {
  const plan = ctx.access, out = [];
  if (!plan) return out;
  const ring = (side, s0, s1, o0, o1) => [[s0, o0], [s1, o0], [s1, o1], [s0, o1]].map(([s, o]) => plan.xz(side.uv(s, o)));
  if (plan.subway) { const s = plan.subway; out.push({ name: "subway opening", ring: ring(s.side, s.s0, s.s1, s.o0, s.o1) }); }
  if (plan.closed) { const c = plan.closed, h = c.hole; out.push({ name: "cellar hole", ring: ring(c.side, h.s0, h.s1, h.o0, h.o1) }); }
  return out;
}

// Roof outlines by roof level: the building footprint under each level's nodes
function roofOutlines(ctx) {
  const byLevel = new Map();
  const nav = ctx.nav;
  const footprints = (ctx.layout.blocks || []).flatMap((b) => b.buildings || []);
  for (const n of nav.nodes) {
    if (n.level < 1 || byLevel.has(n.level)) continue;
    const fp = footprints.find((f) => Math.abs((f.base || 0) + f.h - n.y) < 0.6 && pointInPolygon(n.x, n.z, f.pts));
    byLevel.set(n.level, fp ? fp.pts : null);
  }
  return byLevel;
}

// ---- The audit: plain data, also used to draw the overlay
export function audit(ctx) {
  const { nav, barriers } = ctx;
  const { comp, count } = components(nav);
  // the main network: the component holding most street sidewalk and corner nodes
  const tally = new Map();
  for (const n of nav.nodes) {
    if (n.level === 0 && (n.kind === "sidewalk" || n.kind === "corner")) tally.set(comp[n.id], (tally.get(comp[n.id]) || 0) + 1);
  }
  let main = -1, best = -1;
  for (const [c, k] of tally) if (k > best) { best = k; main = c; }
  const unreachable = nav.nodes.filter((n) => comp[n.id] !== main).map((n) => n.id);

  const unsafe = [];
  // roof nodes near an edge of their roof with no railing (barrier) between them and the edge
  const outlines = roofOutlines(ctx);
  for (const n of nav.nodes) {
    if (n.level < 1) continue;
    const ring = outlines.get(n.level);
    if (!ring) continue;
    const p = [n.x, n.z];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const q = closestOnSeg(p, a, b);
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > ROOF_NEAR) continue;
      const t = past(p, q, 0.3);
      // only a real drop counts: past a notch corner the roof goes on
      if (!pointInPolygon(t[0], t[1], ring) && !guarded(barriers, p, q, n.level)) unsafe.push({ node: n.id, to: q, level: n.level, reason: "roof edge without a railing" });
    }
  }
  // street nodes near a drop with no guardrail in between (the stair top itself is the way in)
  const drops = streetDrops(ctx);
  for (const n of nav.nodes) {
    if (n.level !== 0 || nav.adj[n.id].some((id) => nav.edges[id].kind === "stairs" && nav.nodes[nav.other(nav.edges[id], n.id)].level !== 0)) continue;
    const p = [n.x, n.z];
    for (const d of drops) {
      const inside = pointInPolygon(p[0], p[1], d.ring);
      let q = null, qd = Infinity;
      for (let i = 0; i < d.ring.length; i++) {
        const c = closestOnSeg(p, d.ring[i], d.ring[(i + 1) % d.ring.length]);
        const dd = Math.hypot(c[0] - p[0], c[1] - p[1]);
        if (dd < qd) { qd = dd; q = c; }
      }
      if (inside) { unsafe.push({ node: n.id, to: q, level: 0, reason: `node inside the ${d.name}` }); continue; }
      if (qd > DROP_NEAR) continue;
      if (!guarded(barriers, p, q, 0)) unsafe.push({ node: n.id, to: q, level: 0, reason: `${d.name} without a guardrail` });
    }
  }
  const blocked = nav.edges.filter((e) => e.blocked).map((e) => e.id);
  return { nodes: nav.nodes.length, edges: nav.edges.length, accessibleComponents: count, unreachableAccessibleNodes: unreachable, unsafeEdges: unsafe, blockedEdges: blocked };
}

// A round dot for the markers
function dotTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff";
  g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#000000"; g.lineWidth = 6;
  g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.stroke();
  return new THREE.CanvasTexture(c);
}

// ---- build: the overlay (empty until switched on)
export function build(ctx) {
  const group = new THREE.Group();
  group.name = "district-debug";
  group.visible = false;
  if (typeof window === "undefined") return { group, update() {} };
  const nav = ctx.nav;
  let lines = null, unsafePts = null, lostPts = null, last = null;
  const dot = dotTexture();
  const overlayMat = (opts) => Object.assign(opts, { depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false });
  const pulseMat = new THREE.PointsMaterial(overlayMat({ color: "#ff1a1a", size: 16, sizeAttenuation: false, map: dot, alphaTest: 0.3 }));
  const lostMat = new THREE.PointsMaterial(overlayMat({ color: "#ff2bff", size: 12, sizeAttenuation: false, map: dot, alphaTest: 0.3 }));
  const lineMat = new THREE.LineBasicMaterial(overlayMat({ vertexColors: true, opacity: 0.9 }));

  const clear = () => {
    for (const o of [lines, unsafePts, lostPts]) if (o) { group.remove(o); o.geometry.dispose(); }
    lines = unsafePts = lostPts = null;
  };
  const rebuild = () => {
    clear();
    last = audit(ctx);
    // each level's height, for raising barriers 1 m above it
    const levelY = new Map([[0, SIDEWALK_Y]]);
    for (const n of nav.nodes) if (!levelY.has(n.level)) levelY.set(n.level, n.y);
    const pos = [], col = [];
    const GREEN = new THREE.Color("#2bff5a"), ORANGE = new THREE.Color("#ff9a1a"), RED = new THREE.Color("#c40000"), BAR = new THREE.Color("#ff3030");
    const seg = (a, b, c) => { pos.push(...a, ...b); col.push(c.r, c.g, c.b, c.r, c.g, c.b); };
    for (const e of nav.edges) {
      const a = nav.nodes[e.a], b = nav.nodes[e.b];
      seg([a.x, a.y + 0.4, a.z], [b.x, b.y + 0.4, b.z], e.blocked ? RED : e.accessible ? GREEN : ORANGE);
    }
    for (const bar of ctx.barriers.list) {
      const y = (levelY.get(bar.level) ?? SIDEWALK_Y) + 1;
      seg([bar.a[0], y, bar.a[1]], [bar.b[0], y, bar.b[1]], BAR);
      seg([bar.a[0], y - 1, bar.a[1]], [bar.a[0], y, bar.a[1]], BAR);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    lg.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    lines = new THREE.LineSegments(lg, lineMat);
    // markers: unsafe spots (pulsing) and nodes cut off from the accessible network
    const pts = (list, mat) => {
      if (!list.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(list.flat(), 3));
      return new THREE.Points(g, mat);
    };
    unsafePts = pts(last.unsafeEdges.map((u) => { const n = nav.nodes[u.node]; return [n.x, n.y + 0.8, n.z]; }), pulseMat);
    lostPts = pts(last.unreachableAccessibleNodes.map((id) => { const n = nav.nodes[id]; return [n.x, n.y + 0.8, n.z]; }), lostMat);
    for (const o of [lines, unsafePts, lostPts]) if (o) { o.renderOrder = 20; o.frustumCulled = false; group.add(o); }
  };

  let on = false;
  const set = (v) => {
    on = !!v;
    if (on) rebuild();
    else clear();
    group.visible = on;
  };
  // window.__districtDebug = true / false switches it; reading it says whether it is on
  Object.defineProperty(window, "__districtDebug", { configurable: true, get: () => on, set });
  window.__districtAudit = () => audit(ctx);
  const onKey = (ev) => {
    if (!ev.shiftKey || (ev.key !== "D" && ev.key !== "d")) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || (ev.target && ev.target.isContentEditable)) return;
    set(!on);
  };
  window.addEventListener("keydown", onKey);

  const update = (dt, t) => {
    if (on) pulseMat.size = 14 + 8 * Math.sin(t * 6);
  };
  return { group, update, audit: () => last };
}
