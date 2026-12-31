// Shared settings helper: reads/writes the one localStorage key "site-settings" and
// tells the rest of the site when something changes. Bobbert's world.js imports
// readSettings() to pick up graphics/fps/motion; FilmGrain (below) owns wiring up its
// own "grain" setting itself, per the spec.
const STORAGE_KEY = "site-settings";

// prefers-reduced-motion visitors default to a still camera even before they touch the
// settings panel; everyone else defaults to Moving. Exported so every other reduced-motion
// check in the site (theme.js, app.js, glide.js, floating-boxes-gl.js) shares this one
// try/catch-guarded read instead of each retyping the media query string on its own.
export const prefersReducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

// A phone or small screen (touch first, or narrower than a tablet). The 3D world starts lighter
// there: fewer imported layers and a lower starting quality.
export const isSmallScreen = () => {
  try {
    return window.matchMedia("(max-width: 820px), (pointer: coarse)").matches;
  } catch {
    return false;
  }
};

// The parts of the 3D world the visitor can import or remove (File > Import on the home page).
// The Kaiju Solid is an After Effects solid with Element 3D on it: importing it brings the big
// monster out of the harbor. While it is attacking, the Sea Creature (the small one) stays hidden.
// Phones start with none of them; computers start with the trees, the cars and the Sea Creature.
// The Kaiju Solid always starts off: it is a whole attack, so the visitor asks for it.
export const WORLD_LAYERS = [
  { id: "trees", label: "Trees" },
  { id: "cars", label: "Cars" },
  { id: "people", label: "People" },
  { id: "chelsea", label: "Chelsea district" },
  { id: "sea", label: "Sea Creature" },
  { id: "kaiju", label: "Kaiju Solid (Element 3D)" },
];
export const defaultLayers = () => {
  const small = isSmallScreen();
  return { trees: !small, cars: !small, people: false, chelsea: false, sea: !small, kaiju: false };
};

export const DEFAULT_SETTINGS = {
  graphics: "auto", // auto | high | low | off
  fps: "60", // 30 | 60, default 60 for everyone (owner's later call, no Auto)
  motion: "moving", // moving | still
  grain: "on", // on | off
  timeOfDay: "auto", // auto | day | night, auto follows the visitor's own clock
};

// Merges saved settings over the defaults so a visitor with an old/partial save still
// gets sane values for any setting added after they last saved.
export const readSettings = () => {
  const defaults = {
    ...DEFAULT_SETTINGS,
    motion: prefersReducedMotion() ? "still" : DEFAULT_SETTINGS.motion,
    layers: defaultLayers(),
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    // The camera motion choice left the settings menu, so an old saved "still" is ignored (it
    // would otherwise stop the camera for good with no way to turn it back). Reduced motion in
    // the visitor's system settings still keeps the camera still.
    // The saved layers go over the defaults one by one, so a layer added later still gets its default.
    return { ...defaults, ...saved, motion: defaults.motion, layers: { ...defaults.layers, ...saved.layers } };
  } catch {
    return defaults;
  }
};

// Saves a partial update over the current settings, then tells the rest of the site.
export const writeSettings = (partial) => {
  const next = { ...readSettings(), ...partial };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Not persisted this time (private browsing, full storage); the change still
    // applies for the rest of this visit via the event below.
  }
  window.dispatchEvent(new CustomEvent("settings:change", { detail: next }));
  return next;
};
