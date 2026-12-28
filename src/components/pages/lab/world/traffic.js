// Car traffic for the harbor world: tiny cars driving along the main roads and bridges of Lower and
// Midtown Manhattan and the Brooklyn waterfront, each with a warm white headlight in front and a red
// taillight behind. From far away the cars are just moving dots of light, so the lights are the main
// thing: by day they are faint, at night the roads turn into rivers of light.
//
// How it works:
// - Every road is a list of lat/lon waypoints, turned into scene meters with toXZ() and smoothed with a
//   THREE.CatmullRomCurve3. Each road has lanes offset to the side of that center line; cars drive on the
//   right, so lanes on the right of the waypoint order go forward and lanes on the left go backward.
// - The Brooklyn Bridge lanes are built from the same deck math as world/bridge.js (BRIDGE and
//   bridgeRoadY from geo.js), so the cars sit on the cambered deck and slope down to the
//   anchorages and the stone approaches.
// - All cars share three draw calls: one InstancedMesh for the bodies, one THREE.Points for the
//   headlights and one for the taillights. The light sprite is a soft round dot drawn in the shader.
//
// The road lines are approximate (within about 30 m): waypoints were picked by hand and checked against
// the OpenStreetMap road ways (FDR Drive, West Street / 12th Avenue, Broadway, 5th and 7th Avenue, 42nd,
// 34th and Canal Street, Brooklyn-Queens and Gowanus Expressway, Manhattan Bridge), data
// (c) OpenStreetMap contributors. Heights of the Manhattan Bridge ramps are guessed. Streets are flat
// at y = 1.6 (ground is at 1.2). Nothing is downloaded at runtime.
import * as THREE from "three";
import { toXZ, mulberry32, BRIDGE, bridgeRoadY } from "./geo.js";

const STREET_Y = 1.6; // street level for cars (land ground is 1.2)

// Brooklyn Bridge: the deck sizes come from geo.js (shared with bridge.js), the rest is only here
const END = BRIDGE.half + BRIDGE.side; // midspan to anchorage face
const ANCHOR_TOP = 36; // length of the roadway over each anchorage
const APPROACH = 120; // stone approach length (it drops from the anchorage to 14 m)
const APPROACH_LOW = 14;
const RAMP = 160; // ramp beyond the stone approach, down to the street (bridge.js buildRamp draws it)

// Height of the Brooklyn Bridge road anywhere along its length: the deck itself (geo.js), then
// flat over the anchorages, down the stone approaches and down the ramps to the street
function laneY(x) {
  const ax = Math.abs(x);
  if (ax <= END) return bridgeRoadY(x);
  if (ax <= END + ANCHOR_TOP) return BRIDGE.roadAnchor;
  if (ax <= END + ANCHOR_TOP + APPROACH) {
    const t = (ax - END - ANCHOR_TOP) / APPROACH;
    return BRIDGE.roadAnchor + (APPROACH_LOW - BRIDGE.roadAnchor) * t;
  }
  const t = Math.min((ax - END - ANCHOR_TOP - APPROACH) / RAMP, 1);
  return APPROACH_LOW + (STREET_Y - APPROACH_LOW) * t;
}

// Sizes and speeds
const CAR_L = 4.5;
const CAR_H = 1.5;
const CAR_W = 1.8;
const LIGHT_REACH = CAR_L / 2 + 0.1; // head and taillights sit just past the front and back of the body
const STEP = 4; // lanes are resampled into points this far apart
const GAP = [28, 62]; // random spacing between cars in a lane (a road can set its own "gap")
const HIGHWAY_GAP = [38, 72]; // the long highways get a little more room, to keep the car count down

// Body colors: about 30 percent yellow taxis, the rest a mix of ordinary car colors
const COLORS = [
  ["#f2b705", 0.3], // taxi
  ["#e6e6e2", 0.2], // white
  ["#141414", 0.17], // black
  ["#7b7e82", 0.15], // gray
  ["#5c1616", 0.09], // dark red
  ["#1c2b4c", 0.09], // dark blue
];

// The roads. pts are [lat, lon] or [lat, lon, y] (y defaults to street level). lanes are [offset, dir]: offset in meters to the right
// of the waypoint order, dir 1 drives in waypoint order and -1 drives the other way.
const TWO_WAY_HIGHWAY = [[4, 1], [7.5, 1], [-4, -1], [-7.5, -1]];
const TWO_WAY_STREET = [[2.5, 1], [-2.5, -1]];
const ONE_WAY_BACK = [[2, -1], [-2, -1]]; // avenues listed south to north that run southbound

// Set to true once world/ has a Manhattan Bridge model for the cars and walkers to sit on
export const MANHATTAN_BRIDGE_BUILT = false;

// The Manhattan Bridge, Canal St and Bowery to the Flatbush Avenue Extension (lat, lon, height).
// people.js walks the part between the anchorage ramps, so both files share this one list.
const MANHATTAN_BRIDGE_PTS = [
  [40.71582, -73.99488], // Canal St and Bowery plaza
  [40.71539, -73.99486, 6],
  [40.71435, -73.99473, 14],
  [40.71269, -73.9938, 28],
  [40.70903, -73.99175, 39.5], // Manhattan anchorage
  [40.7075, -73.9907, 41], // Manhattan tower
  [40.70605, -73.9898, 41.5], // midspan
  [40.7046, -73.9879, 41], // Brooklyn tower
  [40.701, -73.98715, 39], // Brooklyn anchorage
  [40.69936, -73.98635, 30],
  [40.69813, -73.98567, 18],
  [40.6965, -73.9848], // Flatbush Avenue Extension
];
export const MANHATTAN_BRIDGE_WALK = MANHATTAN_BRIDGE_PTS.slice(3, 11);

const ROADS = [
  {
    name: "Brooklyn Bridge",
    bridge: true, // built from the bridge.js deck math, not from waypoints
    pts: [[40.707267, -73.998339], [40.704102, -73.994359]], // the two tower centers
    lanes: [[6.5, 1], [10.6, 1], [-6.5, -1], [-10.6, -1]], // roadway slabs are 9.3 m wide at 8.55 m out
    speed: [12, 16],
  },
  {
    name: "Manhattan Bridge",
    pts: MANHATTAN_BRIDGE_PTS,
    lanes: TWO_WAY_HIGHWAY,
    speed: [12, 17],
  },
  {
    name: "FDR Drive",
    pts: [
      [40.70138, -74.01257], // South Ferry
      [40.70187, -74.01039],
      [40.70282, -74.00842],
      [40.70469, -74.00544], // Wall St
      [40.70652, -74.00252], // Fulton St, Seaport
      [40.70832, -73.99916], // under the Brooklyn Bridge
      [40.70933, -73.99471],
      [40.70999, -73.99009], // under the Manhattan Bridge
      [40.71059, -73.985],
      [40.71154, -73.97868], // Corlears Hook
      [40.7164, -73.97574],
      [40.72008, -73.97496], // Houston St
      [40.72547, -73.97242],
      [40.73013, -73.97263], // 14th St
      [40.73599, -73.97481], // 23rd St
      [40.74393, -73.9716], // 34th St
    ],
    lanes: TWO_WAY_HIGHWAY,
    speed: [15, 20],
    gap: HIGHWAY_GAP,
  },
  {
    name: "West Side Highway",
    pts: [
      [40.7048, -74.01641], // Battery Place
      [40.70634, -74.01634],
      [40.70941, -74.01517],
      [40.71431, -74.01347], // Vesey St
      [40.71746, -74.01297], // Chambers St
      [40.72298, -74.0115], // Canal St
      [40.7291, -74.01056], // Houston St
      [40.73518, -74.00999],
      [40.73986, -74.00961], // Gansevoort St
      [40.74796, -74.00767], // 23rd St
      [40.75083, -74.00817],
      [40.75447, -74.00663],
      [40.75781, -74.0045], // 34th St
    ],
    lanes: [[6, 1], [9.5, 1], [-6, -1], [-9.5, -1]], // wide median
    speed: [14, 19],
    gap: HIGHWAY_GAP,
  },
  {
    name: "Brooklyn-Queens and Gowanus Expressway",
    pts: [
      [40.65511, -74.00688], // Gowanus over 3rd Ave
      [40.66495, -73.99664],
      [40.67015, -73.99752],
      [40.67592, -74.00115], // Hamilton Ave
      [40.68104, -74.00296],
      [40.68934, -73.99895], // Atlantic Ave
      [40.69537, -73.99838], // Brooklyn Heights cantilever
      [40.70004, -73.99599],
      [40.70097, -73.99457],
      [40.70171, -73.99198], // under the Brooklyn Bridge ramps
      [40.70159, -73.98997],
      [40.70117, -73.98762], // under the Manhattan Bridge
      [40.70064, -73.98571],
      [40.69973, -73.98458],
      [40.69726, -73.98176],
    ],
    lanes: [[3.5, 1], [-3.5, -1]],
    speed: [13, 18],
    gap: HIGHWAY_GAP,
  },
  {
    name: "Broadway",
    pts: [
      [40.70469, -74.01331], // Bowling Green
      [40.7078, -74.0117], // Wall St
      [40.71254, -74.00767], // City Hall
      [40.71905, -74.00218], // Canal St
      [40.72532, -73.99687], // Houston St
      [40.73118, -73.99192],
      [40.73479, -73.99074], // Union Square
      [40.7378, -73.99014],
      [40.74129, -73.98916], // Madison Square
      [40.7451, -73.98878],
      [40.74909, -73.988], // Herald Square
      [40.75225, -73.98752],
      [40.75592, -73.98638], // Times Square
    ],
    lanes: ONE_WAY_BACK,
    speed: [10, 13],
  },
  {
    name: "5th Avenue",
    pts: [
      [40.73186, -73.99666], // Washington Square
      [40.73799, -73.9922],
      [40.74412, -73.98771], // 23rd St
      [40.74835, -73.98462], // 34th St
      [40.75289, -73.98133], // 42nd St
      [40.75911, -73.97679],
    ],
    lanes: ONE_WAY_BACK,
    speed: [10, 13],
  },
  {
    name: "7th Avenue",
    pts: [
      [40.7382, -73.99994], // 14th St
      [40.74125, -73.99772],
      [40.74443, -73.9954], // 23rd St
      [40.75039, -73.99107], // 34th St
      [40.75664, -73.98651], // Times Square
      [40.75927, -73.98459],
    ],
    lanes: ONE_WAY_BACK,
    speed: [10, 13],
  },
  {
    name: "42nd Street",
    pts: [
      [40.75963, -73.99547], // 10th Ave
      [40.75723, -73.98979], // 8th Ave
      [40.7549, -73.98426], // 6th Ave
      [40.75344, -73.98076], // 5th Ave
      [40.75166, -73.97657], // Lexington Ave
      [40.74967, -73.97182], // 2nd Ave
      [40.74838, -73.96897], // 1st Ave
    ],
    lanes: TWO_WAY_STREET,
    speed: [10, 13],
  },
  {
    name: "34th Street",
    pts: [
      [40.75557, -74.00147], // 11th Ave
      [40.75226, -73.99361], // 8th Ave
      [40.74976, -73.98765], // Herald Square
      [40.74845, -73.98455], // 5th Ave
      [40.74699, -73.98112],
      [40.74445, -73.97509], // 2nd Ave
      [40.74326, -73.97226], // FDR Drive
    ],
    lanes: TWO_WAY_STREET,
    speed: [10, 13],
  },
  {
    name: "Canal Street",
    pts: [
      [40.72514, -74.0107], // West St
      [40.72168, -74.00507], // 6th Ave
      [40.71934, -74.00181], // Broadway
      [40.71812, -74.0001], // Lafayette St
      [40.71632, -73.99621], // Bowery
      [40.71538, -73.99347], // Manhattan Bridge plaza
      [40.71442, -73.99023], // East Broadway
    ],
    lanes: TWO_WAY_STREET,
    speed: [10, 13],
  },
];

// Center line of a normal road: waypoints to meters, smoothed, then evenly spaced points
function roadCenter(road) {
  const ctrl = road.pts.map(([lat, lon, y]) => {
    const p = toXZ(lat, lon);
    return new THREE.Vector3(p.x, y === undefined ? STREET_Y : y, p.z);
  });
  const curve = new THREE.CatmullRomCurve3(ctrl, false, "centripetal");
  const n = Math.max(2, Math.ceil(curve.getLength() / STEP));
  return curve.getSpacedPoints(n);
}

// Center line of the Brooklyn Bridge: straight along the tower axis, height from the deck math
function bridgeCenter() {
  const m = BRIDGE.manhattanTower, b = BRIDGE.brooklynTower;
  const mid = new THREE.Vector3((m.x + b.x) / 2, 0, (m.z + b.z) / 2);
  const along = new THREE.Vector3(b.x - m.x, 0, b.z - m.z).normalize();
  const reach = END + ANCHOR_TOP + APPROACH + RAMP;
  const pts = [];
  for (let x = -reach; x <= reach + 0.01; x += STEP / 2) {
    pts.push(new THREE.Vector3(mid.x + along.x * x, laneY(x), mid.z + along.z * x));
  }
  return pts;
}

// One lane: the center line shifted sideways, flipped if it drives backward, then resampled so the
// points are exactly STEP meters apart (that makes finding a car's spot a simple division)
function makeLane(center, offset, dir) {
  let pts = center.map((p, i) => {
    const a = center[Math.max(0, i - 1)];
    const b = center[Math.min(center.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    // right of the travel direction on the ground is (-tz, tx)
    return new THREE.Vector3(p.x - (tz / len) * offset, p.y, p.z + (tx / len) * offset);
  });
  if (dir < 0) pts = pts.reverse();

  const out = [pts[0].clone()];
  let need = STEP;
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1].clone();
    const b = pts[i];
    let seg = a.distanceTo(b);
    while (seg >= need) {
      a = a.lerp(b, need / seg);
      out.push(a.clone());
      seg = a.distanceTo(b);
      need = STEP;
    }
    need -= seg;
  }
  const flat = new Float32Array(out.length * 3);
  out.forEach((p, i) => p.toArray(flat, i * 3));
  return { pts: flat, count: out.length, length: (out.length - 1) * STEP };
}

// Light sprite shader: a soft round dot, sized in meters but never smaller than 3 pixels,
// brighter when the light faces the camera
function lightMaterial(color, back) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uSize: { value: 1.4 }, // glow size in meters
      uStrength: { value: 0.15 },
      uHalfH: { value: 500 }, // half the screen height in pixels, set before each draw
    },
    vertexShader: `
      attribute vec3 aDir;
      uniform float uSize;
      uniform float uHalfH;
      varying float vFace;
      varying float vPx;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 toCam = normalize(cameraPosition - world.xyz);
        vFace = dot(toCam, ${back ? "-aDir" : "aDir"});
        vec4 mv = viewMatrix * world;
        gl_Position = projectionMatrix * mv;
        float px = uSize * projectionMatrix[1][1] * uHalfH / max(-mv.z, 1.0);
        gl_PointSize = clamp(px, 3.0, 64.0);
        vPx = gl_PointSize;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vFace;
      varying float vPx;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        // Close up: a soft glow. Far away the dot is only a few pixels, where that soft falloff
        // would leave almost nothing, so small dots are drawn solid instead.
        float soft = exp(-d * d * 5.0) * (1.0 - d);
        float solid = 1.0 - smoothstep(0.7, 1.0, d);
        float glow = mix(solid, soft, smoothstep(4.0, 14.0, vPx));
        float face = 0.3 + 0.7 * smoothstep(-0.3, 0.5, vFace);
        gl_FragColor = vec4(uColor * uStrength * face, glow);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

function lightPoints(count, color, back) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("aDir", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const mat = lightMaterial(color, back);
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; // the cars move, so a fixed bounding sphere would be wrong
  points.renderOrder = 2;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(size);
    mat.uniforms.uHalfH.value = size.y / 2;
  };
  return points;
}

export function buildTraffic() {
  const rand = mulberry32(4900); // seeded, so the traffic looks the same on every load
  const group = new THREE.Group();
  group.name = "traffic";

  // Lanes for every road, then cars dropped along each lane with random gaps
  const lanes = [];
  const cars = []; // { lane, s, speed, phase }
  // The Manhattan Bridge has no model yet, so its cars would float in a line over the East River:
  // leave that road out until the bridge exists (MANHATTAN_BRIDGE_BUILT)
  for (const road of ROADS.filter((r) => MANHATTAN_BRIDGE_BUILT || r.name !== "Manhattan Bridge")) {
    const center = road.bridge ? bridgeCenter() : roadCenter(road);
    for (const [offset, dir] of road.lanes) {
      const lane = makeLane(center, offset, dir);
      const laneIndex = lanes.length;
      lanes.push(lane);
      const speed = road.speed[0] + rand() * (road.speed[1] - road.speed[0]);
      const [gapMin, gapMax] = road.gap || GAP;
      let s = rand() * gapMax;
      while (s < lane.length - gapMin / 2) {
        cars.push({ lane: laneIndex, s, speed, phase: rand() * Math.PI * 2 });
        s += gapMin + rand() * (gapMax - gapMin);
      }
    }
  }
  const count = cars.length;

  // Bodies: one instanced box mesh, colored per car
  const bodyGeo = new THREE.BoxGeometry(CAR_L, CAR_H, CAR_W);
  bodyGeo.translate(0, CAR_H / 2, 0); // the box sits on the road instead of half inside it
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }), count);
  bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bodies.frustumCulled = false;
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    let r = rand();
    let pick = COLORS[0][0];
    for (const [hex, weight] of COLORS) {
      if (r < weight) { pick = hex; break; }
      r -= weight;
    }
    bodies.setColorAt(i, color.set(pick));
  }

  const heads = lightPoints(count, "#ffe2b0", false);
  const tails = lightPoints(count, "#ff1a0a", true);
  group.add(bodies, heads, tails);

  // Put every car at its spot on its lane: body matrix, headlight in front, taillight behind
  const m = bodies.instanceMatrix.array;
  const headPos = heads.geometry.attributes.position.array;
  const tailPos = tails.geometry.attributes.position.array;
  const headDir = heads.geometry.attributes.aDir.array;
  const tailDir = tails.geometry.attributes.aDir.array;
  function placeAll() {
    for (let i = 0; i < count; i++) {
      const car = cars[i];
      const lane = lanes[car.lane];
      const f = car.s / STEP;
      const k = Math.min(Math.floor(f), lane.count - 2);
      const t = f - k;
      const p = lane.pts;
      const a = k * 3, b = a + 3;
      const x = p[a] + (p[b] - p[a]) * t;
      const y = p[a + 1] + (p[b + 1] - p[a + 1]) * t;
      const z = p[a + 2] + (p[b + 2] - p[a + 2]) * t;
      // forward direction (with slope on ramps), right and up for the body box
      let fx = p[b] - p[a], fy = p[b + 1] - p[a + 1], fz = p[b + 2] - p[a + 2];
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      const hl = Math.hypot(fx, fz) || 1;
      const rx = -fz / hl, rz = fx / hl; // right, flat on the ground
      const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy; // up = right x forward
      const o = i * 16;
      m[o] = fx; m[o + 1] = fy; m[o + 2] = fz; m[o + 3] = 0;
      m[o + 4] = ux; m[o + 5] = uy; m[o + 6] = uz; m[o + 7] = 0;
      m[o + 8] = rx; m[o + 9] = 0; m[o + 10] = rz; m[o + 11] = 0;
      m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
      const j = i * 3;
      const L = LIGHT_REACH;
      headPos[j] = x + fx * L; headPos[j + 1] = y + 0.75 + fy * L; headPos[j + 2] = z + fz * L;
      tailPos[j] = x - fx * L; tailPos[j + 1] = y + 0.85 - fy * L; tailPos[j + 2] = z - fz * L;
      headDir[j] = fx; headDir[j + 1] = fy; headDir[j + 2] = fz;
      tailDir[j] = fx; tailDir[j + 1] = fy; tailDir[j + 2] = fz;
    }
    bodies.instanceMatrix.needsUpdate = true;
    heads.geometry.attributes.position.needsUpdate = true;
    heads.geometry.attributes.aDir.needsUpdate = true;
    tails.geometry.attributes.position.needsUpdate = true;
    tails.geometry.attributes.aDir.needsUpdate = true;
  }
  placeAll();

  // Move the cars: each lane has its own speed, and each car speeds up and slows down a little
  // (a slow wave, so cars never catch up with the one in front). At the end of a lane, back to the start.
  let time = 0;
  function update(dt, calm) {
    if (calm) return;
    dt = Math.min(dt, 0.1);
    time += dt;
    for (const car of cars) {
      const wobble = 1 + 0.08 * Math.sin(time * 0.3 + car.phase);
      car.s += car.speed * wobble * dt;
      const len = lanes[car.lane].length;
      if (car.s >= len) car.s -= len;
    }
    placeAll();
  }

  // Day to night: lights grow and brighten from faint dots to bright glows
  function setNight(n) {
    const k = Math.min(Math.max(n, 0), 1);
    heads.material.uniforms.uStrength.value = 0.15 + 1.6 * k;
    heads.material.uniforms.uSize.value = 1.4 + 2.2 * k;
    tails.material.uniforms.uStrength.value = 0.15 + 1.3 * k;
    tails.material.uniforms.uSize.value = 1.2 + 1.8 * k;
  }
  setNight(0);


  return { group, update, setNight };
}
