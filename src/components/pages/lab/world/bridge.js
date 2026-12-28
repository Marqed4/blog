// The Brooklyn Bridge for the harbor world, built in code (no model files). The NYC footprint data has no
// bridges, so this file models one: two granite towers with pointed Gothic arches, four main cables, the
// vertical suspenders, the diagonal stays that make the famous web, a trussed deck with the promenade,
// and the stone anchorages with a short arched approach on each shore.
//
// Everything is built in a simple local frame first (X along the bridge from Manhattan to Brooklyn,
// 0 at midspan; Z across; Y up, water at 0), merged into one geometry per material, and then the group
// is turned and moved onto the real spot. That keeps it to four draw calls.
//
// Sources for the numbers:
// - Wikipedia "Brooklyn Bridge" (Description: towers, cables, deck, anchorages): main span 1,595.5 ft
//   (486.3 m), side spans 930 ft (283 m), deck width 85 ft (26 m), clearance 127 ft (38.7 m) above
//   mean high water, towers 278 ft (84.8 m) tall with a 140 x 59 ft (43 x 18 m) footprint at the water,
//   arch openings 117 ft (36 m) tall and 33.75 ft (10.3 m) wide with floors 119.25 ft (36.35 m) up,
//   trusses 33 ft (10 m) deep, promenade 18 ft (5.5 m) above the roadways, stays 42 to 137 m long,
//   anchorages 129 x 119 ft at the base and 117 x 104 ft at the top.
// - OpenStreetMap (ways 1255363983 and 317352708, the stone "pylon" outlines, and 375157262, the bridge
//   outline) for the tower centers: Manhattan tower 40.707267 N, 73.998339 W and Brooklyn tower
//   40.704102 N, 73.994359 W. They come out 485.1 m apart, which matches the 486.3 m main span.
// - Guessed from photos, not from a survey: the pier widths, cornice and band sizes, the cable sag,
//   the anchorage height and the approach viaducts.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
// The tower spots, the deck sizes and the roadway height come from geo.js, so the cars
// (traffic.js) and the walkers (people.js) sit exactly on this deck
import { BRIDGE, bridgeRoadY as roadY, LAND_Y } from "./geo.js";

// Main sizes (meters)
const HALF = BRIDGE.half; // midspan to each tower center
const SIDE = BRIDGE.side; // tower center to anchorage face
const END = HALF + SIDE; // midspan to anchorage face
const PANEL = 5; // truss panel length; one suspender per panel per cable

const ROAD_TOWER = BRIDGE.roadTower; // roadway at the towers (floor of the arch openings)
const ROAD_ANCHOR = BRIDGE.roadAnchor; // roadway where it reaches the anchorages
const TRUSS = 9; // truss height above the roadway

const CABLE_TOP = 82; // cables pass over saddles inside the tower tops
const CABLE_LOW = 50.5; // lowest point of the main cables at midspan
const CABLE_END = 31.5; // where the cables enter the anchorages
const SIDE_SAG = 10.9; // side span sag below the straight line (same tension as the main span)

const CABLE_Z = [-13.2, -3.9, 3.9, 13.2]; // four cables: two outside, two by the promenade
const TRUSS_Z = CABLE_Z; // the trusses sit right under the cables

// Tower (above the roadway it is 36.2 m wide and 16.5 m deep; it widens to 43 x 18 m at the water)
const TOWER_W = 36.2;
const TOWER_D = 16.5;
const TOWER_TOP = 77.5; // top of the main block; the cornice and parapet sit above it
const ARCH_W = 10.3;
const ARCH_H = 35.7;
const ARCH_X = 8.6; // arch centers sit 8.6 m either side of the bridge axis

const GRANITE = "#b9a993";
const STEEL = "#3d3b38";
const CABLE = "#4b4843";
const ROAD = "#2b2a28";

// Height of a main cable. A cable that carries an even deck hangs as a parabola, which is what
// the eye reads as the catenary sag.
function cableY(x) {
  const ax = Math.abs(x);
  if (ax <= HALF) return CABLE_LOW + (CABLE_TOP - CABLE_LOW) * (ax / HALF) ** 2;
  const t = Math.min((ax - HALF) / SIDE, 1);
  const straight = CABLE_TOP + (CABLE_END - CABLE_TOP) * t;
  return straight - 4 * SIDE_SAG * t * (1 - t);
}

// ---- small geometry helpers ----

// An axis-aligned box from its center and size
function box(list, cx, cy, cz, sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  list.push(g);
}

// Shorthand for a point, used by the deck and the cables
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A thin square beam from point a to point b (used for every steel member and wire)
const UP_Z = new THREE.Vector3(0, 0, 1);
function beam(list, a, b, w) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.01) return;
  const g = new THREE.BoxGeometry(w, w, len);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP_Z, dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  list.push(g);
}

// Pointed (Gothic) arch outline, drawn into a path. Two circle arcs of radius r meet at the apex.
// r = w gives the classic "equilateral" arch; a smaller r makes a lower, blunter point.
function arch(path, cx, floor, w, height, r, startNew) {
  const rise = Math.sqrt(r * r - (r - w / 2) ** 2);
  const spring = floor + height - rise;
  const left = cx - w / 2;
  const right = cx + w / 2;
  if (startNew) path.moveTo(left, floor);
  else path.lineTo(left, floor);
  path.lineTo(left, spring);
  // left half: circle centered to the right of the left jamb
  path.absarc(left + r, spring, r, Math.PI, Math.atan2(rise, w / 2 - r), true);
  // right half: circle centered to the left of the right jamb
  path.absarc(right - r, spring, r, Math.atan2(rise, r - w / 2), 0, true);
  path.lineTo(right, floor);
}

// A raised arch frame (archivolt): a U-shaped band around an opening, open at the bottom
function archFrame(cx, floor, w, height, band) {
  const s = new THREE.Shape();
  const ow = w + band * 2;
  arch(s, cx, floor, ow, height + band, ow, true); // outside edge
  s.lineTo(cx + w / 2, floor);
  // inside edge, walked back the other way
  const r = w;
  const rise = Math.sqrt(r * r - (r - w / 2) ** 2);
  const spring = floor + height - rise;
  s.lineTo(cx + w / 2, spring);
  s.absarc(cx + w / 2 - r, spring, r, 0, Math.atan2(rise, r - w / 2), false);
  s.absarc(cx - w / 2 + r, spring, r, Math.atan2(rise, w / 2 - r), Math.PI, false);
  s.lineTo(cx - w / 2, floor);
  s.closePath();
  return s;
}

// Give stone pieces texture coordinates by projecting onto the plane they face, in meters.
// That way the block courses line up across every stone piece without stretching.
function planarUV(geo, tile) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay > ax && ay > az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax > az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

// Darken stone near the water (wet stains) and a little toward the base (grime)
function stoneColors(geo) {
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const grime = 0.82 + 0.18 * Math.min(1, Math.max(0, y / 40));
    const wet = y < 3 ? 0.62 : 1;
    col.set([grime * wet * 0.96, grime * wet, grime * wet * 0.97], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

// Merge a list of pieces into one geometry. Pieces are made non-indexed so boxes, tubes and
// extrusions can all be joined.
function merge(list, keepUV) {
  const flat = list.map((g) => {
    const f = g.index ? g.toNonIndexed() : g;
    if (!keepUV) f.deleteAttribute("uv");
    return f;
  });
  const out = mergeGeometries(flat, false);
  list.forEach((g) => g.dispose());
  return out;
}

// Stone blocks painted on a canvas: 8 x 8 m per tile, courses 1 m tall, staggered blocks,
// darker mortar and a little speckle. It is used as the color map and as a bump map.
function stoneTexture() {
  const S = 512;
  const c = document.createElement("canvas");
  c.width = S; c.height = S;
  const g = c.getContext("2d");
  g.fillStyle = "#958d82"; // mortar
  g.fillRect(0, 0, S, S);
  const rows = 8; // 1 m courses
  const rowH = S / rows;
  // Park-Miller steps like geo.js parkMiller, but divided differently (seed / 2147483647), so it
  // stays here: switching would move every block in the pattern
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let r = 0; r < rows; r++) {
    let x = -rand() * 64;
    while (x < S) {
      const w = 120 + rand() * 120; // 1.9 to 3.8 m long blocks
      const shade = 222 + rand() * 24;
      g.fillStyle = `rgb(${shade + 6}, ${shade}, ${shade - 8})`;
      // draw twice when a block wraps past the edge so the tile repeats cleanly
      for (const off of [0, -S]) g.fillRect(x + off + 2, r * rowH + 2, w - 3, rowH - 3);
      x += w;
    }
  }
  for (let k = 0; k < 9000; k++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? "40,34,28" : "255,250,240"}, ${rand() * 0.08})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---- the parts ----

// One tower, centered at x = tx. The front face shape (across and up) has the two pointed
// arch holes cut out and is extruded through the tower's depth along the bridge.
function buildTower(stone, tx) {
  const s = new THREE.Shape();
  const w = TOWER_W / 2;
  s.moveTo(-w, -3);
  s.lineTo(w, -3);
  s.lineTo(w, TOWER_TOP);
  s.lineTo(-w, TOWER_TOP);
  s.closePath();
  for (const side of [-1, 1]) {
    const hole = new THREE.Path();
    arch(hole, side * ARCH_X, ROAD_TOWER, ARCH_W, ARCH_H, ARCH_W, true);
    hole.closePath();
    s.holes.push(hole);
  }
  const body = new THREE.ExtrudeGeometry(s, {
    depth: TOWER_D, curveSegments: 20, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 1,
  });
  body.translate(0, 0, -TOWER_D / 2);
  body.rotateY(Math.PI / 2); // shape now spans Z (across), extrusion runs along X
  // Batter: below the roadway the tower flares out to 43 x 18 m at the water
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < ROAD_TOWER) {
      const k = (ROAD_TOWER - y) / ROAD_TOWER;
      p.setZ(i, p.getZ(i) * (1 + k * (43 / TOWER_W - 1)));
      p.setX(i, p.getX(i) * (1 + k * (18 / TOWER_D - 1)));
    }
  }
  body.computeVertexNormals();
  body.translate(tx, 0, 0);
  stone.push(body);

  const fx = TOWER_D / 2 + 0.25; // front and back faces (after bevel)

  // Raised frames around both arches, on both faces
  for (const side of [-1, 1]) {
    for (const face of [-1, 1]) {
      const f = new THREE.ExtrudeGeometry(archFrame(side * ARCH_X, ROAD_TOWER, ARCH_W, ARCH_H, 1.1), {
        depth: 0.6, curveSegments: 20, bevelEnabled: false,
      });
      f.rotateY(Math.PI / 2);
      f.translate(tx + face * fx - (face < 0 ? 0.6 : 0), 0, 0);
      stone.push(f);
    }
  }

  // Pier edges: the three piers between and beside the arches
  const archIn = ARCH_X - ARCH_W / 2 - 1.1; // inner edge of each arch frame
  const archOut = ARCH_X + ARCH_W / 2 + 1.1;
  const pierH = TOWER_TOP - ROAD_TOWER;
  const pierY = ROAD_TOWER + pierH / 2;
  const springY = ROAD_TOWER + ARCH_H - ARCH_W * Math.sqrt(0.75); // where the arches spring
  for (const face of [-1, 1]) {
    const x = tx + face * (fx + 0.25);
    // corner pilasters at the outside edges, full height of the upper tower
    for (const side of [-1, 1]) box(stone, x, pierY, side * (w - 0.9), 0.5, pierH, 1.8);
    // center pier: a raised strip up the middle
    box(stone, x, pierY + 2, 0, 0.5, pierH - 4, 2.4);
    // impost band where the arches spring, on the piers only
    box(stone, x, springY, 0, 0.7, 1.0, archIn * 2);
    for (const side of [-1, 1]) box(stone, x, springY, side * (archOut + w) / 2, 0.7, 1.0, w - archOut);
    // band above the arch points
    box(stone, x, ROAD_TOWER + ARCH_H + 2.4, 0, 0.7, 1.0, TOWER_W);
  }

  // Band all the way round at roadway level, and a lower band on the battered base
  box(stone, tx, ROAD_TOWER - 0.6, 0, TOWER_D + 1.6, 1.2, TOWER_W + 1.6);
  box(stone, tx, 12, 0, 18 * 0.95 + 1.2, 1.0, 43 * 0.94 + 1.2);
  // Wide footing at the water line
  box(stone, tx, -0.5, 0, 21, 5, 46);

  // Cornice: three steps that each stick out a bit further, then a set-back parapet on top
  box(stone, tx, TOWER_TOP + 0.6, 0, TOWER_D + 1.2, 1.2, TOWER_W + 1.2);
  box(stone, tx, TOWER_TOP + 1.8, 0, TOWER_D + 2.0, 1.2, TOWER_W + 2.0);
  box(stone, tx, TOWER_TOP + 3.0, 0, TOWER_D + 2.8, 1.2, TOWER_W + 2.8);
  box(stone, tx, TOWER_TOP + 3.9, 0, TOWER_D + 2.2, 0.6, TOWER_W + 2.2);
  box(stone, tx, TOWER_TOP + 5.75, 0, TOWER_D + 0.6, 3.1, TOWER_W + 0.6);
  // Small corner blocks on the parapet
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(stone, tx + sx * (TOWER_D / 2 - 0.4), TOWER_TOP + 7.6, sz * (w - 0.4), 1.6, 0.8, 1.6);
  }
}

// Masonry anchorage: a tapered block, 36 m along the bridge and 39 m across at the base
function buildAnchorage(stone, sign) {
  const H = 30;
  const g = new THREE.BoxGeometry(36, H, 39);
  g.translate(0, H / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 1) { p.setX(i, p.getX(i) * (32 / 36)); p.setZ(i, p.getZ(i) * (36 / 39)); }
  }
  g.computeVertexNormals();
  g.translate(sign * (END + 18), 0, 0);
  stone.push(g);
  const cx = sign * (END + 18);
  box(stone, cx, 1, 0, 40, 2, 42); // plinth
  box(stone, cx, H - 1.2, 0, 34, 1.0, 38); // cornice
  box(stone, cx, H - 0.3, 0, 33, 0.8, 37);
  // Blind pointed arches on the long sides, like the vaults in the real anchorages
  for (const face of [-1, 1]) {
    for (const k of [-1, 0, 1]) {
      const f = new THREE.ExtrudeGeometry(archFrame(k * 10, 4, 6, 14, 0.8), { depth: 0.8, curveSegments: 12, bevelEnabled: false });
      // the side faces lean in about 1.5 m over the height, so sit the frame on the lower half
      f.translate(cx, 0, face * 19.1 - (face < 0 ? 0.8 : 0));
      stone.push(f);
    }
  }
}

// Short arched stone approach beyond each anchorage, stepping down toward the street
function buildApproach(stone, sign) {
  const start = END + 36;
  const len = 120;
  const top0 = ROAD_ANCHOR - 1;
  const top1 = 14;
  const topAt = (s) => top0 + (top1 - top0) * (s / len);
  const s = new THREE.Shape();
  s.moveTo(sign * start, 0);
  s.lineTo(sign * (start + len), 0);
  s.lineTo(sign * (start + len), top1);
  s.lineTo(sign * start, top0);
  s.closePath();
  for (let a = 0; a < 4; a++) {
    const mid = 16 + a * 28;
    const avail = topAt(mid + 8) - 4;
    if (avail < 9) continue;
    const hole = new THREE.Path();
    arch(hole, sign * (start + mid), 1, 14, Math.min(avail, 20), 14 * 0.7, true);
    hole.closePath();
    s.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 26, curveSegments: 12, bevelEnabled: false });
  g.translate(0, 0, -13);
  stone.push(g);
  // parapet walls along the top edges
  for (const z of [-13.3, 13.3]) {
    const a = new THREE.Vector3(sign * start, top0 + 0.6, z);
    const b = new THREE.Vector3(sign * (start + len), top1 + 0.6, z);
    const dir = new THREE.Vector3().subVectors(b, a);
    const geo = new THREE.BoxGeometry(dir.length(), 1.4, 0.7);
    geo.rotateZ(Math.atan2(dir.y, dir.x));
    geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.4, z);
    stone.push(geo);
  }
}

// The ramp past the stone approach: a solid sloping embankment from the approach's 14 m down to
// the street (1.2 m), 160 m long, so the cars (traffic.js laneY uses the same 120 m + 160 m) drive
// on something instead of floating over the ground
const RAMP_LEN = 160;
function buildRamp(stone, sign) {
  const start = END + 36 + 120;
  const top0 = 14;
  const top1 = LAND_Y;
  const s = new THREE.Shape();
  s.moveTo(sign * start, 0);
  s.lineTo(sign * (start + RAMP_LEN), 0);
  s.lineTo(sign * (start + RAMP_LEN), top1);
  s.lineTo(sign * start, top0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 26, bevelEnabled: false });
  g.translate(0, 0, -13);
  stone.push(g);
  // Low walls along both edges, like the approach's parapets
  for (const z of [-13.3, 13.3]) {
    const a = new THREE.Vector3(sign * start, top0 + 0.6, z);
    const b = new THREE.Vector3(sign * (start + RAMP_LEN), top1 + 0.6, z);
    const dir = new THREE.Vector3().subVectors(b, a);
    const geo = new THREE.BoxGeometry(dir.length(), 1.4, 0.7);
    geo.rotateZ(Math.atan2(dir.y, dir.x));
    geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.4, z);
    stone.push(geo);
  }
}

// Is this x inside a tower body? (no deck members are drawn there)
function inTower(x, pad) {
  return Math.abs(Math.abs(x) - HALF) < TOWER_D / 2 + pad;
}

// Deck: four trusses, floor beams, top cross beams, two roadways and the raised promenade
function buildDeck(steel, road) {
  const n = Math.round((2 * END) / PANEL);
  const xs = [];
  for (let i = 0; i <= n; i++) xs.push(-END + (i * 2 * END) / n);

  for (const z of TRUSS_Z) {
    const outer = Math.abs(z) > 10;
    for (let i = 0; i < n; i++) {
      const x0 = xs[i], x1 = xs[i + 1];
      const b0 = roadY(x0) - 0.6, b1 = roadY(x1) - 0.6;
      const t0 = b0 + TRUSS, t1 = b1 + TRUSS;
      beam(steel, V(x0, b0, z), V(x1, b1, z), 0.5); // bottom chord
      beam(steel, V(x0, t0, z), V(x1, t1, z), 0.42); // top chord
      if (inTower(x0, 0.5) || inTower(x1, 0.5)) continue;
      beam(steel, V(x0, b0, z), V(x0, t0, z), 0.24); // vertical post
      // crossed diagonals make the lattice look
      beam(steel, V(x0, b0, z), V(x1, t1, z), 0.12);
      beam(steel, V(x0, t0, z), V(x1, b1, z), 0.12);
      if (outer) beam(steel, V(x0, (b0 + t0) / 2, z), V(x1, (b1 + t1) / 2, z), 0.16); // mid rail
    }
  }

  for (let i = 0; i < n; i++) {
    const x0 = xs[i], x1 = xs[i + 1];
    const xm = (x0 + x1) / 2;
    const y0 = roadY(x0), y1 = roadY(x1);
    const ym = (y0 + y1) / 2;
    const slope = Math.atan2(y1 - y0, x1 - x0);
    // Roadway slabs between the outer and inner trusses (they pass through the arches)
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(x1 - x0 + 0.05, 0.5, 9.3);
      g.rotateZ(slope);
      g.translate(xm, ym - 0.25, side * 8.55);
      road.push(g);
    }
    if (inTower(xm, 1)) continue;
    // Floor beam under the roadway and a cross beam over the top chords
    beam(steel, V(x0, y0 - 1.1, -13.6), V(x0, y0 - 1.1, 13.6), 0.5);
    // Stringers under each roadway, and crossed wind bracing between the floor beams
    for (const side of [-1, 1]) {
      for (const z of [5.6, 7.9, 10.2, 12.4]) beam(steel, V(x0, y0 - 0.75, side * z), V(x1, y1 - 0.75, side * z), 0.3);
      beam(steel, V(x0, y0 - 1.3, side * 3.9), V(x1, y1 - 1.3, side * 13.2), 0.14);
      beam(steel, V(x0, y0 - 1.3, side * 13.2), V(x1, y1 - 1.3, side * 3.9), 0.14);
    }
    beam(steel, V(x0, y0 - 0.6 + TRUSS, -13.2), V(x0, y0 - 0.6 + TRUSS, 13.2), 0.26);
    // Promenade: a raised walkway in the middle, 5.5 m above the roads, with two rails each side
    if (!inTower(xm, 5)) {
      const g = new THREE.BoxGeometry(x1 - x0 + 0.05, 0.35, 5.2);
      g.rotateZ(slope);
      g.translate(xm, ym + 5.5, 0);
      road.push(g);
      for (const z of [-2.6, 2.6]) {
        beam(steel, V(x0, y0 + 6.7, z), V(x1, y1 + 6.7, z), 0.1);
        beam(steel, V(x0, y0 + 6.2, z), V(x1, y1 + 6.2, z), 0.08);
        beam(steel, V(x0, y0 + 5.5, z), V(x0, y0 + 6.7, z), 0.1);
      }
    }
  }
  // Roadway carried over the anchorage tops
  for (const sign of [-1, 1]) {
    const g = new THREE.BoxGeometry(36, 0.5, 26.4);
    g.translate(sign * (END + 18), ROAD_ANCHOR - 0.25, 0);
    road.push(g);
  }
  return xs;
}

// Main cables as smooth tubes, plus the vertical suspenders and the diagonal stays
function buildCables(cable, wire, xs) {
  const spans = [
    [-END - 2, -HALF, 60], // Manhattan side span
    [-HALF, HALF, 140], // main span
    [HALF, END + 2, 60], // Brooklyn side span
  ];
  for (const z of CABLE_Z) {
    for (const [a, b, segs] of spans) {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const x = a + ((b - a) * i) / segs;
        pts.push(V(x, Math.abs(x) > END ? CABLE_END : cableY(x), z));
      }
      cable.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs * 2, 0.34, 8, false));
    }
    // Vertical suspenders, one per panel point, from the cable down to the bottom chord
    for (const x of xs) {
      if (inTower(x, 0.5) || Math.abs(x) > END - 2) continue;
      const top = cableY(x);
      const bottom = roadY(x) - 0.6;
      if (top - bottom > 1) beam(wire, V(x, top, z), V(x, bottom, z), 0.11);
    }
    // Diagonal stays fanning down from each tower top, both toward midspan and toward shore
    for (const tx of [-HALF, HALF]) {
      for (const dir of [-1, 1]) {
        for (let k = 0; k < 13; k++) {
          const reach = 17 + k * 9.3;
          const xEnd = tx + dir * reach;
          const start = V(tx + dir * (TOWER_D / 2 + 1.2), 79.6 - k * 0.32, z);
          beam(wire, start, V(xEnd, roadY(xEnd) - 0.6, z), 0.13);
        }
      }
    }
  }
}

export function buildBrooklynBridge() {
  const stoneMap = stoneTexture();
  const granite = new THREE.MeshStandardMaterial({
    color: GRANITE, map: stoneMap, bumpMap: stoneMap, bumpScale: 1.5, roughness: 0.92, vertexColors: true,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.6, metalness: 0.35 });
  const cableMat = new THREE.MeshStandardMaterial({ color: CABLE, roughness: 0.5, metalness: 0.4 });
  const roadMat = new THREE.MeshStandardMaterial({ color: ROAD, roughness: 0.85 });

  const stone = [], steel = [], cable = [], road = [];
  buildTower(stone, -HALF);
  buildTower(stone, HALF);
  for (const sign of [-1, 1]) {
    buildAnchorage(stone, sign);
    buildApproach(stone, sign);
    buildRamp(stone, sign);
  }
  const xs = buildDeck(steel, road);
  buildCables(cable, steel, xs);

  // Stone gets its texture coordinates and stain colors after merging, from the final positions
  const stoneGeo = merge(stone, false);
  planarUV(stoneGeo, 8);
  stoneColors(stoneGeo);

  const group = new THREE.Group();
  group.name = "brooklyn-bridge";
  for (const [geo, mat] of [[stoneGeo, granite], [merge(steel), steelMat], [merge(cable), cableMat], [merge(road), roadMat]]) {
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
  }

  // Place it: midpoint between the towers, local +X turned to point from Manhattan to Brooklyn
  const m = BRIDGE.manhattanTower, b = BRIDGE.brooklynTower;
  const dx = b.x - m.x;
  const dz = b.z - m.z;
  group.position.set((m.x + b.x) / 2, 0, (m.z + b.z) / 2);
  group.rotation.y = Math.atan2(-dz, dx);
  group.updateMatrixWorld(true);
  return { group };
}
