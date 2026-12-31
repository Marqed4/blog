// The street-level district (see shared.js for what it is and the shared pieces).
// This file only puts the district files together; the lead owns it.
//
// Order:
//   1. load the street layout (public/world/nyc/district.json, made by scripts/build-district.mjs)
//   2. each file adds its part of the walkable network and its barriers: streets, access, buildings
//   3. barriers block the network edges they cross
//   4. each file builds its meshes; the lighting file goes last so every light is registered
// A file that fails is skipped with a warning, so one broken part never takes the world down.
//
// buildDistrict(shared) returns { group, ready, update(dt, t, camera, calm), setNight(n), ctx }.
// The district is only drawn and simulated while the camera is within DISTRICT.active meters.
import * as THREE from "three";
import { loadJSON, mulberry32 } from "../geo.js";
import { DISTRICT, NavGraph, SignalClock, dayNight, LightRegistry, Barriers, Monitor } from "./shared.js";
import * as streets from "./streets.js";
import * as vehicles from "./vehicles.js";
import * as access from "./access.js";
import * as buildings from "./buildings.js";
import * as life from "./life.js";
import * as props from "./props.js";
import * as lighting from "./lighting.js";
import * as debug from "./debug.js";

const LAYOUT_URL = "/world/nyc/district.json";

// Data first (who adds walkways and barriers), then the visual files, lighting last
const CONTRIBUTORS = [["streets", streets], ["access", access], ["buildings", buildings]];
const BUILDERS = [["streets", streets], ["vehicles", vehicles], ["access", access], ["buildings", buildings],
  ["props", props], ["life", life], ["lighting", lighting], ["debug", debug]];

export function buildDistrict(shared) {
  const group = new THREE.Group();
  group.name = "district";
  group.visible = false;
  const parts = [];
  const ctx = {
    layout: null, nav: new NavGraph(), signals: new SignalClock(), dayNight,
    lights: new LightRegistry(), barriers: new Barriers(), monitor: new Monitor(),
    rand: mulberry32(2026), shared,
    // crosswalk id -> how many people are on it right now (life.js keeps it, vehicles.js yields to it)
    crosswalkUse: new Map(),
  };

  const ready = loadJSON(LAYOUT_URL).then((layout) => {
    ctx.layout = layout;
    for (const [name, file] of CONTRIBUTORS) {
      try { if (file.contribute) file.contribute(ctx); } catch (err) { console.warn(`district ${name}: contribute failed`, err); }
    }
    ctx.blockedEdges = ctx.nav.applyBarriers(ctx.barriers);
    for (const [name, file] of BUILDERS) {
      try {
        const part = file.build ? file.build(ctx) : null;
        if (part) { parts.push(part); if (part.group) group.add(part.group); }
      } catch (err) {
        console.warn(`district ${name}: build failed`, err);
      }
    }
  }).catch(() => { /* no layout yet: the district stays empty */ });

  const center = new THREE.Vector3(DISTRICT.center[0], 0, DISTRICT.center[1]);
  const view = { pos: new THREE.Vector3(), camera: null };
  const update = (dt, t, camera, calm) => {
    const near = camera.position.distanceTo(center) < DISTRICT.active;
    group.visible = near && parts.length > 0;
    if (!group.visible) return;
    // Calm (reduced motion): the lights keep their cycle frozen and nobody moves
    const step = calm ? 0 : dt;
    ctx.signals.update(step);
    view.pos.copy(camera.position);
    view.camera = camera;
    for (const p of parts) if (p.update) p.update(step, t, view);
  };
  const setNight = (n) => {
    dayNight.value = n;
    for (const p of parts) if (p.setNight) p.setNight(n);
  };
  return { group, ready, update, setNight, ctx };
}
