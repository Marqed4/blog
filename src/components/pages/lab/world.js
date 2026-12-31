// The site's background: the NYC harbor at sunset in WebGL, behind every page.
// It is scenery only (no links or labels). The camera never stops: it travels a loop around the
// city on every page, from the Statue of Liberty up the Hudson, over Midtown and Central Park, down
// the East River, under the Brooklyn Bridge, up high over Brooklyn and back. Once a loop it dives
// under the harbor, where something big swims past.
// The light follows the visitor's own clock (sunrise, day, sunset, dusk, night), unless they pick
// day or night with the navbar button. The birds scatter from the mouse, and the tape's music makes
// the water and birds livelier. Clicking open water makes a big fish leap out and dive back in.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import { buildSky, buildWater, buildLighthouse, buildBirds, buildPost } from "./world/parts.js";
import { buildCity } from "./world/city.js";
import { buildLife } from "./world/life.js";
import { loadLiberty } from "./world/liberty.js";
import { buildBrooklynBridge } from "./world/bridge.js";
import { buildBoats } from "./world/boats.js";
import { buildTraffic } from "./world/traffic.js";
import { buildPeople } from "./world/people.js";
import { buildMonster } from "./world/monster.js";
import { buildKaiju } from "./world/kaiju.js";
import { buildTrees } from "./world/trees.js";
import { buildGreenery } from "./world/greenery.js";
import { buildDistrict } from "./world/district/index.js";
import { lazyLayer } from "./world/layer.js";
import { lightAt, makeLight, hourNow, DAY_HOUR, NIGHT_HOUR } from "./world/daylight.js";
import { subscribeNow } from "../../layout/nowplaying.js";
// The visitor's choices from the settings cog (one shared reader, so the defaults live in one place)
import { readSettings, isSmallScreen } from "../../layout/settings.js";
import { setWorldCanvas, worldFrameDrawn } from "../../layout/world-canvas.js";
// The Effects button names, from the one shared list the homepage buttons use
import { TWIXTOR, RSMB, FILM_GRADE, GLOW, SHINE, TRANSFORM, S_CLAMP_CHROMA, MOCHA_AE, VR_GLITCH } from "../home/effects.js";
import "./world/world.css";

// The flight path, in meters around the Statue of Liberty (+X east, +Z south, +Y up, water at 0).
// Each point is where the camera is and what it looks at. The loop spends the same time between
// any two points, so it drifts slowly near the statue and moves faster on the long high legs.
const TOUR = [
  { name: "Statue of Liberty", pos: [150, 48, 120], look: [0, 58, 0] }, // the statue's face (it looks southeast)
  { name: "Statue of Liberty", pos: [-120, 80, 170], look: [0, 55, 0] }, // around her torch side
  { name: "Under the harbor", pos: [520, -6, 420], look: [900, -8, 120] }, // the dive: a few seconds under the harbor
  { name: "The Battery", pos: [1300, 120, -300], look: [2600, 200, -2600] }, // across the harbor toward the Battery
  { name: "Hudson River", pos: [1700, 180, -2600], look: [2700, 250, -3200] }, // up the Hudson past One World Trade
  { name: "Chelsea", pos: [2300, 260, -5200], look: [4960, 250, -6550] }, // the Hudson at Chelsea, the Empire State ahead
  { name: "Midtown", pos: [4500, 520, -5900], look: [5600, 200, -8500] }, // over Midtown, past the Empire State
  { name: "Central Park", pos: [6400, 700, -10500], look: [4800, 150, -5000] }, // over Central Park, looking back at Midtown
  { name: "East River", pos: [6500, 300, -6000], look: [4200, 150, -3000] }, // down the East River
  { name: "Two Bridges", pos: [5300, 120, -2300], look: [4060, 40, -1820] }, // the Two Bridges stretch of the East River (the Manhattan Bridge itself is not modeled yet)
  { name: "Brooklyn Bridge", pos: [4240, 25, -1990], look: [3880, 30, -1645] }, // under the Brooklyn Bridge
  { name: "The harbor", pos: [3500, 110, -1250], look: [0, 60, 0] }, // out into the harbor (raised so boats read as boats)
  { name: "Above Brooklyn", pos: [6500, 1400, 1500], look: [3500, 0, -4500] }, // high over Brooklyn: the whole city
  { name: "Back to Liberty", pos: [2500, 600, 3200], look: [0, 40, 0] }, // back down over the harbor to the statue
];
// Flying speed in meters per second grows with height: slow and close by the statue and under
// the bridge, fast on the high legs where the city is far below. Blended into the underwater
// speed over a 4 m band each side of the waterline (alt 0), instead of jumping straight from
// about 12 to 30 right at the surface.
const speedAt = (alt) => {
  const underwater = THREE.MathUtils.smoothstep(-alt, -4, 4);
  return THREE.MathUtils.lerp(12 + Math.max(0, alt) * 0.4, 30, underwater);
};
// A little extra life on top of the path: a gentle sway, and a bank into the turns
const SWAY = 5;
const MAX_BANK = 0.1;
// Seconds the camera takes to move from the tour to the kaiju follow shot, and back
const KAIJU_BLEND_S = 5;
// The lighthouse, on a rock in the Upper Bay
const LIGHTHOUSE_AT = [1750, 0, 751];
// The still intro gives way to the live world on the first scroll, or after this long
const REVEAL_MS = 5000; // the ASCII intro (site-ascii.js) also leaves after 5 s


const World = () => {
  const host = useRef(null);

  useEffect(() => {
    const el = host.current;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let settings = readSettings();
    let calm = reducedMotion || settings.motion === "still";
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);
    // Let the ASCII intro find this canvas (layout/world-canvas.js)
    setWorldCanvas(renderer.domElement);

    // Quality step: 0 full, 1 lighter, 2 lightest. Phones start one step down.
    const START_QUALITY = isSmallScreen() ? 1 : 0;
    let quality = START_QUALITY;
    const shared = { uTime: { value: 0 }, uEnergy: { value: 0 } };
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 90000);
    // The sun's direction; the time of day moves it every frame (see applyLight below)
    const sunDir = new THREE.Vector3(-0.85, 0.07, 0.53).normalize();
    scene.fog = new THREE.Fog("#efe1dc", 450, 9500);

    // ---- The world
    const sky = buildSky(sunDir);
    sky.renderOrder = -1;
    scene.add(sky);
    const water = buildWater(shared, sunDir);
    // Seen from both sides, so the surface shows overhead when the camera dives
    water.mesh.material.side = THREE.DoubleSide;
    scene.add(water.mesh);
    // A huge flat sheet of the same water under the detailed patch, out to the horizon
    const farWater = new THREE.Mesh(new THREE.PlaneGeometry(240000, 240000, 1, 1).rotateX(-Math.PI / 2), water.mesh.material);
    farWater.position.y = -0.9;
    scene.add(farWater);
    // The real NYC skyline (NYC Open Data)
    const city = buildCity({ sunDir, sunCol: new THREE.Color("#ffc58a"), skyTop: new THREE.Color("#a7845a"), skyHor: new THREE.Color("#efe1dc"), shared });
    scene.add(city.group);
    let cityLoaded = false;
    // Whether the music tape is playing, from the shared now-playing store (no page search every frame)
    let tapePlaying = false;
    const unsubNow = subscribeNow((info) => { tapePlaying = info.playing; });
    city.ready.then(() => { cityLoaded = true; }).catch(() => { cityLoaded = true; });
    // The landmarks the data does not have: the statue (a Blender model) and the bridge (built in code)
    let disposed = false;
    loadLiberty().then((statue) => { if (!disposed) scene.add(statue); }).catch(() => {});
    scene.add(buildBrooklynBridge().group);
    const lh = buildLighthouse();
    lh.group.position.fromArray(LIGHTHOUSE_AT);
    lh.group.scale.setScalar(2);
    scene.add(lh.group);
    // Harbor traffic: the Staten Island Ferries, sailboats, a tug and barge, a container ship, water taxis
    const boats = buildBoats(shared);
    scene.add(boats.group);
    // ---- The parts the visitor imports from the File menu on the home page (settings.layers).
    // Each one is only built the first time it is turned on (see world/layer.js), so a phone
    // starts light and only pays for what it asks for.
    // Car traffic on the bridges, highways and Midtown streets (headlights and taillights)
    const traffic = lazyLayer(scene, () => buildTraffic());
    // People on Liberty Island, the Battery, both bridge walkways and the Central Park paths
    const people = lazyLayer(scene, () => buildPeople(shared));
    // The Sea Creature under the harbor (see monster.js). Turned on and off in the tick loop: it
    // follows its import, and hides while the kaiju is out
    const monster = lazyLayer(scene, () => buildMonster());
    // Central Park's trees (OpenStreetMap outline, see trees.js) and the smaller parks (greenery.js)
    const trees = lazyLayer(scene, () => buildTrees());
    const greenery = lazyLayer(scene, () => buildGreenery());
    // The street-level district in Chelsea: signals, crosswalks, ramps, people and rooftops (see world/district)
    const district = lazyLayer(scene, () => buildDistrict(shared));
    // The giant one (the Kaiju Solid layer, see kaiju.js): built the first time it is imported
    const kaiju = lazyLayer(scene, () => buildKaiju());
    const applyLayers = () => {
      const L = settings.layers;
      traffic.setOn(L.cars);
      people.setOn(L.people);
      trees.setOn(L.trees);
      greenery.setOn(L.trees);
      district.setOn(L.chelsea);
    };
    applyLayers();
    // Underwater: murky teal that closes in fast, darker at night
    const MURK = new THREE.Color("#0d2b30");
    const NO_GLOW = { strength: 0 }; // the monster's glow while it is not imported
    const murk = new THREE.Color();
    let dived = false, monsterIn = -1, shake = 0;
    // The kaiju: its last state, how far the camera has moved to the follow shot, how wrecked the city is
    let kj = null, kaijuView = 0, wreck = 0, beamView = 0;
    // kaijuGo goes 0 to 1 at a steady rate; kaijuView is its smoothstep, so the camera starts and
    // stops moving gently instead of jumping off at full speed (an exponential ease starts fastest)
    let kaijuGo = 0;
    // beamSide: which side of the beam the camera swings to, picked once per breath so it never flips
    let beamSide = 0, beamAngle = 0;
    const followPos = new THREE.Vector3(), followLook = new THREE.Vector3();
    // The follow shot's own smoothed position and target: they chase followPos and followLook, so a
    // sudden turn or lurch of the kaiju is soaked up instead of jerking the view
    const followPosS = new THREE.Vector3(), followLookS = new THREE.Vector3();
    // Low over the harbor after dark, the creature often glides by just under the surface
    let shallowIn = 4 + Math.random() * 4;
    const spot = new THREE.Vector3(), swimDir = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    const trySurfacePass = () => {
      camera.getWorldDirection(swimDir); swimDir.y = 0; swimDir.normalize();
      const side = Math.random() < 0.5 ? -1 : 1;
      const right = new THREE.Vector3(-swimDir.z, 0, swimDir.x);
      // Ahead and off to one side (farther when the camera is higher), then it swims across the view
      const reach = 120 + camera.position.y * 1.7;
      spot.copy(camera.position).addScaledVector(swimDir, reach + Math.random() * 140).addScaledVector(right, side * (90 + camera.position.y * 0.1));
      spot.y = 0;
      if (spot.length() < 250) return false; // keep clear of Liberty Island
      // Open water only: no land under the spot or 80 m along its path
      for (const step of [0, 80, 160]) {
        raycaster.set(tmp.copy(spot).addScaledVector(right, -side * step).setY(400), down);
        if (city.land && raycaster.intersectObject(city.land, false).length) return false;
      }
      monster.real.startShallow(spot, right.multiplyScalar(-side));
      return true;
    };
    const birds = buildBirds(shared, 240);
    scene.add(birds.mesh);
    // More life: gull groups, a starling murmuration, a geese V, sunset clouds, dolphins, a whale, fish
    const life = buildLife(shared);
    scene.add(life.group);
    const hemi = new THREE.HemisphereLight("#ffe9d0", "#2c4a45", 0.9);
    scene.add(hemi);
    const sunLight = new THREE.DirectionalLight("#ffd9a6", 1.4);
    sunLight.position.copy(sunDir).multiplyScalar(100);
    scene.add(sunLight);
    const post = buildPost(shared);

    // ---- Time of day: copy one blended light setting (from daylight.js) into every material
    const light = makeLight();
    // Cloud materials have their own copies of the sky colors; find them once
    const clouds = [];
    life.group.traverse((o) => { if (o.material && o.material.uniforms && o.material.uniforms.uSunCol) clouds.push(o.material.uniforms); });
    const root = document.documentElement;
    let cssTimer = 0;
    const applyLight = (hour, dt) => {
      lightAt(hour, new Date(), light);
      sunDir.copy(light.sunDir);
      const sk = sky.material.uniforms;
      sk.top.value.copy(light.top); sk.mid.value.copy(light.mid); sk.hor.value.copy(light.hor); sk.sun.value.copy(light.sun);
      sk.stars.value = light.stars;
      const wu = water.mesh.material.uniforms;
      wu.deep.value.copy(light.deep); wu.shallow.value.copy(light.shallow); wu.hor.value.copy(light.hor);
      wu.mid.value.copy(light.mid); wu.sun.value.copy(light.sun); wu.sunDir.value.copy(sunDir);
      const cu = city.material.uniforms;
      // The buildings' sunlight uses the light's strength too (1 at sunset, about a quarter for the moon)
      cu.sunCol.value.copy(light.light).multiplyScalar(Math.min(1.2, light.lightPower / 1.4));
      cu.skyTop.value.copy(light.top); cu.skyHor.value.copy(light.hor);
      cu.litBoost.value = light.windows;
      cu.ambSky.value.copy(light.hemiSky).multiplyScalar(light.hemi);
      // The ground's soft glow follows the sky too (warm at sunset, dark blue at night)
      if (city.land) city.land.material.emissive.copy(light.hor).multiplyScalar(0.9);
      clouds.forEach((u) => {
        u.uSunCol.value.copy(light.sun); u.uSky.value.copy(light.mid);
        u.uLit.value.copy(light.hor).lerp(light.sun, 0.3); u.uShade.value.copy(light.top).lerp(light.mid, 0.5);
        if (u.uSun && u.uSun.value.isVector3) u.uSun.value.copy(sunDir);
      });
      scene.fog.color.copy(light.fog);
      hemi.color.copy(light.hemiSky); hemi.groundColor.copy(light.hemiGround); hemi.intensity = light.hemi;
      sunLight.color.copy(light.light); sunLight.intensity = light.lightPower;
      sunLight.position.copy(sunDir).multiplyScalar(100);
      renderer.toneMappingExposure = light.exposure;
      // Headlights: faint by day, bright rivers of light at dusk and night
      traffic.setNight(Math.max(light.moon, 1 - light.lightPower / 1.8));
      people.setNight(Math.max(light.moon, 1 - light.lightPower / 1.8));
      // The monster glows at dusk and night
      monster.setNight(light.moon);
      district.setNight(light.moon);
      kaiju.setNight(light.moon);
      // The page's glass panels and buttons pick up the scene's colors (a few times a second is plenty)
      cssTimer -= dt;
      if (cssTimer <= 0) {
        cssTimer = 0.25;
        root.style.setProperty("--scene-sun", "#" + light.sun.getHexString());
        root.style.setProperty("--scene-sky", "#" + light.top.getHexString());
        root.style.setProperty("--scene-water", "#" + light.deep.getHexString());
        root.style.setProperty("--scene-night", light.moon.toFixed(2));
      }
    };
    // The hour being shown. It glides toward the target, so pressing day or night (or the clock
    // passing sunset) fades the sky over a few seconds instead of snapping.
    const targetHour = () => (settings.timeOfDay === "day" ? DAY_HOUR : settings.timeOfDay === "night" ? NIGHT_HOUR : hourNow());
    let shownHour = targetHour();

    // The flight path as two smooth closed curves: one for the camera, one for where it looks
    const posPath = new THREE.CatmullRomCurve3(TOUR.map((s) => new THREE.Vector3(...s.pos)), true, "centripetal");
    const lookPath = new THREE.CatmullRomCurve3(TOUR.map((s) => new THREE.Vector3(...s.look)), true, "centripetal");
    const pathLength = posPath.getLength();
    // ---- The flight as a timeline (the homepage's Timeline panel shows it and can seek it)
    // A table of [distance along the path, seconds to get there] at 1000 steps, from the speed rule,
    // plus where each named stop sits along the loop (0 to 1)
    const STEPS = 1000;
    const arc = posPath.getLengths(STEPS);
    const secondsAt = new Float32Array(STEPS + 1);
    for (let i = 1; i <= STEPS; i++) {
      const y = posPath.getPoint((i - 0.5) / STEPS).y;
      secondsAt[i] = secondsAt[i - 1] + (arc[i] - arc[i - 1]) / speedAt(y);
    }
    const loopSeconds = secondsAt[STEPS];
    const uToSeconds = (u) => {
      const d = u * pathLength;
      let i = 1;
      while (i < STEPS && arc[i] < d) i++;
      const f = (d - arc[i - 1]) / Math.max(1e-6, arc[i] - arc[i - 1]);
      return secondsAt[i - 1] + (secondsAt[i] - secondsAt[i - 1]) * f;
    };
    const chapters = [];
    TOUR.forEach((stop, i) => {
      const u = arc[Math.round((i / TOUR.length) * STEPS)] / pathLength;
      if (!chapters.length || chapters[chapters.length - 1].name !== stop.name) chapters.push({ name: stop.name, u, seconds: uToSeconds(u) });
    });
    const sendTourInfo = () => window.dispatchEvent(new CustomEvent("world:tour-info", { detail: { chapters, loopSeconds } }));
    sendTourInfo();
    // A page that mounts later (the homepage) asks for the info again
    window.addEventListener("world:tour-request", sendTourInfo);
    // Seeking: the Timeline asks for a spot (0 to 1); the camera glides there over about a second
    let seekTo = null, heldU = 0.2;
    const onSeek = (e) => {
      const u = THREE.MathUtils.clamp(Number(e.detail && e.detail.u) || 0, 0, 0.9999);
      if (calm) { heldU = u; return; }
      // Go the short way around the loop
      const now = travelled % pathLength;
      let gap = u * pathLength - now;
      if (gap > pathLength / 2) gap -= pathLength;
      if (gap < -pathLength / 2) gap += pathLength;
      seekTo = travelled + gap;
    };
    window.addEventListener("world:seek", onSeek);
    let tourTimer = 0;

    // ---- Sizing
    const size = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      const pr = renderer.getPixelRatio();
      post.target.setSize(w * pr, h * pr);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      post.material.uniforms.aspect.value = w / h;
    };
    // Resize on the next frame, not inside the observer's callback (that would report a
    // "ResizeObserver loop" error)
    let sizeFrame = 0;
    const watch = new ResizeObserver(() => { cancelAnimationFrame(sizeFrame); sizeFrame = requestAnimationFrame(size); });
    watch.observe(el);
    size();

    // ---- Input: the birds dodge the mouse
    const mouse = new THREE.Vector2(-9, -9);
    const raycaster = new THREE.Raycaster();
    const onMove = (e) => mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    window.addEventListener("pointermove", onMove);
    // Click open water: a big fish leaps there. Clicks on the page's own buttons, links, text and
    // panels belong to them, so only clicks that land on bare background count.
    const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const onClick = (e) => {
      if (calm || e.target.closest("a, button, input, textarea, select, label, nav, footer, p, h1, h2, h3, h4, h5, h6, li, img, video, iframe, canvas, pre, code, [role='button'], .ae-tape")) return;
      // Ignore clicks on text the visitor might be selecting
      if (window.getSelection && String(window.getSelection()).length) return;
      raycaster.setFromCamera(new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1), camera);
      if (!raycaster.ray.intersectPlane(waterPlane, hit) || hit.distanceTo(camera.position) > 3500) return;
      // No fish on land: skip clicks that land on the ground of the boroughs or the islands
      if (city.land && raycaster.intersectObject(city.land, false).length) return;
      life.fishJump(hit.x, hit.z);
    };
    window.addEventListener("click", onClick);

    // Settings panel changes apply right away
    const onSettings = (e) => {
      settings = e.detail || readSettings();
      fpsCap = Number(settings.fps) === 30 ? 30 : 60;
      calm = reducedMotion || settings.motion === "still";
      setGraphics();
      applyLayers();
    };
    window.addEventListener("settings:change", onSettings);

    // Homepage Effects buttons (Twixtor, RSMB, FilmConvert Nitrate, Glow, Shine,
    // Transform, S_ClampChroma, Mocha AE, VR Digital Glitch): each click fires "scene:fx" with the exact
    // button label (see home.js toggleEffect). fxTargets holds where each post-shader uniform is
    // headed; the tick loop eases fxCurrent toward it every frame. Effects that keep moving (the VR
    // glitch's flowing melt) are forced off under reduced motion or the settings panel's "still"
    // option; Twixtor's slow motion and the kaiju are skipped then too (see the tick loop).
    const onNamesLit = new Set();
    const fxTargets = { grain: 0, glow: 0, shine: 0, chroma: 0, grade: 0, rsmb: 0, transform: 0, mocha: 0 };
    const fxCurrent = { ...fxTargets };
    // Which post-shader uniform (parts.js buildPost) each effect drives
    const FX_UNIFORM = { grain: "fxGrain", glow: "fxGlow", shine: "fxShine", chroma: "fxChroma", grade: "fxGrade",
      rsmb: "fxRSMB", transform: "fxTransform", mocha: "fxMocha" };
    const MOVING_FX = new Set(["grain"]); // VR Digital Glitch: its melt keeps flowing
    const computeFxTargets = () => {
      const has = (n) => onNamesLit.has(n);
      fxTargets.grain = has(VR_GLITCH) ? 1 : 0;
      fxTargets.glow = has(GLOW) ? 1 : 0;
      fxTargets.shine = has(SHINE) ? 1 : 0;
      fxTargets.chroma = has(S_CLAMP_CHROMA) ? 1 : 0;
      fxTargets.grade = has(FILM_GRADE) ? 1 : 0;
      fxTargets.transform = has(TRANSFORM) ? 1 : 0;
      fxTargets.mocha = has(MOCHA_AE) ? 1 : 0;
      fxTargets.rsmb = has(RSMB) ? 1 : 0;
    };
    const onFx = (e) => {
      const { name, on } = e.detail || {};
      if (!name) return;
      if (on) onNamesLit.add(name); else onNamesLit.delete(name);
      computeFxTargets();
    };
    window.addEventListener("scene:fx", onFx);

    // The still intro (the ASCII ocean) gives way to the live world
    let revealed = false;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      window.dispatchEvent(new CustomEvent("world:reveal"));
    };
    const onFirstScroll = () => { if (window.scrollY > 4) reveal(); };
    window.addEventListener("scroll", onFirstScroll, { passive: true });
    const revealTimer = setTimeout(reveal, REVEAL_MS);

    // Quality steps for slow machines: every 2 seconds, if the average frame rate was under
    // 40 fps, draw fewer pixels (100%, then 75%, then 50% of the screen's resolution) and lighten the
    // water and the flock. If even the lowest step runs under 12 fps, the world stops on its last
    // frame (a still picture) instead of playing like a slideshow.
    const SCALES = [1, 0.75, 0.5];
    const baseRatio = Math.min(window.devicePixelRatio, 1.75);
    let windowStart = 0, windowFrames = 0, still = false;
    let fastWindows = 0, steppedDown = false; // for scaling quality back up (checkSpeed)
    const applyQuality = () => {
      renderer.setPixelRatio(baseRatio * SCALES[quality]);
      // Lighter water mesh and a smaller flock (the full water mesh is about 130,000 vertices)
      const seg = [360, 200, 110][quality];
      const g = new THREE.PlaneGeometry(1600, 1600, seg, seg);
      g.rotateX(-Math.PI / 2);
      water.mesh.geometry.dispose();
      water.mesh.geometry = g;
      birds.mesh.count = [240, 160, 100][quality];
      trees.setQuality(quality);
      greenery.setQuality(quality);
      people.setQuality(quality);
      life.setQuality(quality);
      size();
    };
    const checkSpeed = (now) => {
      // The first seconds are always slow (shaders compiling, the city loading in the background),
      // so the check waits until the city is in and a few more seconds have passed
      if (!cityLoaded || now - readyAt < 3000) return;
      windowFrames++;
      if (!windowStart) windowStart = now;
      if (now - windowStart < 2000) return;
      const fps = (windowFrames * 1000) / (now - windowStart);
      windowStart = now; windowFrames = 0;
      if (fps < 40 && quality < 2) { quality++; fastWindows = 0; steppedDown = true; applyQuality(); }
      else if (fps < 12 && quality === 2) still = true;
      // Scale back up when there is room to spare: three windows in a row near the cap (about
      // 6 s). Only until it has had to step down once, so it never bounces up and down.
      else if (autoQuality && !steppedDown && quality > 0 && fps > fpsCap * 0.95) {
        fastWindows++;
        if (fastWindows >= 3) { quality--; fastWindows = 0; applyQuality(); }
      } else fastWindows = 0;
    };
    // Graphics setting: auto steps down by itself; high and low are fixed; off draws one still picture
    let autoQuality = true;
    const setGraphics = () => {
      const g = settings.graphics;
      autoQuality = g === "auto";
      const want = g === "low" ? 2 : 0;
      if (g !== "auto" && quality !== want) { quality = want; applyQuality(); }
      if (g === "auto" && quality !== START_QUALITY) { quality = START_QUALITY; applyQuality(); }
      still = false;
      stillAfterFrame = g === "off";
      windowStart = 0; windowFrames = 0;
    };
    let stillAfterFrame = false;
    setGraphics();
    if (autoQuality && quality !== 0) applyQuality(); // a phone starts one step down

    // ---- Main loop
    const clock = new THREE.Clock();
    const camLook = new THREE.Vector3(), rawLook = new THREE.Vector3(), aimAt = new THREE.Vector3(), tmp = new THREE.Vector3();
    const dirNow = new THREE.Vector3(), dirNext = new THREE.Vector3(), sunScreen = new THREE.Vector3();
    // Frame cap: 60 fps by default, or 30 if the visitor picks it in the settings panel. The camera
    // moves slowly, so more frames than that would only cost battery and heat. A 2 ms allowance
    // keeps a 60 Hz screen from skipping frames when the timing jitters a little.
    let fpsCap = Number(settings.fps) === 30 ? 30 : 60;
    let lastDraw = 0;
    // pathY is the clean path altitude (no sway or monster shake mixed in), fed to speedAt so the
    // speed never jitters with those; lookInit lets the look target snap once on the first frame
    // instead of easing in from the origin
    let timeScale = 1; // Twixtor's slow motion: 1 is normal speed
    let frame = 0, ready = false, readyAt = 0, travelled = 0, bank = 0, pathY = TOUR[0].pos[1], lookInit = false;
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      if (document.hidden || still) return;
      if (now - lastDraw < 1000 / fpsCap - 2) return;
      lastDraw = now;
      const raw = clock.getDelta();
      if (ready && autoQuality) checkSpeed(now);
      // Twixtor (Effects button): the real plugin is for slow motion, so the whole world (camera,
      // boats, people, water, birds) runs at a quarter speed, easing in and out over about a second
      timeScale += ((onNamesLit.has(TWIXTOR) && !calm ? 0.25 : 1) - timeScale) * (1 - Math.exp(-3 * Math.min(raw, 0.05)));
      const dt = Math.min(raw, 0.05) * timeScale;
      if (!calm) shared.uTime.value += dt;
      const t = shared.uTime.value;
      // Time of day: glide the shown hour toward the target along the shorter way around the clock
      let gap = targetHour() - shownHour;
      if (gap > 12) gap -= 24;
      if (gap < -12) gap += 24;
      shownHour = (shownHour + gap * (calm || stillAfterFrame ? 1 : Math.min(1, dt * 0.8)) + 24) % 24;
      applyLight(shownHour, dt);
      // Easing that feels the same at 30 and 60 fps: move a share of the gap that depends on
      // the frame time (at 60 fps these match the old fixed shares, 0.02 and 0.08 per frame)
      const ease = (rate) => 1 - Math.exp(-rate * dt);
      shared.uEnergy.value += ((tapePlaying ? 1 : 0) - shared.uEnergy.value) * ease(1.2);
      const energy = shared.uEnergy.value;

      // Homepage Effects buttons: ease each uniform toward its target. The "moving" ones
      // (see MOVING_FX above) are pinned to 0 while calm, without changing the button's own state.
      const fxEase = ease(5);
      for (const k in fxTargets) {
        const goal = calm && MOVING_FX.has(k) ? 0 : fxTargets[k];
        fxCurrent[k] += (goal - fxCurrent[k]) * fxEase;
        post.material.uniforms[FX_UNIFORM[k]].value = fxCurrent[k];
      }

      // Travel the loop at a steady speed (by distance, not by leg), then find the matching spot on
      // the look path. With reduced motion the camera holds still on the skyline view.
      if (seekTo !== null) {
        travelled += (seekTo - travelled) * Math.min(1, dt * 3.5);
        if (Math.abs(seekTo - travelled) < 1) seekTo = null;
      } else if (!calm) travelled += dt * speedAt(pathY);
      const u = calm ? heldU : (((travelled / pathLength) % 1) + 1) % 1;
      // Tell the Timeline where the camera is, ten times a second
      tourTimer -= dt;
      if (tourTimer <= 0) {
        tourTimer = 0.1;
        window.dispatchEvent(new CustomEvent("world:tour", { detail: { u, seconds: uToSeconds(u), loopSeconds } }));
      }
      const k = posPath.getUtoTmapping(u);
      posPath.getPoint(k, camera.position);
      pathY = camera.position.y; // clean altitude, before sway and shake, for next frame's speed
      // The look target eases toward the path's own point instead of snapping to it, so a leg
      // where the target swings direction fast (Central Park looking back, say) reads as the
      // camera catching up rather than the view whipping around
      lookPath.getPoint(k, rawLook);
      if (!lookInit) { camLook.copy(rawLook); lookInit = true; }
      // During a seek the position itself is already gliding fast to a new spot; damping the
      // look on top of that would stack two lags and visibly trail behind. Only damp it during
      // normal travel, where the swing is gradual and the lag reads as "catching up".
      else camLook.lerp(rawLook, calm || seekTo !== null ? 1 : Math.min(1, dt * 2.2));
      // Gentle sway, scaled down near the water so it never dips into the waves
      const sway = calm ? 0 : SWAY * THREE.MathUtils.clamp(camera.position.y / 40, 0, 1);
      camera.position.x += Math.sin(t * 0.31) * sway;
      camera.position.y += Math.sin(t * 0.23) * sway * 0.5;
      camera.position.z += Math.cos(t * 0.27) * sway;
      // The sway goes on a copy of the look target, never on camLook itself: camLook carries over
      // to the next frame (it eases), so adding the sway to it would pile up frame after frame
      aimAt.copy(camLook);
      aimAt.x += Math.sin(t * 0.19) * sway * 3;
      aimAt.y += Math.cos(t * 0.17) * sway * 1.5;
      // Kaiju attack: the camera leaves the tour for a wide shot that follows the monster from the
      // harbor side (southwest of it, so no towers get in the way), swinging slowly left and right,
      // farther away the taller it has grown, looking up at its chest. kaijuView eases from 0 (the
      // tour) to 1 (the follow shot) over a few seconds, and back when it is over. kj is the
      // kaiju's state from the last frame.
      const wasOff = kaijuView <= 0.001;
      const goal = kaiju.real && kaiju.real.active ? 1 : 0;
      kaijuGo = THREE.MathUtils.clamp(kaijuGo + (goal ? dt : -dt) / KAIJU_BLEND_S, 0, 1);
      kaijuView = kaijuGo * kaijuGo * (3 - 2 * kaijuGo);
      if (kaijuView > 0.001 && kj) {
        beamView += ((kj.firing ? 1 : 0) - beamView) * ease(1.2);
        let around = -0.65 + Math.sin(t * 0.05) * 0.35; // about southwest (+Z is south, -X is west)
        // During the big breath, swing round to the side of the beam (whichever side is nearer), so the
        // beam crosses the picture instead of pointing away from the camera
        if (beamView > 0.001) {
          // The beam's direction, only read while it is firing and its end is well away from the
          // kaiju: right as it starts or stops the end sits at the mouth, and the angle from the
          // body to a point that close swings wildly from one frame to the next (the camera jumped)
          const bx = kj.beamEnd.x - kj.pos.x, bz = kj.beamEnd.z - kj.pos.z;
          const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
          // It also turns at most 1.5 rad a second: for a single frame the beam's end can sit
          // somewhere else entirely (the shot used to jump there and straight back)
          if (kj.firing && bx * bx + bz * bz > 80 * 80) {
            const want = Math.atan2(bx, bz);
            if (!beamSide) beamAngle = want;
            else beamAngle += THREE.MathUtils.clamp(wrap(want - beamAngle), -1.5 * dt, 1.5 * dt);
          }
          const toBeam = beamAngle;
          // Pick the nearer side when the breath starts, then keep it (choosing again every frame
          // flipped the camera to the other side whenever the beam swept past straight ahead)
          if (!beamSide) beamSide = Math.abs(wrap(toBeam + Math.PI / 2 - around)) < Math.abs(wrap(toBeam - Math.PI / 2 - around)) ? 1 : -1;
          around += wrap(toBeam + beamSide * (Math.PI / 2) - around) * beamView;
        } else beamSide = 0;
        const away = 300 + kj.height * 2.6;
        followPos.set(kj.pos.x + Math.sin(around) * away, 120 + kj.height * 1.4, kj.pos.z + Math.cos(around) * away);
        followLook.set(kj.pos.x, kj.pos.y + Math.max(30, kj.height * 0.55), kj.pos.z);
        // During the big breath the shot also rises and turns toward the beam, so the beam and what it
        // hits are in view instead of hidden behind the towers
        followLook.lerp(kj.beamEnd, 0.4 * beamView);
        followPos.y += 180 * beamView;
        // The smoothed shot starts right on the target, then chases it (about 0.7 s to catch up)
        if (wasOff) { followPosS.copy(followPos); followLookS.copy(followLook); }
        followPosS.lerp(followPos, ease(1.4));
        followLookS.lerp(followLook, ease(1.4));
        camera.position.lerp(followPosS, kaijuView);
        // Halfway between the tour and the follow shot, climb over the skyline instead of
        // flying straight through the towers
        camera.position.y += Math.sin(kaijuView * Math.PI) * 300;
        aimAt.lerp(followLookS, kaijuView);
      }
      // Footsteps and blasts shake the camera: a fast but smooth wobble (sines instead of a new
      // random jump every frame, which looked like stutter)
      if (kj && kj.shake > 0 && !calm) {
        camera.position.add(tmp.set(Math.sin(t * 17) + 0.5 * Math.sin(t * 26), Math.sin(t * 19 + 1), Math.sin(t * 15 + 2) + 0.5 * Math.sin(t * 23)).multiplyScalar(kj.shake * 1.3));
      }
      // The monster's pass shakes the camera a little as it goes by
      if (shake > 0) camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake * 0.5));
      camera.lookAt(aimAt);
      // Bank into the turns like a plane: compare the direction now with the direction a bit ahead
      posPath.getTangent(k, dirNow);
      posPath.getTangent((k + 0.01) % 1, dirNext);
      const turn = dirNow.x * dirNext.z - dirNow.z * dirNext.x;
      bank += (THREE.MathUtils.clamp(turn * 1.5, -MAX_BANK, MAX_BANK) - bank) * (calm ? 0 : Math.min(1, dt * 1.2));
      camera.rotateZ(bank * (1 - kaijuView));
      sky.position.copy(camera.position);
      // Haze thins out as the camera climbs, so the high view shows the whole city
      const alt = Math.max(0, camera.position.y);
      scene.fog.near = 1200 + alt * 1.2;
      scene.fog.far = 16000 + alt * 4.5;
      // Underwater: from just below the wave tops, the picture turns murky and the haze closes in
      const under = THREE.MathUtils.smoothstep(-camera.position.y, -0.6, 1.5);
      post.material.uniforms.under.value = under;
      sky.visible = under < 0.6;
      if (under > 0) {
        murk.copy(MURK).multiplyScalar(1 - 0.65 * light.moon);
        scene.fog.color.lerp(murk, under);
        scene.fog.near = THREE.MathUtils.lerp(scene.fog.near, 2, under);
        scene.fog.far = THREE.MathUtils.lerp(scene.fog.far, 110, under);
      }
      // A second after the camera goes fully under, the monster swims past (once per dive)
      if (under > 0.9 && !dived) { dived = true; monsterIn = 1.0; }
      if (under < 0.1) dived = false;
      if (monsterIn > 0) { monsterIn -= dt; if (monsterIn <= 0 && monster.real) monster.real.start(camera); }
      // Only when it is dark enough for its glow to show (light.moon: 0 by day, 1 at night)
      if (!calm && under === 0 && light.moon > 0.3 && camera.position.y > 5 && camera.position.y < 600 && monster.real && !monster.real.active) {
        shallowIn -= dt;
        // After a pass (18 s) wait 4 to 10 s; if there was no open water ahead, try again soon
        if (shallowIn <= 0) shallowIn = trySurfacePass() ? 4 + Math.random() * 6 : 1.5;
      }
      // Always updated, so a pass that was under way when calm switched on still finishes and
      // leaves (it used to freeze in place); only the camera shake is turned off
      // The Sea Creature: on when imported, but never while the kaiju is out
      const seaOn = Boolean(settings.layers.sea) && !(kaiju.real && kaiju.real.active);
      if (monster.on !== seaOn) { monster.setOn(seaOn); monsterIn = -1; }
      const monsterShake = monster.update(dt, camera) || 0;
      shake = calm ? 0 : monsterShake;
      // The kaiju, and the damage it leaves: every place it stood on land and every breath hit
      // collapses the buildings there (city.js). When it has gone, the city rises back over 4 s.
      // Importing the Kaiju Solid starts it and removing the layer sends it away. Not while calm (reduced
      // motion or the "still" setting), since it is all movement and shaking. This is checked every
      // frame, so it also follows the motion setting, and importing it again while it is still
      // sinking starts a new attack once it has gone.
      const wantKaiju = Boolean(settings.layers.kaiju) && !calm;
      if (wantKaiju && !kaiju.on) kaiju.setOn(true);
      const kjPart = kaiju.real; // null until the first attack
      if (wantKaiju && !kjPart.active) kjPart.start();
      if (!wantKaiju && kjPart && kjPart.active && (!kj || kj.phase !== "leaving")) kjPart.stop();
      if (kjPart && kjPart.active) {
        kj = kjPart.update(dt, t, camera);
        // Only the big hits (breath and crashing jets, 35 m and up) use a blast slot. Footsteps
        // (25 to 35 m) are already covered by the trail, and they would fill all 16 slots in
        // about half a minute, which made the oldest craters pop back up mid-attack.
        for (const b of kj.blasts) if (b.r >= 35) city.wreck.blast(b.x, b.z, b.r);
        if (kj.pos.y > 1 && kj.phase !== "leaving") {
          city.wreck.trail(kj.pos.x, kj.pos.z, "feet");
          // The tail knocks down whatever it sweeps through: any of its points low enough to hit
          // the buildings (under 60 m up) and over land
          kj.tail.forEach((p, i) => { if (p.y < 60 && p.z < -1450) city.wreck.trail(p.x, p.z, "tail" + i); });
        }
        wreck = 1;
      } else if (wreck > 0) {
        wreck = Math.max(0, wreck - dt / 4);
        if (wreck === 0) city.wreck.reset();
      }
      if (wreck > 0) { city.wreck.tick(dt); city.wreck.setAmount(wreck); }
      // Light the water surface above the creature while it glides under it
      const mg = monster.real ? monster.real.readGlow() : NO_GLOW;
      const wu2 = water.mesh.material.uniforms;
      wu2.glowStrength.value = mg.strength;
      if (mg.strength > 0) { wu2.glowA.value.copy(mg.a); wu2.glowB.value.copy(mg.b); }
      // Depth precision: up high, the land (1.2 m above the water) and the water would fight over
      // which one is in front, so the closest drawable distance grows with altitude
      const nearClip = Math.min(400, Math.max(0.5, alt * 0.03));
      if (Math.abs(nearClip - camera.near) > camera.near * 0.1) { camera.near = nearClip; camera.updateProjectionMatrix(); }
      // The detailed water patch and the flock travel with the camera
      water.mesh.position.set(Math.round(camera.position.x / 50) * 50, 0, Math.round(camera.position.z / 50) * 50);
      birds.moveHome(tmp.copy(camLook).sub(camera.position).setY(0).normalize().multiplyScalar(110).add(camera.position).setY(camera.position.y + 26));
      raycaster.setFromCamera(mouse, camera);
      birds.avoid(raycaster.ray);

      // Lighthouse beam: turns slowly and lights the water where it lands
      const ang = t * 0.6;
      lh.beam.rotation.y = ang;
      water.mesh.material.uniforms.beamPoint.value.set(Math.sin(ang) * 52, 0, Math.cos(ang) * 52).add(lh.group.position);

      lh.update(t);
      birds.step(dt, energy, calm);
      life.update(dt, camera, energy, calm);
      boats.update(dt, t, calm);
      traffic.update(dt, calm);
      people.update(calm ? 0 : dt, { pos: camera.position }); // people stand still when calm, like the cars
      district.update(dt, t, camera, calm);

      // Shine's rays come from the sun: where it is on screen (0..1, can be off the edges)
      sunScreen.copy(camera.position).addScaledVector(sunDir, 5000).project(camera);
      post.material.uniforms.sunUv.value.set(sunScreen.x * 0.5 + 0.5, sunScreen.y * 0.5 + 0.5);
      renderer.setRenderTarget(post.target);
      renderer.setClearColor(scene.fog.color, 1);
      renderer.render(scene, camera);
      // Mocha AE: draw the scene a second time as wireframes on top, as if every object were
      // being tracked. Only while the button is on, since it draws everything twice.
      if (fxCurrent.mocha > 0.01) drawWireframes(fxCurrent.mocha);
      renderer.setRenderTarget(null);
      renderer.render(post.scene, post.camera);
      // Hand the finished frame to the ASCII intro while it is still on the canvas
      worldFrameDrawn();
      if (!ready) { ready = true; readyAt = now; window.dispatchEvent(new CustomEvent("world:ready")); }
      if (stillAfterFrame) still = true;
    };
    // ---- Mocha AE wireframes: one plain line material swapped onto every object for a second
    // pass. The sky and the water are left out (their huge grids would cover the whole screen).
    // The lines are nudged a hair toward the camera so the surfaces under them do not hide them,
    // and they fade into the fog with distance like everything else.
    const wireMat = new THREE.MeshBasicMaterial({ color: "#c8f4ff", wireframe: true, transparent: true, opacity: 0, fog: true, depthWrite: false });
    wireMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  gl_Position.z -= 0.002 * gl_Position.w;");
    };
    const drawWireframes = (amount) => {
      wireMat.opacity = 0.7 * amount;
      sky.visible = false;
      water.mesh.visible = false;
      scene.overrideMaterial = wireMat;
      renderer.autoClear = false; // draw on top of the picture that is already there
      renderer.render(scene, camera);
      renderer.autoClear = true;
      scene.overrideMaterial = null;
      sky.visible = true;
      water.mesh.visible = true;
    };
    // Compile every shader up front so the first frame does not stall
    applyLight(shownHour, 1);
    renderer.compile(scene, camera);
    renderer.compile(post.scene, post.camera);
    frame = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      cancelAnimationFrame(sizeFrame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onFirstScroll);
      window.removeEventListener("settings:change", onSettings);
      wireMat.dispose();
      unsubNow();
      window.removeEventListener("world:tour-request", sendTourInfo);
      window.removeEventListener("world:seek", onSeek);
      window.removeEventListener("scene:fx", onFx);
      window.removeEventListener("click", onClick);
      clearTimeout(revealTimer);
      [scene, post.scene].forEach((sc) => sc.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      }));
      post.target.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      setWorldCanvas(null);
    };
  }, []);

  // Rendered straight into <body>: the site's page wrapper moves with the mouse (a CSS transform),
  // and a transformed ancestor would stop position:fixed from meaning "fixed to the screen"
  return createPortal(<div className="lab-world" ref={host} aria-hidden="true" />, document.body);
};

export default World;
