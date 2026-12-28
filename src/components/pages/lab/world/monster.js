// The harbor monster: when the camera dives under the water, a huge eel-like creature shoots
// past close to the lens, dark against the murk with two glowing eyes, then it is gone. At night
// it glows like a deep-sea creature: a cold cyan rim and rows of glowing spots down its sides.
// After dark it often cruises just under the surface, so from above only its glow shows, bent
// and rippled by the waves. By day there is no glow, so it stays hidden in the deep.
// The body is one long spun shape (a lathe) whose vertices are bent side to side in the shader,
// so it swims with an S-shaped wave that runs from head to tail. Sizes are made up for effect.
import * as THREE from "three";

const LENGTH = 70; // meters, head to tail
const RADIUS = 4.2; // thickest part of the body
const SPEED = 55; // meters per second: it crosses the view in about a second and a half
const WAVE = { amp: 2.6, len: 26, speed: 9 }; // the side-to-side swimming wave

// Body thickness along its length, 0 = tail tip, 1 = snout
const PROFILE = [[0, 0], [0.05, 0.12], [0.3, 0.55], [0.6, 0.9], [0.8, 1], [0.92, 0.85], [0.98, 0.5], [1, 0]];

// The same swimming wave the shader uses, so the eyes can follow the head in JavaScript
function sway(z, t) {
  // stronger toward the tail (z = 0) than at the head (z = LENGTH)
  const strength = 1 - 0.75 * (z / LENGTH);
  return Math.sin((z / WAVE.len) * Math.PI * 2 - t * WAVE.speed) * WAVE.amp * strength;
}

export function buildMonster() {
  const group = new THREE.Group();
  group.name = "monster";
  group.visible = false;

  // Body: the profile spun around its long axis, laid along +Z with the snout at z = LENGTH
  const points = PROFILE.map(([f, r]) => new THREE.Vector2(r * RADIUS, f * LENGTH));
  const geo = new THREE.LatheGeometry(points, 18);
  geo.rotateX(Math.PI / 2);
  geo.scale(0.8, 1, 1); // a little flatter side to side
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 } }]);
  const bodyMat = new THREE.ShaderMaterial({
    fog: true,
    uniforms,
    vertexShader: `uniform float uTime; varying vec3 vN; varying vec3 vView; varying vec3 vBody;
      #include <fog_pars_vertex>
      void main(){
        vec3 p = position;
        vBody = position; // the body's own shape before the swim wave, for the glowing spots
        float strength = 1.0 - 0.75 * (p.z / ${LENGTH.toFixed(1)});
        p.x += sin(p.z / ${WAVE.len.toFixed(1)} * 6.2831 - uTime * ${WAVE.speed.toFixed(1)}) * ${WAVE.amp.toFixed(1)} * strength;
        vN = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        vView = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uNight, uTime; varying vec3 vN; varying vec3 vView; varying vec3 vBody;
      #include <fog_pars_fragment>
      void main(){
        // Nearly black skin with a faint cold rim where the body curves away from the camera
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 3.0);
        vec3 c = vec3(0.0, 0.006, 0.008) + vec3(0.05, 0.16, 0.18) * rim;
        // Night: bioluminescence. The rim glows cyan, and two rows of spots run down each side,
        // pulsing in a wave from head to tail
        float around = atan(vBody.y, vBody.x);
        float rows = smoothstep(0.22, 0.0, abs(abs(around) - 0.35)) + smoothstep(0.22, 0.0, abs(abs(around) - 2.7));
        float spot = smoothstep(0.32, 0.0, abs(fract(vBody.z / 3.2) - 0.5));
        float pulse = 0.6 + 0.4 * sin(vBody.z * 0.25 + uTime * 6.0);
        vec3 glow = vec3(0.1, 0.95, 0.9) * (rim * 1.6 + rows * spot * 2.4 * pulse);
        c += glow * uNight;
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
  });
  // The glow alone, for the night passes just under the surface seen from above: the dark body would
  // hide the water, so only the light is added on top (additive). It is drawn over the water
  // surface (no depth test) and fades into the dark with distance instead of into the fog color.
  const glowOnlyMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uNight: uniforms.uNight, uFade: { value: 0 }, uClock: { value: 0 } }]),
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    // The same swimming body, plus a slow wobble: seen through moving water, it bends and sways
    vertexShader: bodyMat.vertexShader
      .replace("varying vec3 vBody;", "varying vec3 vBody; varying vec3 vWorld;")
      .replace(
        "vN = normalize(normalMatrix * normal);",
        "p.x += sin(p.z * 0.35 + uTime * 2.1) * 1.3; p.y += sin(p.z * 0.27 - uTime * 1.6) * 0.6; vN = normalize(normalMatrix * normal); vWorld = (modelMatrix * vec4(p, 1.0)).xyz;"
      ),
    fragmentShader: `uniform float uNight, uTime, uFade, uClock; varying vec3 vN; varying vec3 vView; varying vec3 vBody; varying vec3 vWorld;
      #include <fog_pars_fragment>
      void main(){
        // Seen through a few meters of water: no hard outline. Brightest along the spine, fading to
        // nothing at the edges, with blurry spots and a ripple of light like moving water above it
        // Refraction: the waves above bend the light, so the pattern is pushed around by a moving
        // wave field laid on the water (world x and z), not on the body
        vec2 w = vWorld.xz;
        float tc = uClock;
        vec2 bend = vec2(sin(w.y * 0.21 + tc * 1.7) + sin(w.x * 0.13 - tc * 1.1),
                         cos(w.x * 0.19 + tc * 1.3) + sin(w.y * 0.11 + tc * 0.9));
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float soft = pow(facing, 2.2);
        float around = atan(vBody.y, vBody.x) + bend.y * 0.22;
        float rows = smoothstep(0.6, 0.0, abs(abs(around) - 0.35)) + smoothstep(0.6, 0.0, abs(abs(around) - 2.7));
        float spot = smoothstep(0.5, 0.0, abs(fract((vBody.z + bend.x * 1.3) / 3.2) - 0.5));
        float pulse = 0.6 + 0.4 * sin(vBody.z * 0.25 + uTime * 6.0);
        // Caustics: bright wobbling lines where the waves focus the light, as in a pool
        float cx = sin(w.x * 0.6 + sin(w.y * 0.5 + tc) * 2.0 + tc * 1.8);
        float cz = sin(w.y * 0.55 + sin(w.x * 0.45 - tc) * 2.0 - tc * 1.4);
        float caustic = pow(abs(cx * cz), 0.6);
        vec3 glow = vec3(0.06, 0.6, 0.75) * soft * (0.45 + caustic * 0.9) * (0.35 + rows * spot * 0.9 * pulse);
        // The glow belongs to the dark: it fades out as the sun comes up (uNight 1 at night, 0 by day)
        float far = smoothstep(fogNear, fogFar, vFogDepth);
        gl_FragColor = vec4(glow * uNight * uFade * (1.0 - far), 1.0);
      }`,
  });
  // Share the clock and the night level with the full body material
  glowOnlyMat.uniforms.uTime = uniforms.uTime;
  glowOnlyMat.uniforms.uNight = uniforms.uNight;
  const body = new THREE.Mesh(geo, bodyMat);
  body.frustumCulled = false;
  group.add(body);

  // Eyes: two glowing points near the snout that the murky fog does not dim
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffcc55").multiplyScalar(3), toneMapped: false, fog: false });
  // A soft glow around each eye, drawn as a camera-facing sprite
  const glowTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,210,110,1)"); grad.addColorStop(0.25, "rgba(255,170,60,0.55)"); grad.addColorStop(1, "rgba(255,140,40,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), eyeMat);
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(4.5);
    eye.add(glow);
    eye.userData.side = side;
    group.add(eye);
    return eye;
  });

  // ---- One pass: starts off to one side of the camera and swims across its view. The path is
  // kept relative to the camera, which keeps moving, so the monster always crosses right in front.
  const pass = { on: false, t: 0, ahead: new THREE.Vector3(), side: new THREE.Vector3(), dir: new THREE.Vector3(), shallow: false, from: new THREE.Vector3() };
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const start = (camera) => {
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    right.crossVectors(fwd, UP).normalize();
    const side = Math.random() < 0.5 ? -1 : 1;
    // 15 m ahead and 1 m below the lens, starting well off screen (85 m) to one side
    pass.ahead.copy(fwd).multiplyScalar(15).setY(-1);
    pass.side.copy(right).multiplyScalar(side * 85);
    pass.dir.copy(right).multiplyScalar(-side);
    pass.on = true;
    pass.t = 0;
    pass.shallow = false;
    body.material = bodyMat;
    eyes.forEach((eye) => { eye.visible = true; });
    group.visible = true;
  };

  // A shallow pass seen from above: it slides by just under the surface, starting at
  // "from" and swimming along "dir", slowly, as a glow only (no dark body, no eyes)
  const startShallow = (from, dir) => {
    pass.from.copy(from).setY(-4);
    pass.dir.copy(dir).setY(0).normalize();
    pass.on = true;
    pass.t = 0;
    pass.shallow = true;
    body.material = glowOnlyMat;
    eyes.forEach((eye) => { eye.visible = false; });
    group.visible = true;
  };

  // Scratch vectors for update: where the pass starts, and a point ahead for lookAt
  const start0 = new THREE.Vector3(), lookTarget = new THREE.Vector3();
  // Returns how close the monster's head is to the middle of its pass (0..1), for camera shake
  const update = (dt, camera) => {
    if (!pass.on) return 0;
    pass.t += dt;
    uniforms.uTime.value = pass.t;
    if (pass.shallow) {
      // About 18 seconds: fade in, cruise 270 m at 15 m/s, fade out
      const T = 18;
      glowOnlyMat.uniforms.uClock.value += dt;
      glowOnlyMat.uniforms.uFade.value = Math.min(1, pass.t / 2, (T - pass.t) / 2);
      group.position.copy(pass.from).addScaledVector(pass.dir, pass.t * 15 - LENGTH);
      group.lookAt(lookTarget.copy(group.position).add(pass.dir));
      if (pass.t > T) { pass.on = false; group.visible = false; }
      return 0;
    }
    const travelled = pass.t * SPEED;
    // Where the pass begins, measured from where the camera is now
    start0.copy(camera.position).add(pass.ahead).add(pass.side);
    // The group's origin is the tail tip; place it so the head leads along the swim direction
    group.position.copy(start0).addScaledVector(pass.dir, travelled - LENGTH);
    group.lookAt(lookTarget.copy(group.position).add(pass.dir));
    // Eyes ride on the head, following the same sideways wave as the body
    const hz = LENGTH * 0.9, hx = sway(hz, pass.t);
    eyes.forEach((eye) => eye.position.set(hx + eye.userData.side * RADIUS * 0.55, RADIUS * 0.35, hz));
    if (travelled > 170 + LENGTH) { pass.on = false; group.visible = false; return 0; }
    // Closest approach is when the head has crossed the 85 m to the middle of the view
    return Math.max(0, 1 - Math.abs(travelled - 85 - LENGTH * 0.5) / 60);
  };

  // 0 by day to 1 at night: how strongly the body glows, and how bright the eyes burn
  const setNight = (n) => {
    uniforms.uNight.value = n;
    eyeMat.color.set("#ffcc55").multiplyScalar(3 + 3 * n);
    glowMat.opacity = 0.7 + 0.3 * n;
  };

  // Where its body is right now (tail to head) and how bright its glow is through the surface,
  // for the water shader's light patch. Zero unless it is on a shallow pass.
  const glow = { a: new THREE.Vector3(), b: new THREE.Vector3(), strength: 0 };
  const readGlow = () => {
    if (!pass.on || !pass.shallow) { glow.strength = 0; return glow; }
    glow.a.copy(group.position);
    glow.b.copy(group.position).addScaledVector(pass.dir, LENGTH);
    glow.strength = uniforms.uNight.value * glowOnlyMat.uniforms.uFade.value;
    return glow;
  };

  return { group, start, startShallow, update, setNight, readGlow, get active() { return pass.on; } };
}
