// Boats for the harbor world, built in code from boxes, cylinders and extruded outlines
// (no model files). buildBoats(shared) returns { group, update(dt, t, calm) }.
//
// What sails around:
//   - two Staten Island Ferries shuttling between Whitehall and St. George, easing into each slip
//   - four sailboats looping in the Upper Bay and off the Battery, heeling a little in the breeze
//   - a tugboat pushing a gravel barge up the East River and back, under the Brooklyn Bridge
//   - a container ship (about 250 m) at anchor in the Upper Bay, waiting for a berth
//   - two yellow water taxis, one on the Hudson and one on the East River
//   - an oil tanker (about 250 m) on a slow wide loop around the statue and Ellis Island, with an escort tug alongside
//   - a bulk carrier (about 200 m, green hull, four deck cranes) at anchor just east of the statue
//   - a big container ship (about 300 m) going up and down the Hudson, west of the camera's path
//   - a tugboat pushing a fuel barge (about 90 m) through Buttermilk Channel, near the Brooklyn Bridge view
//   - a lone tugboat circling the anchored container ship
//   - a luxury yacht (about 60 m) cruising between the statue and the Battery
//   - a cruise ship (about 300 m) tied up at the Manhattan cruise piers on the Hudson
//
// Every boat is merged into one mesh (one material with a color per vertex), plus a flat wake
// behind it when it moves, plus one glowing mesh for its lights (windows and navigation lights:
// red on the left side, green on the right, white on the masts). That is 44 draw calls.
// The sizes are approximate, taken from photos and rough published figures, not from plans.
//
// Coordinates: meters, origin at the Statue of Liberty, +X east, +Z south, +Y up, water at y = 0.
// Each model is built with its nose pointing at +Z, then turned to face along its route.
// Facing +Z, the left (port) side is +X and the right (starboard) side is -X.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { parkMiller } from "./geo.js";

// ---------- Small building helpers ----------

// Give a geometry one flat color (as a vertex color) and move it into place, ready to merge
function paint(geo, color, x = 0, y = 0, z = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = c.r;
    colors[i + 1] = c.g;
    colors[i + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

// A box given by width (X), height (Y) and length (Z); y is the BOTTOM of the box
function box(w, h, l, color, x = 0, y = 0, z = 0) {
  return paint(new THREE.BoxGeometry(w, h, l), color, x, y + h / 2, z);
}

// An upright cylinder (masts, funnels); y is the bottom
function post(r, h, color, x = 0, y = 0, z = 0, sides = 6) {
  return paint(new THREE.CylinderGeometry(r, r, h, sides), color, x, y + h / 2, z);
}

// A long thin box that starts at (x, y, z) and reaches forward and up, like a crane arm.
// tilt lifts it up from flat (radians), turn swings it to the side.
function arm(w, l, color, tilt, turn, x, y, z) {
  const g = new THREE.BoxGeometry(w, w, l);
  g.translate(0, 0, l / 2); // one end at the pivot
  g.rotateX(-tilt);
  g.rotateY(turn);
  return paint(g, color, x, y, z);
}

// One flat triangle (sails), corners given as [x, y, z]
function triangle(a, b, c, color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
  g.computeVertexNormals();
  return paint(g, color);
}

// Outline of a hull seen from above: a round stern at -Z and a bow at +Z,
// either round (ferries) or pointed (everything else). Returns [x, z] points.
function hullPlan(length, width, bow, stern, pointed) {
  const pts = [];
  const N = 8;
  // Right side, stern center to the start of the bow
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * (Math.PI / 2);
    pts.push([(width / 2) * Math.sin(a), -length / 2 + stern * (1 - Math.cos(a))]);
  }
  // Right side of the bow, out to the tip
  for (let i = 1; i <= N; i++) {
    const s = i / N;
    const x = pointed ? (width / 2) * (1 - s * s) : (width / 2) * Math.cos((s * Math.PI) / 2);
    pts.push([x, length / 2 - bow + bow * s]);
  }
  // Left side is the mirror image, walked back to the stern
  const left = pts.slice(1, -1).reverse().map(([x, z]) => [-x, z]);
  return pts.concat(left);
}

// Raise a hull outline into a solid slab between yBottom and yTop, shaped like a real hull:
// below the waterline the sides slope in toward the keel, and above it the deck line curves up
// toward the bow (the "sheer"). Both rules depend only on height and on where along the boat a
// point is, so slabs stacked on top of each other still meet. Ferries are the same at both ends,
// so they pass sheer = false.
function hull(plan, yBottom, yTop, color, sheer = true) {
  const shape = new THREE.Shape(plan.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: yTop - yBottom, bevelEnabled: false, curveSegments: 1, steps: 3 });
  g.rotateX(Math.PI / 2); // outline lies flat (its y becomes +Z), the slab hangs down from y = 0
  g.translate(0, yTop, 0);
  const zs = plan.map((p) => p[1]);
  const front = Math.max(...zs), length = front - Math.min(...zs);
  const bowStart = front - length * 0.35;
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), z = pos.getZ(i);
    // Taper: at the bottom of an underwater slab the hull is 45 percent narrower
    if (yBottom < 0 && y < 0) pos.setX(i, pos.getX(i) * (1 - 0.45 * Math.min(1, y / yBottom)));
    // Sheer: up to 2.5 percent of the length at the bow tip, fading out below the waterline
    if (sheer && z > bowStart) {
      const s = (z - bowStart) / (front - bowStart);
      const aboveWater = THREE.MathUtils.smoothstep(y, -1, 1);
      pos.setY(i, y + length * 0.025 * s * s * aboveWater);
    }
  }
  g.computeVertexNormals();
  return paint(g, color);
}

// ---------- Lights ----------

const WARM = "#ffcf80"; // lit windows
const RED = "#ff2a1a"; // port (left) side light
const GREEN = "#22ff66"; // starboard (right) side light
const WHITE_LIGHT = "#ffffff"; // masthead and stern lights

// A red light on the left (+X) and a green one on the right (-X), halfWidth out from the middle
function sideLights(halfWidth, y, z, size) {
  return [box(size, size, size, RED, halfWidth, y, z), box(size, size, size, GREEN, -halfWidth, y, z)];
}

// A white light (masthead or stern)
function whiteLight(x, y, z, size) {
  return box(size, size, size, WHITE_LIGHT, x, y, z);
}

// Rows of window panes on the front face of a block (the face looks toward +Z at frontZ).
// About half are lit (they go into lit), the rest are dark glass (they go into dark).
function paneRows(lit, dark, rand, { width, rows, y0, rowGap, frontZ }) {
  const count = Math.floor(width / 4);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < count; i++) {
      const x = -width / 2 + 2 + i * 4;
      const on = rand() < 0.55;
      const pane = box(1.6, 1.1, 0.3, on ? WARM : "#26313a", x, y0 + r * rowGap, frontZ + 0.1);
      (on ? lit : dark).push(pane);
    }
  }
}

// The same kind of panes along both sides of a block (side faces at x = +-halfWidth),
// so the cabins also show from the side and from behind
function sidePanes(lit, dark, rand, { halfWidth, z0, length, rows, y0, rowGap }) {
  const count = Math.floor(length / 4);
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < count; i++) {
        const on = rand() < 0.55;
        const pane = box(0.3, 1.1, 1.6, on ? WARM : "#26313a", side * (halfWidth + 0.1), y0 + r * rowGap, z0 + 2 + i * 4);
        (on ? lit : dark).push(pane);
      }
    }
  }
}

// Turn the body parts and light parts of a model into the { body, lights } pair addBoat wants
function finish(parts, lights) {
  return { body: mergeGeometries(parts), lights: lights.length ? mergeGeometries(lights) : null };
}

// ---------- Wake: a flat white V behind a moving boat ----------

// Built in the boat's frame: starts at the stern (z = 0) and trails back along -Z.
// Colors fade from white to black; with additive blending black adds nothing, so it fades out.
function wakeGeometry(halfWidth, length) {
  const spread = Math.tan((19.5 * Math.PI) / 180); // the classic Kelvin wake angle
  const pos = [];
  const col = [];
  function quad(a, b, c, d, ca, cb) {
    // a and b at the front (color ca), c and d at the back (color cb)
    pos.push(...a, ...b, ...c, ...b, ...d, ...c);
    col.push(ca, ca, ca, cb, cb, cb, cb, cb, cb, ca, ca, ca, cb, cb, cb, cb, cb, cb);
  }
  for (const side of [-1, 1]) {
    // One arm of the V
    const x0 = side * halfWidth * 0.8;
    const x1 = side * (halfWidth + spread * length);
    const w0 = halfWidth * 0.3;
    const w1 = halfWidth * 1.4;
    quad([x0 - side * w0, 0, 0], [x0 + side * w0, 0, 0], [x1 - side * w1, 0, -length], [x1 + side * w1, 0, -length], 1, 0);
  }
  // Churned water straight behind the stern
  const c = length * 0.45;
  quad([-halfWidth * 0.7, 0, 0], [halfWidth * 0.7, 0, 0], [-halfWidth * 1.3, 0, -c], [halfWidth * 1.3, 0, -c], 0.8, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// How bright a wake is at cruising speed: strong enough to see from a low camera over the dark water
const WAKE_OPACITY = 0.55;

function makeWake(halfWidth, length, sternZ) {
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0, // set every frame in update(): up to WAKE_OPACITY, fading as the boat slows
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(wakeGeometry(halfWidth, length), mat);
  // Above the wave crests (the swell reaches about 1 m), so the waves never cut it into blocks
  mesh.position.set(0, 1.0, sternZ);
  mesh.renderOrder = 1;
  return mesh;
}

// ---------- The boat models ----------
// Each one returns { body, lights }: the painted hull and decks, and the glowing parts.

// Staten Island Ferry: orange double-ended hull, white upper decks, a pilot house at each end.
// About 95 m long and 21 m wide.
function ferryModel() {
  const ORANGE = "#ff7a1c"; // a little brighter than the real paint, so it still reads orange in the low sun
  const WHITE = "#f1ece4";
  const parts = [
    hull(hullPlan(95, 19, 20, 20, false), -3, 2.5, ORANGE, false), // hull below the main deck
    hull(hullPlan(95, 21, 20, 20, false), 2.5, 5.5, ORANGE, false), // main deck, wider (overhanging guards)
    hull(hullPlan(82, 18.5, 16, 16, false), 5.5, 9, WHITE, false), // second deck cabin
    hull(hullPlan(66, 16.5, 12, 12, false), 9, 12, WHITE, false), // third deck cabin
    box(15, 0.6, 62, "#d9d2c6", 0, 12, 0), // roof
    box(7, 3.2, 5, WHITE, 0, 12.6, 27), // pilot house, one end
    box(7, 3.2, 5, WHITE, 0, 12.6, -27), // pilot house, other end
    box(7.4, 0.5, 5.4, ORANGE, 0, 15.8, 27),
    box(7.4, 0.5, 5.4, ORANGE, 0, 15.8, -27),
    box(4, 6, 6, ORANGE, 0, 12.6, 0), // funnel
    box(4.2, 0.8, 6.2, "#2b2622", 0, 18.6, 0), // black top of the funnel
    post(0.25, 6, "#3a3430", 0, 16.3, 27), // signal masts
    post(0.25, 6, "#3a3430", 0, 16.3, -27),
  ];
  // Windows: a row of small glowing panes along both sides of the two upper decks
  const lights = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 18; i++) {
      lights.push(box(0.3, 1.5, 2.6, WARM, side * 9.3, 6.6, -30 + i * 3.55));
    }
    for (let i = 0; i < 14; i++) {
      lights.push(box(0.3, 1.3, 2.4, WARM, side * 8.3, 10, -22.5 + i * 3.45));
    }
  }
  // Navigation lights on both pilot houses, white lights on the signal masts
  for (const end of [-27, 27]) {
    lights.push(...sideLights(3.8, 14, end, 0.8), whiteLight(0, 22.3, end, 0.8));
  }
  return finish(parts, lights);
}

// Sailboat: white hull, a small cabin, a mast with a mainsail and a jib. About 12 m long.
// (Small enough that it gets no lights mesh, to save draw calls.)
function sailboatModel(sailColor) {
  const plan = hullPlan(12, 3.8, 4.5, 1, true);
  const mastZ = 1.2;
  const sailAngle = 0.25; // sails let out a little to one side
  const turn = (x, z) => [x * Math.cos(sailAngle) + (z - mastZ) * Math.sin(sailAngle), mastZ - x * Math.sin(sailAngle) + (z - mastZ) * Math.cos(sailAngle)];
  const [bx, bz] = turn(0, mastZ - 5); // end of the boom
  const [jx, jz] = turn(0, 5.6); // jib tack near the bow
  const parts = [
    hull(plan, -0.6, 0.5, "#4f6377"), // blue-grey bottom near the water
    hull(plan, 0.5, 1.1, "#f4f1ea"), // white topsides
    box(2.2, 0.8, 3.6, "#efe6d6", 0, 1.1, -0.6), // cabin
    box(2.0, 0.08, 3.2, "#9a7350", 0, 1.1, -3.8), // cockpit floor
    post(0.09, 15, "#d8d4cc", 0, 1.1, mastZ), // mast
    triangle([0, 1.9, mastZ], [0, 15.6, mastZ], [bx, 2.1, bz], sailColor), // mainsail
    triangle([jx, 1.3, jz], [0, 14, mastZ + 0.05], [0, 1.6, mastZ + 0.3], "#f6f2ea"), // jib
  ];
  return finish(parts, []);
}

// Tugboat: about 30 m, red and black, centered on the middle of the tug.
// pushKnees adds the black pads on the bow used for pushing barges.
function tugParts(pushKnees) {
  const RED = "#b3352a";
  const plan = hullPlan(30, 10, 8, 3, false);
  const parts = [
    hull(plan, -2.5, 1.6, RED),
    hull(hullPlan(31, 11, 8.5, 3.2, false), 1.6, 2.4, "#1d1b1b"), // black rubber fender band
    box(8, 3, 13, "#e9e2d6", 0, 2.4, -3), // main deckhouse
    box(6, 3.2, 5.5, "#e9e2d6", 0, 5.4, 0.5), // raised wheelhouse for seeing over the barge
    box(6.2, 0.9, 5.7, "#26313a", 0, 7.2, 0.5), // wheelhouse windows (dark glass)
    box(6.6, 0.4, 6.2, RED, 0, 8.6, 0.5), // wheelhouse roof
    box(2, 4, 2.4, "#1d1b1b", 0, 5.4, -5), // funnel
    box(2.1, 0.8, 2.5, RED, 0, 8, -5), // red band on the funnel
    post(0.15, 5, "#2b2b2b", 0, 9, 1.5), // mast
  ];
  if (pushKnees) parts.push(box(10.5, 2.5, 1.2, "#1d1b1b", 0, 0.5, 14.6));
  return parts;
}

// The tug's glowing parts: front wheelhouse windows, side lights, a white light on the mast
function tugLights() {
  return [box(5.6, 0.6, 0.2, WARM, 0, 7.35, 3.4), ...sideLights(3.45, 7.5, 2.2, 0.6), whiteLight(0, 14, 1.5, 0.6)];
}

// Tug pushing a gravel barge (60 m) ahead of it. The tug sits at the middle; the barge is in front of its bow.
function tugModel() {
  const parts = [
    ...tugParts(true),
    box(18, 4.2, 60, "#5a3d2e", 0, -2.6, 45.5), // the barge
    paint(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-8, 0), new THREE.Vector2(8, 0), new THREE.Vector2(4, 3.5), new THREE.Vector2(-4, 3.5)]), { depth: 54, bevelEnabled: false }), "#b48b5c", 0, 1.6, 18.5), // gravel pile
  ];
  return finish(parts, tugLights());
}

// Tug pushing a fuel (tank) barge, about 90 m long: a dark hull with a red deck,
// pipes along the top and a few tank domes.
function fuelBargeModel() {
  const parts = [
    ...tugParts(true),
    box(20, 5.5, 90, "#2f3438", 0, -3, 60.2), // barge hull
    box(16, 1, 82, "#a8452e", 0, 2.5, 60), // raised red deck over the tanks
    box(0.6, 0.6, 82, "#d8c9a0", 3, 3.5, 60), // pipe runs
    box(0.6, 0.6, 82, "#d8c9a0", -3, 3.5, 60),
    box(14, 1, 1.5, "#d8c9a0", 0, 3.5, 60), // cargo manifold across the middle
    box(0.2, 1, 90, "#d8d4cc", 9.8, 2.5, 60.2), // safety rails
    box(0.2, 1, 90, "#d8d4cc", -9.8, 2.5, 60.2),
  ];
  for (const z of [30, 48, 72, 90]) parts.push(post(1.3, 1.2, "#e0d8c8", 0, 3.5, z, 8)); // tank domes
  // The barge has its own small side lights at the front corners
  return finish(parts, [...tugLights(), ...sideLights(9.5, 3.6, 104, 0.6)]);
}

// A lone tug, no barge
function tugAloneModel() {
  return finish(tugParts(false), tugLights());
}

// Container ship: dark hull with a red bottom, the white bridge block near the stern and stacks
// of colored containers. The settings give the size: the first one is about 250 m by 32 m,
// the big one about 300 m by 42 m.
function containerShipModel({ length, beam, bow, deck, bridgeZ, bays, stacks, minTiers, seed, topsides }) {
  const WHITE = "#ece7de";
  const plan = hullPlan(length, beam, bow, 10, true);
  const parts = [
    hull(plan, -5, 1.5, "#8c2f24"), // red bottom paint at the waterline
    hull(plan, 1.5, deck, topsides), // topsides
    box(beam - 2, 20, 14, WHITE, 0, deck, bridgeZ), // bridge block
    box(beam + 6, 2.2, 8, WHITE, 0, deck + 18, bridgeZ + 3), // bridge wings
    box(beam + 2, 1.5, 8.4, "#2a3440", 0, deck + 16.2, bridgeZ + 3), // bridge windows
    box(7, 10, 9, "#22272d", 0, deck + 18, bridgeZ - 12), // funnel
    box(7.2, 2, 9.2, "#d06a2c", 0, deck + 24, bridgeZ - 12), // company band on the funnel
    post(0.3, 8, "#2b2b2b", 0, deck + 20.2, bridgeZ - 2), // mast on the bridge roof
    post(0.3, 14, "#2b2b2b", 0, deck, length / 2 - 12), // mast at the bow
  ];
  // Container stacks: rows (bays) along the deck, each split into stacks across the ship
  const colors = ["#a83a2c", "#2f5d8a", "#2e7d78", "#c9772f", "#7d8a8f", "#6e2f3b", "#d1b04a", "#3f6b3a"];
  const rand = parkMiller(seed); // seeded, so the container colors are the same on every visit
  const narrowFrom = length / 2 - bow - 10;
  for (let bay = 0; bay < bays; bay++) {
    const z = bridgeZ + 16 + bay * 13.5;
    // Near the bow the hull narrows, so the stacks get narrower too
    const room = z > narrowFrom ? (beam - 4) * (1 - (z - narrowFrom) / (bow + 20)) : beam - 4;
    const w = room / stacks;
    for (let s = 0; s < stacks; s++) {
      const tiers = minTiers + Math.floor(rand() * 4); // how many containers high
      const color = colors[Math.floor(rand() * colors.length)];
      parts.push(box(w - 0.3, tiers * 2.6, 12.2, color, -room / 2 + w * (s + 0.5), deck, z));
    }
  }
  // Lights: the bridge windows, cabin windows on the front of the block, side and mast lights
  const lights = [
    box(beam, 0.8, 0.3, WARM, 0, deck + 16.55, bridgeZ + 7.25),
    ...sideLights(beam / 2 + 3.4, deck + 18.4, bridgeZ + 3, 1.4),
    whiteLight(0, deck + 28.2, bridgeZ - 2, 1.4),
    whiteLight(0, deck + 14, length / 2 - 12, 1.4),
  ];
  const rand2 = parkMiller(seed + 1);
  paneRows(lights, parts, rand2, { width: beam - 4, rows: 3, y0: deck + 4, rowGap: 3.8, frontZ: bridgeZ + 7 });
  sidePanes(lights, parts, rand2, { halfWidth: beam / 2 - 1, z0: bridgeZ - 7, length: 14, rows: 3, y0: deck + 4, rowGap: 3.8 });
  return finish(parts, lights);
}

// Oil tanker: about 250 m long and 44 m wide, black topsides over a dark red bottom, a low flat
// red deck with pipe runs and a manifold in the middle, and the white accommodation block with
// the bridge and funnel at the stern. An escort tug runs alongside on the right side.
function tankerModel() {
  const WHITE = "#ece7de";
  const BLACK = "#2a2c31";
  const PIPE = "#c9c2b2";
  const deck = 10;
  const plan = hullPlan(250, 44, 45, 14, true);
  const parts = [
    hull(plan, -12, 1, "#7a2a22"), // dark red bottom at the waterline
    hull(plan, 1, deck, BLACK), // black topsides
    hull(hullPlan(246, 42, 44, 13, true), deck, deck + 0.3, "#8a3b2e"), // red deck
    box(22, 2.5, 12, BLACK, 0, deck, 106), // raised forecastle at the bow
    // Pipe runs along the deck, from the bridge block to the forecastle
    ...[-6, -3, 0, 3, 6].map((x) => box(0.9, 0.9, 170, PIPE, x, deck + 0.3, 5)),
    box(1.6, 0.3, 175, "#d0cfc8", 9, deck + 3.4, 2), // raised catwalk
    // Cargo manifold: pipes across the deck where the hoses connect, and a hose crane
    box(38, 1.1, 1.1, PIPE, 0, deck + 1.2, -3),
    box(38, 1.1, 1.1, PIPE, 0, deck + 1.2, 3),
    post(0.8, 10, "#e3c03a", 12, deck + 0.3, 0),
    arm(0.8, 16, "#e3c03a", 0.35, -1.2, 12, deck + 10, 0),
    // Accommodation block, bridge deck and funnel at the stern
    box(34, 16, 22, WHITE, 0, deck, -98),
    box(42, 3.2, 10, WHITE, 0, deck + 16, -92), // bridge deck with wings
    box(42.2, 1.3, 10.2, "#26313a", 0, deck + 17.2, -92), // bridge windows (dark glass)
    box(43, 0.4, 10.6, "#d8d4cc", 0, deck + 19.2, -92), // bridge roof
    box(9, 13, 10, BLACK, 0, deck + 16, -106), // funnel
    box(9.2, 2.2, 10.2, "#b3352a", 0, deck + 23, -106), // red band on the funnel
    box(3.5, 3.5, 9, "#f07a2a", 0, deck + 1, -119), // orange free-fall lifeboat on the stern
    post(0.35, 9, "#2b2b2b", 0, deck + 19.6, -94), // mast on the bridge roof
    post(0.35, 12, "#2b2b2b", 0, deck + 2.5, 112), // mast on the forecastle
  ];
  // Small tank hatches in two rows
  for (let z = -70; z <= 80; z += 30) {
    parts.push(box(2, 0.8, 2, "#8c8c88", 12, deck + 0.3, z), box(2, 0.8, 2, "#8c8c88", -12, deck + 0.3, z));
  }
  const lights = [
    box(40, 0.7, 0.3, WARM, 0, deck + 17.5, -86.8), // lit bridge windows
    ...sideLights(21.6, deck + 17.6, -88, 1.6),
    whiteLight(0, deck + 28.6, -94, 1.6), // masthead lights
    whiteLight(0, deck + 14.5, 112, 1.6),
    whiteLight(0, deck + 1, -124.5, 1.2), // stern light
  ];
  const rand = parkMiller(31);
  paneRows(lights, parts, rand, { width: 32, rows: 4, y0: deck + 2.5, rowGap: 3.5, frontZ: -87 });
  sidePanes(lights, parts, rand, { halfWidth: 17, z0: -109, length: 22, rows: 4, y0: deck + 2.5, rowGap: 3.5 });
  // Escort tug: 40 m to the right of the tanker, near its stern, moving with it
  const tug = mergeGeometries(tugParts(false));
  tug.translate(-40, 0, -40);
  const tugGlow = mergeGeometries(tugLights());
  tugGlow.translate(-40, 0, -40);
  parts.push(tug);
  lights.push(tugGlow);
  return finish(parts, lights);
}

// Bulk carrier: about 200 m long and 32 m wide, green hull over a red bottom, seven cargo hatches,
// four yellow deck cranes between them, the white superstructure at the stern.
function bulkCarrierModel() {
  const WHITE = "#ece7de";
  const GREEN_HULL = "#3a7560";
  const YELLOW = "#e8c23a";
  const deck = 13;
  const plan = hullPlan(200, 32, 40, 10, true);
  const parts = [
    hull(plan, -10, 1, "#7c2a22"), // red bottom
    hull(plan, 1, deck, GREEN_HULL), // green topsides
    hull(hullPlan(196, 30.5, 39, 9, true), deck, deck + 0.2, "#7a7d78"), // grey deck
    box(20, 3, 12, GREEN_HULL, 0, deck, 86), // forecastle
    // Superstructure, bridge and funnel at the stern
    box(28, 12, 16, WHITE, 0, deck, -80),
    box(32, 3, 9, WHITE, 0, deck + 12, -76), // bridge deck with wings
    box(32.2, 1.2, 9.2, "#2a3440", 0, deck + 13, -76), // bridge windows (dark glass)
    box(7, 9, 7, "#1c1c1f", 0, deck + 12, -86), // funnel
    box(7.2, 1.8, 7.2, "#c9772f", 0, deck + 17, -86), // band on the funnel
    post(0.3, 8, "#2b2b2b", 0, deck + 15, -78), // mast on the bridge
    post(0.3, 11, "#2b2b2b", 0, deck + 3, 92), // mast at the bow
  ];
  // Cargo hatches: a raised coaming with a cover on top
  for (const z of [-56, -35, -14, 7, 28, 49, 70]) {
    parts.push(box(23.5, 1, 16.5, "#24473a", 0, deck, z), box(22, 1.4, 15, "#5d6f7d", 0, deck + 1, z));
  }
  // Four cranes between the hatches: a post, a little cab and an arm raised forward
  [-45, -3, 38, 59].forEach((z, i) => {
    parts.push(post(1.5, 7, YELLOW, 0, deck, z, 8));
    parts.push(box(4, 3.5, 4.5, YELLOW, 0, deck + 7, z));
    parts.push(arm(1, 24, YELLOW, 0.5, i % 2 ? 0.35 : -0.35, 0, deck + 9, z));
  });
  const lights = [
    box(30, 0.6, 0.3, WARM, 0, deck + 13.3, -71.3), // lit bridge windows
    ...sideLights(16.4, deck + 13.4, -74, 1.4),
    whiteLight(0, deck + 23, -78, 1.4), // masthead lights (they double as anchor lights)
    whiteLight(0, deck + 14, 92, 1.4),
  ];
  const rand = parkMiller(53);
  paneRows(lights, parts, rand, { width: 26, rows: 3, y0: deck + 2, rowGap: 3.4, frontZ: -72 });
  sidePanes(lights, parts, rand, { halfWidth: 14, z0: -88, length: 16, rows: 3, y0: deck + 2, rowGap: 3.4 });
  return finish(parts, lights);
}

// Luxury yacht: about 60 m long and 11 m wide, a sleek white hull, three stepped decks with dark
// tinted windows, a radar arch and a mast. Warm lights show through the tinted glass.
function yachtModel() {
  const WHITE = "#f7f8f8";
  const TINT = "#1b2228";
  // One deck level: a white slab with a slightly wider band of tinted glass around it
  const level = (length, width, bow, yBottom, yTop, shift) => {
    const slab = hull(hullPlan(length, width, bow, 3, true), yBottom, yTop, WHITE);
    const glass = hull(hullPlan(length - 2, width + 0.2, bow - 1, 3, true), yBottom + 0.7, yTop - 0.6, TINT);
    slab.translate(0, 0, shift);
    glass.translate(0, 0, shift);
    return [slab, glass];
  };
  const plan = hullPlan(60, 11, 20, 3, true);
  const parts = [
    hull(plan, -2.5, 0.6, "#5f6d7b"), // grey band at the waterline
    hull(plan, 0.6, 4, WHITE), // white hull
    box(9, 0.1, 6, "#a47a52", 0, 4, -26), // teak swim deck at the stern
    ...level(42, 9.6, 14, 4, 7, -6), // main deck saloon
    ...level(30, 8.4, 11, 7, 9.6, -8), // upper deck
    ...level(16, 7, 7, 9.6, 11.4, -9), // bridge deck
    box(0.4, 2.2, 0.8, WHITE, 2.8, 11.4, -12), // radar arch
    box(0.4, 2.2, 0.8, WHITE, -2.8, 11.4, -12),
    box(6, 0.5, 1.2, WHITE, 0, 13.6, -12),
    post(0.12, 4, WHITE, 0, 11.4, -8), // mast
  ];
  // Warm cabin lights: a few panes behind the tinted glass on each deck, both sides
  const lights = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) lights.push(box(0.15, 0.9, 2.4, WARM, side * 4.95, 5.1, -22 + i * 5.5));
    for (let i = 0; i < 4; i++) lights.push(box(0.15, 0.8, 2.2, WARM, side * 4.35, 7.9, -19 + i * 5.5));
  }
  lights.push(...sideLights(3.7, 10.2, -5, 0.5), whiteLight(0, 15.4, -8, 0.5), whiteLight(0, 4.2, -29.6, 0.4));
  return finish(parts, lights);
}

// Cruise ship: about 300 m long and 38 m wide, white with a navy hull bottom, stepped upper decks
// covered in window rows, lifeboats along the sides, a pool deck and a funnel near the stern.
function cruiseShipModel() {
  const WHITE = "#f4f2ee";
  const NAVY = "#2e4568";
  const plan = hullPlan(300, 38, 70, 18, true);
  const parts = [
    hull(plan, -8, 1, NAVY), // navy bottom
    hull(plan, 1, 14, WHITE), // white hull
  ];
  // Stepped superstructure: two big deck blocks, then the sun deck
  const block1 = hull(hullPlan(250, 36, 45, 14, false), 14, 38, WHITE);
  block1.translate(0, 0, -15);
  const block2 = hull(hullPlan(190, 32, 30, 12, false), 38, 46, WHITE);
  block2.translate(0, 0, -25);
  parts.push(block1, block2);
  parts.push(box(26, 4, 80, WHITE, 0, 46, -30)); // sun deck
  parts.push(box(10, 0.3, 20, "#3aa6c9", 0, 50, -20)); // pool
  parts.push(box(10, 12, 18, WHITE, 0, 50, -85), box(10.2, 3, 18.2, NAVY, 0, 59, -85)); // funnel
  parts.push(box(30, 1.4, 0.3, "#26313a", 0, 41, 66)); // bridge windows across the front
  // Dark portholes along the hull, and orange lifeboats under the first decks
  for (const side of [-1, 1]) {
    parts.push(box(0.3, 1, 220, "#26313a", side * 19.05, 8, 0));
    for (let i = 0; i < 9; i++) parts.push(box(2.2, 2.6, 10, "#f07a2a", side * 18.7, 15, -90 + i * 20));
  }
  // Window rows on the deck blocks: dark glass strips with lit cabins along them
  const rand = parkMiller(71);
  const lights = [];
  const rows = [
    { y: 19.5, half: 18, from: -125, to: 80 },
    { y: 23, half: 18, from: -125, to: 80 },
    { y: 26.5, half: 18, from: -125, to: 80 },
    { y: 30, half: 18, from: -125, to: 80 },
    { y: 33.5, half: 18, from: -125, to: 80 },
    { y: 40, half: 16, from: -110, to: 45 },
    { y: 43, half: 16, from: -110, to: 45 },
  ];
  for (const r of rows) {
    for (const side of [-1, 1]) {
      parts.push(box(0.3, 1.1, r.to - r.from, "#2a3440", side * (r.half + 0.05), r.y, (r.from + r.to) / 2));
      for (let z = r.from + 4; z < r.to - 4; z += 9) {
        if (rand() < 0.6) lights.push(box(0.3, 1.1, 6, WARM, side * (r.half + 0.15), r.y, z));
      }
    }
  }
  lights.push(box(28, 1, 0.3, WARM, 0, 41.2, 66.1)); // lit bridge
  lights.push(...sideLights(17, 44, 60, 1.4), whiteLight(0, 63, -85, 1.4), whiteLight(0, 15, 140, 1.4));
  return finish(parts, lights);
}

// Water taxi: about 20 m, bright yellow with a black and white checker band.
function waterTaxiModel() {
  const YELLOW = "#f2c12e";
  const plan = hullPlan(20, 6.5, 7, 1.5, true);
  const parts = [
    hull(plan, -1, 1.5, YELLOW),
    box(5.6, 2.8, 12, YELLOW, 0, 1.5, -1.5), // cabin
    box(5.7, 1.1, 11, "#26313a", 0, 2.6, -1.5), // cabin windows (dark glass)
    box(6, 0.3, 12.6, "#f4f1ea", 0, 4.3, -1.5), // white roof
    post(0.08, 1.5, "#2b2b2b", 0, 4.6, -1.5), // little light mast
  ];
  // Checker band: two rows of little alternating squares along both sides of the cabin
  for (const side of [-1, 1]) {
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 15; i++) {
        const dark = (i + row) % 2 === 1;
        parts.push(box(0.1, 0.45, 0.8, dark ? "#111111" : "#ffffff", side * 2.85, 1.65 + row * 0.45, -7.1 + i * 0.8));
      }
    }
  }
  return finish(parts, [...sideLights(3.1, 3.7, 3.5, 0.4), whiteLight(0, 6.1, -1.5, 0.4)]);
}

// ---------- Routes ----------
// Each route is a function of time that returns where the boat is, which way it is heading,
// and how fast it is going (meters per second). Each route reuses one result object, so no
// garbage is made every frame (place() reads it right away).

function curveFrom(points, closed) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, "centripetal");
  curve.arcLengthDivisions = 1000; // finer steps, so the speed stays even along long routes
  return curve;
}

// A closed loop driven at a steady speed. start is where on the loop the boat begins (0 to 1).
function loopRoute(points, speed, start) {
  const curve = curveFrom(points, true);
  const length = curve.getLength();
  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const out = { pos, dir, speed };
  return (time) => {
    const u = (((start + (time * speed) / length) % 1) + 1) % 1;
    curve.getPointAt(u, pos);
    curve.getTangentAt(u, dir);
    return out;
  };
}

// A back-and-forth trip: speed up gently, cruise, slow into the slip, wait, then go back.
// lane moves the boat to its right in the middle of the trip, so two ferries pass side by side.
function shuttleRoute(points, speed, startTime, lane) {
  const curve = curveFrom(points, false);
  const length = curve.getLength();
  const EASE = 250; // meters spent speeding up and slowing down at each end
  const PAUSE = 40; // seconds waiting at each terminal
  const tEase = (2 * EASE) / speed;
  const tMove = (length + 2 * EASE) / speed;
  const leg = tMove + PAUSE;
  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const out = { pos, dir, speed: 0 };
  return (time) => {
    const t = startTime + time;
    const k = Math.floor(t / leg); // which trip this is; odd trips run backward
    const tau = t - k * leg; // seconds into this trip
    let d; // distance covered on this trip
    let v; // current speed
    if (tau < tEase) {
      v = (speed * tau) / tEase;
      d = 0.5 * v * tau;
    } else if (tau < tMove - tEase) {
      v = speed;
      d = EASE + speed * (tau - tEase);
    } else if (tau < tMove) {
      const left = tMove - tau;
      v = (speed * left) / tEase;
      d = length - 0.5 * v * left;
    } else {
      v = 0;
      d = length;
    }
    const back = k % 2 === 1;
    const u = Math.min(1, Math.max(0, back ? 1 - d / length : d / length));
    curve.getPointAt(u, pos);
    curve.getTangentAt(u, dir);
    if (back) dir.negate();
    // Keep to the right, most in the middle of the crossing, none at the slips
    const offset = lane * Math.sin(Math.PI * u);
    pos.x += -dir.z * offset;
    pos.z += dir.x * offset;
    out.speed = v;
    return out;
  };
}

// A ship that stays in one spot. At anchor it swings slowly back and forth around its heading
// (swing is how far, in radians); tied up at a pier (swing 0) it does not turn at all.
// heading is the angle of the bow: 0 points south (+Z), PI / 2 points east (+X), PI points north.
function mooredRoute(x, z, heading, swing, period) {
  const pos = new THREE.Vector3(x, 0, z);
  const dir = new THREE.Vector3();
  const out = { pos, dir, speed: 0.02 }; // barely moving: no wake, but it still turns
  return (time) => {
    const a = heading + swing * Math.sin((2 * Math.PI * time) / period);
    dir.set(Math.sin(a), 0, Math.cos(a));
    return out;
  };
}

// A narrow loop along a river or channel: up one side, a turn, and back down the other.
// center is a list of [x, z] points down the middle; boats keep to the right of it.
function channelLoop(center, halfWidth) {
  const right = [];
  const left = [];
  for (let i = 0; i < center.length; i++) {
    const a = center[Math.max(0, i - 1)];
    const b = center[Math.min(center.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const rx = -dz / len; // the right-hand side when heading down the list
    const rz = dx / len;
    right.push([center[i][0] + rx * halfWidth, center[i][1] + rz * halfWidth]);
    left.push([center[i][0] - rx * halfWidth, center[i][1] - rz * halfWidth]);
  }
  return right.concat(left.reverse());
}

// An oval loop with a little wobble, for the sailboats
function oval(cx, cz, rx, rz) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const wobble = 1 + 0.12 * Math.sin(i * 2.3 + cx * 0.01);
    pts.push([cx + Math.cos(a) * rx * wobble, cz + Math.sin(a) * rz * wobble]);
  }
  return pts;
}

// Where things are (meters from the statue)
const WHITEHALL = [2560, -1180]; // just off the slips, so the hull stays on the water
const ST_GEORGE = [-2220, 4990];
const FERRY_PATH = [WHITEHALL, [2150, -750], [600, 1400], [-1500, 3800], ST_GEORGE];
const EAST_RIVER = [[3750, -1350], [4100, -1775], [4450, -1900], [5000, -1950], [5700, -2150], [6080, -2520], [6250, -3100], [6450, -3700], [6550, -4400], [6400, -5000], [6450, -5600]];
const HUDSON = [[1700, -1900], [1800, -3000], [1900, -4200], [2000, -5400]];

// The big ships' routes. They were checked against the land outlines, and they stay clear of
// the camera's low passes (the dive near the statue and the run under the Brooklyn Bridge).
// The East River boats keep to the Brooklyn side, away from where the camera skims the water.
// Tanker: a wide loop around the statue and north of Ellis Island, passing between the camera's
// low circle and the ferry lane on the east side
const TANKER_LOOP = [[-1000, -1300], [300, -1480], [950, -1300], [1180, -800], [1170, -200], [1160, 270], [800, 750], [150, 1050], [-600, 950], [-1150, 450], [-1400, -300]];
// Yacht: a long lap north of the statue's island, over to the Battery and back (it crosses the tanker's loop)
const YACHT_LOOP = [[-480, -420], [-400, -540], [200, -560], [800, -580], [1350, -700], [1800, -920], [2050, -1080], [1900, -800], [1400, -520], [800, -360], [200, -330], [-400, -320]];
// Big container ship: up and down the Hudson, between the water taxi and the open water to the west
const HUDSON_SHIP_LOOP = [[1350, -2300], [1500, -3500], [1580, -4700], [1650, -5500], [1450, -5950], [1150, -5600], [1050, -4600], [950, -3500], [850, -2500], [1050, -2050]];
// Fuel barge: from the mouth of the East River down Buttermilk Channel, past Governors Island
const FUEL_LANE = [[3250, -950], [3200, -650], [3100, -300], [2950, 50], [2880, 250]];
const BULK_ANCHOR = [650, -130]; // just east of the statue, between the camera's first climb and the yacht's lane
const SHIP_ANCHOR = [1200, 1400]; // the anchorage in the middle of the Upper Bay, under the camera's way back to the statue
const CRUISE_PIER = [2750, -5930]; // the Manhattan cruise terminal piers on the Hudson, bow out to the river

// The tanker and the yacht cross paths, so their laps are timed together: the yacht does exactly
// two laps for each tanker lap, which means they always meet the same way and never collide.
const TANKER_LAP = 1800; // seconds per tanker lap (about 4.7 m/s)
const YACHT_LAP = TANKER_LAP / 2;

// The speed that takes a boat around a closed loop in the given number of seconds
function lapSpeed(points, seconds) {
  return curveFrom(points, true).getLength() / seconds;
}

// A breeze from the southwest, for the sailboats to heel away from
const WIND = new THREE.Vector2(0.7, -0.7).normalize();

// ---------- Build everything ----------

export function buildBoats(shared) {
  // shared is not needed (the boats keep their own clock), it is taken to match the other modules
  const group = new THREE.Group();
  group.name = "boats";
  const boats = [];

  // All boat bodies share one material; the colors come from the vertex colors.
  // Built per-call (not module-level) so world.js's unmount cleanup, which disposes
  // every material it finds via scene.traverse, can't dispose a shared instance out
  // from under a second mount (React.StrictMode double-invokes effects in dev).
  const bodyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.75,
    metalness: 0.05,
    side: THREE.DoubleSide, // sails are single triangles, seen from both sides
  });

  // Lit windows and navigation lights: not darkened by tone mapping, so they glow at sunset and night
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

  // Add one boat: a holder that moves and turns on the water, a body inside it that bobs and
  // rolls (with its lights), and a wake that stays flat behind the stern. Ships that stay in
  // one spot get no wake.
  function addBoat(name, model, route, opts) {
    const holder = new THREE.Group();
    holder.name = name;
    const body = new THREE.Group();
    body.add(new THREE.Mesh(model.body, bodyMat));
    if (model.lights) body.add(new THREE.Mesh(model.lights, lightMat));
    holder.add(body);
    const wake = opts.wake ? makeWake(opts.wake[0], opts.wake[1], opts.wake[2]) : null;
    if (wake) holder.add(wake);
    group.add(holder);
    boats.push({
      holder,
      body,
      wake,
      route,
      cruise: opts.cruise, // normal speed, used to fade the wake when the boat slows
      bob: opts.bob, // up and down, meters
      roll: opts.roll, // side to side, radians
      phase: boats.length * 1.7, // so the boats do not all bob together
      sails: !!opts.sails,
    });
  }

  // Staten Island Ferries: about 8 m/s, both on the same run, one going each way
  const ferry = ferryModel();
  addBoat("ferry-1", ferry, shuttleRoute(FERRY_PATH, 8, 400, 45), { cruise: 8, bob: 0.06, roll: 0.01, wake: [9, 160, -47] });
  addBoat("ferry-2", ferry, shuttleRoute(FERRY_PATH, 8, 1600, 45), { cruise: 8, bob: 0.06, roll: 0.01, wake: [9, 160, -47] });

  // Sailboats: slow loops in the Upper Bay, each a slightly different sail color
  const sailColors = ["#f6f1e6", "#f3e2c4", "#f6f1e6", "#e9c9a8"];
  const sailLoops = [oval(1500, 2500, 450, 350), oval(-450, 550, 220, 160), oval(300, 720, 150, 100), oval(3280, -1320, 100, 80)];
  sailLoops.forEach((loop, i) => {
    addBoat(`sailboat-${i + 1}`, sailboatModel(sailColors[i]), loopRoute(loop, 2.5 + i * 0.3, i * 0.27), { cruise: 3, bob: 0.12, roll: 0.04, wake: [1.6, 25, -6], sails: true });
  });

  // Tug and barge: slowly up the East River as far as the bend and back down, starting just below the bridge
  addBoat("tug-barge", tugModel(), loopRoute(channelLoop(EAST_RIVER.slice(0, 8), 30), 3, 0.02), { cruise: 3, bob: 0.05, roll: 0.012, wake: [5, 60, -15] });

  // Container ship: at anchor in the Upper Bay, bow to the southwest, swinging slowly with the tide
  const firstShip = { length: 250, beam: 32, bow: 55, deck: 13, bridgeZ: -98, bays: 14, stacks: 4, minTiers: 2, seed: 7, topsides: "#1e2a36" };
  addBoat("container-ship", containerShipModel(firstShip), mooredRoute(...SHIP_ANCHOR, 3.6, 0.25, 600), { cruise: 1, bob: 0.03, roll: 0.004 });

  // Water taxis: quick loops, one on the Hudson and one on the East River
  const taxi = waterTaxiModel();
  addBoat("taxi-hudson", taxi, loopRoute(channelLoop(HUDSON, 90), 12, 0.3), { cruise: 12, bob: 0.08, roll: 0.03, wake: [3, 70, -10] });
  addBoat("taxi-east", taxi, loopRoute(channelLoop(EAST_RIVER.slice(0, 7), 70), 12, 0.6), { cruise: 12, bob: 0.08, roll: 0.03, wake: [3, 70, -10] });

  // Oil tanker with its escort tug: about 4.7 m/s, 30 minutes per loop
  const tankerSpeed = lapSpeed(TANKER_LOOP, TANKER_LAP);
  addBoat("oil-tanker", tankerModel(), loopRoute(TANKER_LOOP, tankerSpeed, 0.15), { cruise: tankerSpeed, bob: 0.03, roll: 0.003, wake: [22, 380, -125] });

  // Bulk carrier at anchor, bow to the east, swinging a little with the tide
  addBoat("bulk-carrier", bulkCarrierModel(), mooredRoute(...BULK_ANCHOR, Math.PI / 2, 0.15, 700), { cruise: 1, bob: 0.03, roll: 0.004 });

  // Big container ship: 5 m/s up the Hudson and back
  const bigShip = { length: 300, beam: 42, bow: 65, deck: 15, bridgeZ: -118, bays: 18, stacks: 6, minTiers: 3, seed: 19, topsides: "#20403a" };
  addBoat("container-ship-2", containerShipModel(bigShip), loopRoute(HUDSON_SHIP_LOOP, 5, 0.05), { cruise: 5, bob: 0.03, roll: 0.003, wake: [20, 340, -150] });

  // Tug pushing the fuel barge through Buttermilk Channel and back
  addBoat("tug-fuel-barge", fuelBargeModel(), loopRoute(channelLoop(FUEL_LANE, 45), 3.2, 0.5), { cruise: 3.2, bob: 0.05, roll: 0.01, wake: [5, 60, -15] });

  // A lone tug circling the anchored container ship, as if waiting to help it
  addBoat("tug-free", tugAloneModel(), loopRoute(oval(1250, 1450, 330, 240), 6, 0), { cruise: 6, bob: 0.07, roll: 0.02, wake: [5, 70, -15] });

  // Luxury yacht: about 6 m/s north of the statue and over to the Battery, two laps per tanker lap
  const yachtSpeed = lapSpeed(YACHT_LOOP, YACHT_LAP);
  addBoat("yacht", yachtModel(), loopRoute(YACHT_LOOP, yachtSpeed, 0.9), { cruise: yachtSpeed, bob: 0.06, roll: 0.012, wake: [5.5, 110, -30] });

  // Cruise ship tied up at the pier, bow pointing west: no swing, only a tiny bob
  addBoat("cruise-ship", cruiseShipModel(), mooredRoute(...CRUISE_PIER, -Math.PI / 2, 0, 1), { cruise: 1, bob: 0.02, roll: 0.002 });

  // Put every boat where its route says at a given time
  function place(time) {
    for (const b of boats) {
      const { pos, dir, speed } = b.route(time);
      b.holder.position.set(pos.x, 0, pos.z);
      // Face the way the boat is going (its nose is +Z); keep the old heading while stopped
      if (speed > 0.01) b.holder.rotation.y = Math.atan2(dir.x, dir.z);
      // Gentle bob, roll and pitch from a few sine waves
      const w = time * 1.1 + b.phase;
      b.body.position.y = b.bob * Math.sin(w);
      b.body.rotation.z = b.roll * Math.sin(w * 0.8 + 1);
      b.body.rotation.x = b.roll * 0.5 * Math.sin(w * 1.3 + 2);
      // Sailboats lean away from the wind: more when it blows across them
      if (b.sails) b.body.rotation.z += 0.16 * (WIND.x * -dir.z + WIND.y * dir.x);
      // The wake fades out as the boat slows down (ferries at the slips)
      if (b.wake) {
        b.wake.material.opacity = WAKE_OPACITY * Math.min(1, speed / b.cruise);
        b.wake.visible = speed > 0.05;
      }
    }
  }

  let clock = 0; // our own clock, so the boats pick up where they left off after a pause
  place(clock);

  // Called every frame. calm (reduced motion) means the boats stay exactly where they are.
  function update(dt, t, calm) {
    if (calm) return;
    clock += Math.min(dt, 0.1); // a long frame (tab switch) should not make the boats jump
    place(clock);
  }

  return { group, update };
}
