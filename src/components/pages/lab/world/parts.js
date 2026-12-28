// Building blocks for the harbor world: sky, water, lighthouse, birds and the final film pass
// (grain, vignette, ripple, underwater wash and the homepage Effects buttons).
import * as THREE from "three";

const SKY_TOP = new THREE.Color("#a7845a");
const SKY_MID = new THREE.Color("#d9b998");
const HORIZON = new THREE.Color("#efe1dc");
const SUN = new THREE.Color("#ffd58a");
const WATER_DEEP = new THREE.Color("#2f5a55");
const WATER_SHALLOW = new THREE.Color("#7fa59a");

// ---------- Sky: vertical gradient, horizon glow, a soft sun (or moon) and stars at night ----------
export function buildSky(sunDir) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(1400, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { top: { value: SKY_TOP.clone() }, mid: { value: SKY_MID.clone() }, hor: { value: HORIZON.clone() }, sun: { value: SUN.clone() }, sunDir: { value: sunDir }, stars: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 top, mid, hor, sun, sunDir; uniform float stars; varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
        void main(){
          float h = vDir.y;
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, h));
          c = mix(c, top, smoothstep(0.18, 0.75, h));
          float d = max(dot(normalize(vDir), sunDir), 0.0);
          c += sun * (pow(d, 900.0) * 1.2 + pow(d, 60.0) * 0.35 + pow(d, 6.0) * 0.12);
          // Stars: a few random cells of the sky light up, fading out toward the horizon haze
          vec3 cell = floor(normalize(vDir) * 260.0);
          float star = step(0.9965, hash(cell)) * (0.5 + 0.5 * hash(cell + 7.0));
          c += vec3(0.9, 0.93, 1.0) * star * stars * smoothstep(0.04, 0.3, h);
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  );
}

// ---------- Water: GPU waves, sky reflection, sun glint and the lighthouse beam spot ----------
// The four waves (direction, length, height, speed) are written straight into the vertex shader.
export function buildWater(shared, sunDir) {
  const geo = new THREE.PlaneGeometry(1600, 1600, 360, 360);
  geo.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      deep: { value: WATER_DEEP }, shallow: { value: WATER_SHALLOW }, hor: { value: HORIZON }, mid: { value: SKY_MID },
      sun: { value: SUN }, sunDir: { value: sunDir },
      beamPoint: { value: new THREE.Vector3(0, 0, 9999) },
      // The harbor creature's glow under the surface: its body as a line from tail (A) to head (B)
      glowA: { value: new THREE.Vector3(0, 0, 9999) }, glowB: { value: new THREE.Vector3(0, 0, 9999) }, glowStrength: { value: 0 },
    }]),
    vertexShader: `uniform float uTime, uEnergy;
      varying vec3 vPos; varying vec3 vNorm;
      #include <fog_pars_vertex>
      vec3 wave(vec2 p, vec2 dir, float len, float amp, float speed, inout vec3 t, inout vec3 b){
        float k = 6.2831 / len; float f = k * (dot(dir, p) - speed * uTime); float a = amp * (1.0 + uEnergy * 0.6);
        t += vec3(-dir.x*dir.x*a*k*sin(f), dir.x*a*k*cos(f), -dir.x*dir.y*a*k*sin(f));
        b += vec3(-dir.x*dir.y*a*k*sin(f), dir.y*a*k*cos(f), -dir.y*dir.y*a*k*sin(f));
        return vec3(dir.x * a * cos(f) * 0.6, a * sin(f), dir.y * a * cos(f) * 0.6);
      }
      void main(){
        // Waves are computed in world space, so the water mesh can follow the camera across the harbor
        vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 p = w; vec3 t = vec3(1,0,0); vec3 b = vec3(0,0,1);
        p += wave(w.xz, normalize(vec2(1.0, 0.6)), 38.0, 0.55, 3.2, t, b);
        p += wave(w.xz, normalize(vec2(-0.7, 1.0)), 21.0, 0.32, 2.6, t, b);
        p += wave(w.xz, normalize(vec2(0.2, -1.0)), 11.0, 0.16, 2.0, t, b);
        p += wave(w.xz, normalize(vec2(1.0, -0.3)), 6.0, 0.07, 1.6, t, b);
        vNorm = normalize(cross(b, t)); vPos = p;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform vec3 deep, shallow, hor, mid, sun, sunDir, beamPoint, glowA, glowB; uniform float uTime, uEnergy, glowStrength;
      varying vec3 vPos; varying vec3 vNorm;
      #include <fog_pars_fragment>
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec3 n = normalize(vNorm);
        // Soften the regular sine waves, then add two layers of noise so the ripples never line up
        n = normalize(mix(vec3(0.0, 1.0, 0.0), n, 0.7));
        n.xz += (vec2(vnoise(vPos.xz*1.3 + uTime*0.6), vnoise(vPos.zx*1.3 - uTime*0.5 + 7.0)) - 0.5) * 0.12;
        n.xz += (vec2(vnoise(vPos.xz*0.31 + uTime*0.2 + 3.0), vnoise(vPos.zx*0.31 - uTime*0.17 + 11.0)) - 0.5) * 0.18;
        // Far away the small waves blur together into a calmer, glossier surface, which also hides
        // the repeating wave pattern; big slow patches of calmer and rougher water, like wind on the bay
        float dist = length(cameraPosition - vPos);
        float far = smoothstep(120.0, 1500.0, dist);
        float windPatch = vnoise(vPos.xz * 0.004 + uTime * 0.01);
        n.xz *= (1.0 - far * 0.75) * (0.55 + 0.9 * windPatch);
        n = normalize(n);
        vec3 v = normalize(cameraPosition - vPos);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 r = reflect(-v, n);
        vec3 skyc = mix(hor, mid, smoothstep(0.0, 0.25, r.y));
        vec3 c = mix(deep, shallow, 0.35 + 0.35 * n.y);
        c = mix(c, skyc, 0.1 + 0.55 * fres);
        // Sun glint
        c += sun * (pow(max(dot(r, sunDir), 0.0), 400.0) * 1.4 + pow(max(dot(r, sunDir), 0.0), 30.0) * 0.08);
        // The creature's glow coming up through the surface. The point is bent by the wave
        // normals (refraction), so the light wobbles and breaks up as the ripples pass over it.
        if (glowStrength > 0.001) {
          vec2 q = vPos.xz + n.xz * 9.0;
          vec2 ab = glowB.xz - glowA.xz;
          float k = clamp(dot(q - glowA.xz, ab) / max(dot(ab, ab), 1.0), 0.0, 1.0);
          float gd = length(q - (glowA.xz + ab * k));
          float caustic = 0.65 + 0.35 * sin(q.x * 0.35 + uTime * 1.7) * sin(q.y * 0.31 - uTime * 1.3);
          c += vec3(0.1, 0.85, 0.9) * (exp(-gd * gd / 90.0) * 0.9 + exp(-gd * gd / 900.0) * 0.25) * caustic * glowStrength;
        }
        // Lighthouse beam where it touches the water
        float bd = distance(vPos.xz, beamPoint.xz);
        c += vec3(1.0, 0.85, 0.55) * exp(-bd * bd / 60.0) * 0.65;
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
  });
  material.uniforms.uTime = shared.uTime;
  material.uniforms.uEnergy = shared.uEnergy;
  const mesh = new THREE.Mesh(geo, material);
  return { mesh };
}

// ---------- Lighthouse on a rock with a turning beam ----------
export function buildLighthouse() {
  const group = new THREE.Group();
  const stripe = (() => {
    const c = document.createElement("canvas"); c.width = 8; c.height = 64;
    const g = c.getContext("2d");
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#f1ebe2" : "#a6463a"; g.fillRect(0, i * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t;
  })();
  const pts = [];
  for (let i = 0; i <= 20; i++) { const y = i * 0.9; pts.push(new THREE.Vector2(2.2 - y * 0.055, y)); }
  group.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 48), new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6, emissive: "#3a2a20", emissiveMap: stripe, emissiveIntensity: 0.35 })));
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.25, 32), new THREE.MeshStandardMaterial({ color: "#2b2b2b" }));
  gallery.position.y = 18.1; group.add(gallery);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.6, 24), new THREE.MeshStandardMaterial({ color: "#fff1c7", emissive: "#ffc766", emissiveIntensity: 2.2 }));
  lamp.position.y = 18.9; group.add(lamp);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.8, 24), new THREE.MeshStandardMaterial({ color: "#2b2b2b", roughness: 0.5 }));
  cap.position.y = 20.6; group.add(cap);
  const rockGeo = new THREE.IcosahedronGeometry(6, 3);
  const rp = rockGeo.attributes.position;
  // Bump every vertex in or out with a few sine waves, then squash it flat: a lumpy rock
  const v = new THREE.Vector3();
  for (let i = 0; i < rp.count; i++) {
    v.fromBufferAttribute(rp, i);
    v.multiplyScalar(1 + (Math.sin(v.x * 1.7) * Math.cos(v.z * 1.3) + Math.sin(v.y * 2.1)) * 0.12);
    v.y *= 0.45; rp.setXYZ(i, v.x, v.y, v.z);
  }
  rockGeo.computeVertexNormals();
  const rock = new THREE.Mesh(rockGeo, new THREE.MeshStandardMaterial({ color: "#6d6656", roughness: 0.95, flatShading: true }));
  rock.position.y = -0.8; group.add(rock);
  const beamMesh = new THREE.Mesh(new THREE.ConeGeometry(4, 90, 32, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float along = smoothstep(-45.0, 40.0, vY) * smoothstep(45.0, 30.0, vY);
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        gl_FragColor = vec4(1.0, 0.88, 0.6, along * edge * 0.22); }`,
  }));
  beamMesh.geometry.translate(0, -45, 0);
  beamMesh.rotation.z = Math.PI / 2;
  // A holder for tilting the beam; it is level now (rotation 0). The bright spot on the water is
  // drawn by the water shader at beamPoint, which world.js moves around with the beam
  const tilt = new THREE.Group(); tilt.rotation.x = 0; tilt.add(beamMesh);
  const beam = new THREE.Group(); beam.position.y = 18.9; beam.add(tilt); group.add(beam);
  const lampLight = new THREE.PointLight("#ffcf7a", 60, 60, 1.6); lampLight.position.y = 19; group.add(lampLight);
  const fill = new THREE.PointLight("#ffe0bd", 220, 70, 1.4); fill.position.set(-14, 12, 22); group.add(fill);
  const update = (t) => { lamp.material.emissiveIntensity = 2 + Math.sin(t * 2.4) * 0.25; };
  return { group, beam, update };
}

// ---------- Birds: instanced, wings flap in the vertex shader, simple flocking on the CPU ----------
export function buildBirds(shared, N) {
  const geo = new THREE.BufferGeometry();
  const pos = [0, 0, -0.5, 0, 0.08, 0.6, 0, -0.06, 0.6,
    0, 0, -0.2, -1.1, 0, 0.1, 0, 0, 0.4, -1.1, 0, 0.1, -1.8, 0, 0.5, 0, 0, 0.4,
    0, 0, -0.2, 1.1, 0, 0.1, 0, 0, 0.4, 1.1, 0, 0.1, 1.8, 0, 0.5, 0, 0, 0.4];
  const wing = [0, 0, 0, 0, 0.6, 0, 0.6, 1, 0, 0, 0.6, 0, 0.6, 1, 0];
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("wing", new THREE.Float32BufferAttribute(wing, 1));
  geo.setAttribute("phase", new THREE.InstancedBufferAttribute(new Float32Array(N).map(() => Math.random() * 6.28), 1));
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: `attribute float wing; attribute float phase; uniform float uTime, uEnergy;
      #include <fog_pars_vertex>
      void main(){
        vec3 p = position;
        p.y += wing * sin(uTime * (9.0 + uEnergy * 4.0) + phase) * 0.7 * abs(p.x) * 0.8;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      void main(){ gl_FragColor = vec4(0.17, 0.14, 0.12, 1.0);
        #include <fog_fragment>
      }`,
  });
  material.uniforms.uTime = shared.uTime;
  material.uniforms.uEnergy = shared.uEnergy;
  const mesh = new THREE.InstancedMesh(geo, material, N);
  mesh.frustumCulled = false;
  const flock = Array.from({ length: N }, () => ({
    p: new THREE.Vector3((Math.random() - 0.5) * 90, 22 + Math.random() * 18, -90 + (Math.random() - 0.5) * 70),
    v: new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.2, Math.random() - 0.5).multiplyScalar(6),
  }));
  const home = new THREE.Vector3(0, 30, -95);
  const tmp = new THREE.Vector3(), sep = new THREE.Vector3(), ali = new THREE.Vector3(), coh = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), fwd = new THREE.Vector3(0, 0, 1), scl = new THREE.Vector3(0.55, 0.55, 0.55);
  const ray = new THREE.Ray();
  const avoid = (r) => ray.copy(r);
  // Move the flock's home (and every bird with it), so the birds travel along with the cruise
  const moveHome = (target) => {
    tmp.subVectors(target, home);
    if (tmp.lengthSq() < 1e-6) return;
    home.copy(target);
    flock.forEach((b) => b.p.add(tmp));
  };
  // Flocking: each bird steers away from close neighbours (separation), matches their heading
  // (alignment) and drifts toward their middle (cohesion). To keep it cheap each bird only looks
  // at every 4th bird (the ones whose index has the same remainder after dividing by 4), so the
  // cost is N * N / 4 per frame instead of N * N.
  const step = (dt, energy, calm) => {
    if (calm) dt = 0;
    const maxSpeed = 9 + energy * 5;
    for (let i = 0; i < mesh.count; i++) {
      const b = flock[i]; sep.set(0, 0, 0); ali.set(0, 0, 0); coh.set(0, 0, 0); let n = 0;
      for (let j = i % 4; j < N; j += 4) {
        if (j === i) continue; const o = flock[j]; const d = b.p.distanceToSquared(o.p);
        if (d < 100) { n++; ali.add(o.v); coh.add(o.p); if (d < 14) sep.add(tmp.subVectors(b.p, o.p).divideScalar(d + 0.01)); }
      }
      if (n) { ali.divideScalar(n).sub(b.v).multiplyScalar(0.05); coh.divideScalar(n).sub(b.p).multiplyScalar(0.004); }
      b.v.add(sep.multiplyScalar(1.6)).add(ali).add(coh);
      b.v.add(tmp.subVectors(home, b.p).multiplyScalar(0.0025));
      if (b.p.y < 12) b.v.y += 0.4;
      ray.closestPointToPoint(b.p, tmp);
      const dc = tmp.distanceTo(b.p);
      if (dc < 9) b.v.add(tmp.subVectors(b.p, tmp).normalize().multiplyScalar((9 - dc) * 0.9));
      const s = b.v.length(); if (s > maxSpeed) b.v.multiplyScalar(maxSpeed / s); if (s < 4) b.v.multiplyScalar(4 / s);
      b.p.addScaledVector(b.v, dt);
      q.setFromUnitVectors(fwd, tmp.copy(b.v).normalize());
      m4.compose(b.p, q, scl); mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, step, avoid, moveHome };
}

// ---------- Final pass: film grain, vignette, the click ripple, the underwater wash, and the
// homepage Effects buttons (Twixtor, RSMB, Element 3D, FilmConvert Nitrate, Glow, Shine, Transform,
// S_ClampChroma, Mocha AE, VR Digital Glitch). Each one is a 0..1 uniform, eased toward 0 or 1 in world.js
// (see the "scene:fx" listener and the fx block in the main loop). All off by default. ----------
export function buildPost(shared) {
  const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4 });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new THREE.ShaderMaterial({
    uniforms: { tex: { value: target.texture }, uTime: shared.uTime, under: { value: 0 }, aspect: { value: 1 },
      // Where the sun is on screen (0..1), for Shine's rays; world.js sets it every frame
      sunUv: { value: new THREE.Vector2(0.5, 0.8) },
      // Effects list uniforms, one per button, see the comment above
      fxGrain: { value: 0 }, fxGlow: { value: 0 }, fxShine: { value: 0 }, fxChroma: { value: 0 },
      fxGrade: { value: 0 }, fxRSMB: { value: 0 }, fxTransform: { value: 0 }, fxMocha: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `uniform sampler2D tex; uniform float uTime, under, aspect; uniform vec2 sunUv; varying vec2 vUv;
      uniform float fxGrain, fxGlow, fxShine, fxChroma, fxGrade, fxRSMB, fxTransform, fxMocha;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
      // Smooth random hills (value noise), and three layers of it stacked (fbm), for the glitch melt
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p){ return 0.5 * vnoise(p) + 0.25 * vnoise(p * 2.03) + 0.125 * vnoise(p * 4.01); }
      void main(){
        vec2 uv = vUv;
        // Transform (Effects button): the real Transform effect moves, scales and rotates a layer.
        // Here the frame pushes in 12% and tilts 3 degrees, easing in like a keyframe when the
        // button turns on.
        if (fxTransform > 0.001) {
          float ang = -0.05 * fxTransform;
          vec2 q = (uv - 0.5) * vec2(aspect, 1.0) / (1.0 + 0.12 * fxTransform);
          q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q;
          uv = q / vec2(aspect, 1.0) + 0.5;
        }
        // Underwater: wobble and a teal wash as the camera goes through the surface
        uv += vec2(sin(uv.y * 30.0 + uTime * 3.0), cos(uv.x * 26.0 + uTime * 2.6)) * 0.006 * under;
        // split holds the small RGB-channel offset the glitch block below adds
        vec2 split = vec2(0.0);
        // VR Digital Glitch (Effects button, uniform fxGrain): the picture melts like a corrupted
        // video (datamosh). It keeps its own colors; what changes is the texture:
        // 1. A melt: the picture is pushed along a slowly flowing, swirling field. The field is
        //    noise bent by noise bent by noise ("domain warping"), which makes the liquid swirls.
        // 2. Zebra ripples: many thin bands that follow the swirls, like stretched, smeared pixels.
        // 3. Checkerboard patches: where the field is highest, the picture breaks into a grid of
        //    big pixels with every other one shifted, like broken video blocks.
        // 4. Torn rows along the top and bottom edges.
        // glitchField is kept for the zebra shading further down.
        float glitchField = 0.0, glitchChecker = 0.0;
        if (fxGrain > 0.001) {
          vec2 q = uv * vec2(aspect, 1.0) * 2.5;
          float tg = uTime * 0.12;
          vec2 w1 = vec2(fbm(q + tg), fbm(q + vec2(5.2, 1.3) - tg));
          vec2 w2 = vec2(fbm(q + 4.0 * w1 + vec2(1.7, 9.2) + tg * 0.7), fbm(q + 4.0 * w1 + vec2(8.3, 2.8)));
          glitchField = fbm(q + 4.0 * w2);
          uv += (w2 - 0.5) * 0.12 * fxGrain;
          uv += vec2(sin(glitchField * 95.0), cos(glitchField * 75.0)) * 0.007 * fxGrain;
          float blocky = step(0.6, glitchField) * fxGrain;
          vec2 grid = vec2(70.0 * aspect, 70.0);
          vec2 cell = floor(uv * grid);
          float checker = mod(cell.x + cell.y, 2.0);
          vec2 blockUv = (cell + 0.5) / grid + vec2(checker * 0.015, 0.0);
          uv = mix(uv, blockUv, step(0.5, blocky));
          glitchChecker = checker * step(0.5, blocky);
          float row = floor(uv.y * 70.0);
          float edge = step(0.85, abs(uv.y - 0.5) * 2.0);
          float tear = step(0.5, hash(vec2(row, floor(uTime * 9.0)))) * edge;
          uv.x += (hash(vec2(row, floor(uTime * 15.0))) - 0.5) * 0.1 * tear * fxGrain;
          split += vec2(0.004, 0.0) * fxGrain;
        }
        vec3 c = vec3(texture2D(tex, uv + split).r, texture2D(tex, uv).g, texture2D(tex, uv - split).b);
        // RSMB (Effects button): real motion blur. The camera is always flying forward, so things
        // streak outward from the middle of the frame (a zoom blur): eight copies, each pulled a
        // little closer to the middle, averaged together.
        if (fxRSMB > 0.001) {
          vec3 blur = c;
          for (int i = 1; i < 8; i++) {
            blur += texture2D(tex, mix(uv, vec2(0.5), float(i) * 0.006 * fxRSMB)).rgb;
          }
          c = blur / 8.0;
        }
        // Glow (Effects button): a bloom. Only the bright parts of the picture (the sun, the sky
        // near it, lights) spill a soft halo of their own color onto what is around them.
        if (fxGlow > 0.001) {
          vec3 bloom = vec3(0.0);
          for (int i = 0; i < 12; i++) {
            float a = float(i) * 0.5236; // 12 directions around the circle
            float reach = mod(float(i), 2.0) < 1.0 ? 0.012 : 0.028; // a near ring and a far ring
            vec3 s = texture2D(tex, uv + vec2(cos(a) / aspect, sin(a)) * reach).rgb;
            bloom += s * smoothstep(0.42, 0.9, luma(s));
          }
          c += bloom / 12.0 * 1.3 * fxGlow;
        }
        // Shine (Effects button): Trapcode Shine draws light rays streaming out of a light
        // source. Here the rays come from the sun: each pixel looks back toward the sun in 16
        // steps and gathers the bright pixels it passes, so bright areas throw beams outward.
        if (fxShine > 0.001) {
          // (when the sun is off screen, the rays still come in from its side of the frame)
          vec2 toSun = clamp(sunUv, vec2(-0.3), vec2(1.3)) - vUv;
          vec3 rays = vec3(0.0);
          float fade = 1.0;
          for (int i = 0; i < 16; i++) {
            vec3 s = texture2D(tex, vUv + toSun * (float(i) / 16.0) * 0.45).rgb;
            rays += s * smoothstep(0.45, 0.9, luma(s)) * fade;
            fade *= 0.93;
          }
          c += rays / 16.0 * 1.1 * fxShine;
        }
        // FilmConvert Nitrate (Effects button): a film stock look. Colors a little less loud,
        // warm highlights and cool shadows, a soft S-curve, blacks lifted a touch and highlights
        // rolled off the way film does, and extra grain.
        if (fxGrade > 0.001) {
          float gl = luma(c);
          vec3 g = mix(c, vec3(gl), 0.15);
          g *= mix(vec3(0.94, 1.0, 1.06), vec3(1.06, 1.0, 0.9), smoothstep(0.2, 0.8, gl));
          g = smoothstep(vec3(-0.08), vec3(1.08), g);
          g = g * 0.93 + 0.035;
          g += (hash(vUv * 731.0 + fract(uTime * 5.0)) - 0.5) * 0.05;
          c = mix(c, g, fxGrade);
        }
        // S_ClampChroma (Effects button): the Sapphire plugin puts a ceiling on how colorful a
        // pixel can be. Each color is split into its brightness and its "colorfulness" (how far
        // it is from gray), and the colorfulness is capped, so loud colors calm down to muted
        // ones while gray and soft colors are left alone.
        if (fxChroma > 0.001) {
          float cl = luma(c);
          vec3 chroma = c - cl;
          float amount = length(chroma);
          vec3 clamped = cl + chroma * min(1.0, 0.12 / max(amount, 1e-4));
          c = mix(c, clamped, fxChroma);
        }
        // Mocha AE (Effects button): drawn in world.js as wireframes over every object (drawWireframes)
        // Element 3D (Effects button): not a post effect; it starts the kaiju attack (world.js, kaiju.js)
        // Twixtor (Effects button): not a post effect either; it slows the whole world down (world.js)
        // A light teal tint (the fog does most of the murk), so dark shapes still stand out
        c = mix(c, vec3(0.16, 0.36, 0.36) + c * 0.6, under * 0.35);
        // Film grain, always on
        c += (hash(vUv * 900.0 + fract(uTime * 7.0)) - 0.5) * 0.05;
        // VR Digital Glitch: dark and light zebra lines that follow the melt's swirls, so the
        // picture reads as streaked and smeared, not just bent
        c *= 1.0 - fxGrain * 0.45 * smoothstep(0.3, 0.9, 0.5 + 0.5 * sin(glitchField * 160.0));
        // and the broken-block patches show as a checkerboard (every other big pixel darker)
        c *= 1.0 - 0.45 * glitchChecker;
        c *= mix(1.0, 0.82, smoothstep(0.45, 0.95, length((vUv - 0.5) * vec2(1.1, 1.0))));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  return { target, scene, camera, material };
}
