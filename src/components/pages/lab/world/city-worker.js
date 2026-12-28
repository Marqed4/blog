// Builds the NYC buildings mesh off the main thread, so the page never freezes while
// ~89,000 real footprints (NYC Open Data, see public/world/nyc) are turned into 3D.
// Each building becomes walls (a ring of quads from just below the waterline to its roof)
// plus a flat roof. The output is plain typed arrays, handed back without copying.
//
// Per-vertex data the city shader uses:
//   position  world meters (+X east, +Z south, +Y up, Statue of Liberty at the origin)
//   uv        x = meters walked along the wall, y = meters above the street: window grid
//   seed      x = a random number per building (material, window pattern), y = its height
//   center    the middle of the building's footprint (x, z), so a whole building can collapse at once
import { ShapeUtils, Vector2 } from "three";

// The worker's own global scope. Inside a Web Worker "self" is the right name; the lint rule
// that bans it is meant for normal page code, so it is switched off for this one line.
// eslint-disable-next-line no-restricted-globals
const scope = self;

scope.onmessage = async (e) => {
  // One or more building lists (the detailed core plus the citywide towers), joined into one mesh
  // If a download fails, say so to the page instead of going quiet (an error inside an async
  // handler does not reach worker.onerror, so the page would wait forever)
  let lists;
  try {
    lists = await Promise.all(e.data.urls.map((u) => fetch(u).then((r) => {
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      return r.json();
    })));
  } catch (err) {
    scope.postMessage({ error: String(err.message || err) });
    return;
  }
  // Skip the footprints on the Statue of Liberty's spot (her pedestal and Fort Wood): the world
  // draws the real statue model there, and the data would turn them into an office block
  const nearStatue = (b) => Math.hypot(b.pts[0][0], b.pts[0][1]) < 110;
  const list = [].concat(...lists).filter((b) => !nearStatue(b));

  // Count first, so every array is allocated once at its final size
  let verts = 0, idx = 0;
  for (const b of list) {
    const n = b.pts.length - 1; // the ring repeats its first point at the end
    if (n < 3) continue;
    verts += 2 * (n + 1);
    idx += 6 * n + 3 * (n - 2);
  }
  const pos = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const seed = new Float32Array(verts * 2);
  const center = new Float32Array(verts * 2);
  const index = new Uint32Array(idx);

  let v = 0, k = 0, s = 1;
  // A seeded random number per building (Park-Miller, multiply by 16807). Not the parkMiller in
  // geo.js: that one returns (s - 1) / 2147483646, this one s / 2147483647, and switching would
  // repaint every building with a different material
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const ring = [];
  for (const b of list) {
    const n = b.pts.length - 1;
    if (n < 3) continue;
    const ground = b.base || 0;
    const top = ground + b.h, bottom = -3, r = rand();
    const heights = [bottom, top];
    const first = v;
    // The middle of the footprint: the average of its corners
    let cx = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += b.pts[i][0]; cz += b.pts[i][1]; }
    cx /= n; cz /= n;
    let walked = 0;
    // Wall vertices: bottom and top at each corner, plus the first corner again so the
    // window grid does not jump where the ring closes
    for (let i = 0; i <= n; i++) {
      const [x, z] = b.pts[i];
      if (i > 0) walked += Math.hypot(x - b.pts[i - 1][0], z - b.pts[i - 1][1]);
      for (const y of heights) {
        pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
        uv[v * 2] = walked; uv[v * 2 + 1] = y - ground;
        seed[v * 2] = r; seed[v * 2 + 1] = b.h;
        center[v * 2] = cx; center[v * 2 + 1] = cz;
        v++;
      }
    }
    // Two triangles per wall quad (b = bottom vertex, t = top vertex of corners i and i + 1)
    for (let i = 0; i < n; i++) {
      const b0 = first + i * 2, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3;
      index[k++] = b0; index[k++] = b1; index[k++] = t1;
      index[k++] = b0; index[k++] = t1; index[k++] = t0;
    }
    // Roof: triangulate the footprint (earcut, through three) and reuse the top vertices
    ring.length = 0;
    for (let i = 0; i < n; i++) ring.push(new Vector2(b.pts[i][0], b.pts[i][1]));
    const tris = ShapeUtils.triangulateShape(ring, []);
    for (let t = 0; t < n - 2; t++) {
      const tri = tris[t];
      if (tri) for (const c of tri) index[k++] = first + c * 2 + 1;
      else { index[k++] = first + 1; index[k++] = first + 1; index[k++] = first + 1; } // degenerate filler
    }
  }
  scope.postMessage({ pos, uv, seed, center, index, count: list.length }, [pos.buffer, uv.buffer, seed.buffer, center.buffer, index.buffer]);
};
