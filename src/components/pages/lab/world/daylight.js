// Time of day for the NYC world: the visitor's own clock picks the light.
// The day is split into five looks (night, sunrise, day, sunset, dusk), each a set of colors and
// light strengths, and the world blends smoothly between them. Sunrise and sunset move with the
// seasons (longer days in summer), using day lengths for about 40 degrees north, the latitude of
// both New York and the scene. The times are approximate, the goal is that the sky feels right.
import * as THREE from "three";

// The five looks. sunset is the site's warm sunset: orange at the horizon, dusky violet overhead.
const LOOKS = {
  night: {
    top: "#0b1026", mid: "#1b2340", hor: "#2e3650", sun: "#b8c8e8",
    deep: "#0a1a22", shallow: "#1d3340", fog: "#1d2436",
    hemiSky: "#6b7ca8", hemiGround: "#0a1418", hemi: 0.5, light: "#8fa6d0", lightPower: 0.35,
    windows: 0.2, stars: 1, moon: 1, exposure: 0.95,
  },
  sunrise: {
    top: "#6d7fa8", mid: "#e8b3a0", hor: "#f6d2b8", sun: "#ffc48a",
    deep: "#2b4d55", shallow: "#6f9a9a", fog: "#e9cdbd",
    hemiSky: "#ffd9c4", hemiGround: "#2c4045", hemi: 0.7, light: "#ffc79a", lightPower: 1.0,
    windows: 0.05, stars: 0, moon: 0, exposure: 1,
  },
  day: {
    top: "#4f86c6", mid: "#9cc3e4", hor: "#dfe9ee", sun: "#fff6e0",
    deep: "#1f5a6a", shallow: "#5f9fa6", fog: "#d6e2e8",
    hemiSky: "#e8f1ff", hemiGround: "#3a4a40", hemi: 1.0, light: "#fff4e0", lightPower: 1.8,
    windows: 0, stars: 0, moon: 0, exposure: 1,
  },
  sunset: {
    top: "#6b5d86", mid: "#e3a77c", hor: "#f6d9c2", sun: "#ffd58a",
    deep: "#2f5a55", shallow: "#7fa59a", fog: "#efd5c2",
    hemiSky: "#ffe9d0", hemiGround: "#2c4a45", hemi: 0.9, light: "#ffd9a6", lightPower: 1.4,
    windows: 0.03, stars: 0, moon: 0, exposure: 1,
  },
  dusk: {
    top: "#2a2d55", mid: "#7a5a78", hor: "#d99a7a", sun: "#ff9a5a",
    deep: "#1a3440", shallow: "#3f6270", fog: "#8a6f78",
    hemiSky: "#b49ab8", hemiGround: "#1a2a30", hemi: 0.55, light: "#ff9f70", lightPower: 0.6,
    windows: 0.12, stars: 0.35, moon: 0.3, exposure: 1,
  },
};
const COLOR_KEYS = ["top", "mid", "hor", "sun", "deep", "shallow", "fog", "hemiSky", "hemiGround", "light"];
const NUMBER_KEYS = ["hemi", "lightPower", "windows", "stars", "moon", "exposure"];
// Turn the hex strings into three.js colors once
Object.values(LOOKS).forEach((look) => COLOR_KEYS.forEach((k) => { look[k] = new THREE.Color(look[k]); }));

// Sunrise and sunset in hours for a date, at about 40 degrees north: about 9.3 hours of daylight
// in late December and 15 in late June
function sunTimes(date) {
  const start = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = (date - start) / 86400000;
  const daylight = 12.15 + 2.85 * Math.sin((2 * Math.PI * (dayOfYear - 80)) / 365);
  return { rise: 12 - daylight / 2, set: 12 + daylight / 2 };
}

// The hour as a decimal (14.5 = 2:30 pm) from the visitor's own clock
export function hourNow(date = new Date()) {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

// The fixed hours the day and night buttons show (early afternoon, and late evening)
export const DAY_HOUR = 13;
export const NIGHT_HOUR = 23;

// Is it dark at this hour? Used by the navbar's day and night button to show the right icon.
export function isNight(hour = hourNow(), date = new Date()) {
  const { rise, set } = sunTimes(date);
  return hour < rise - 0.5 || hour > set + 1;
}

// Which looks to blend at this hour: a list of [hour, look] stops around sunrise and sunset
function stops(rise, set) {
  return [
    [rise - 1.5, "night"], [rise, "sunrise"], [rise + 2.5, "day"],
    [set - 2, "day"], [set - 0.3, "sunset"], [set + 0.8, "dusk"], [set + 2, "night"],
  ];
}

// At night the bright disc in the sky is the moon, high in the south-southeast
const MOON_DIR = new THREE.Vector3(Math.sin(2.6), 0.45, -Math.cos(2.6)).normalize();

// The full light setting for an hour: blended colors and numbers, plus the sun (or moon) direction.
// The world calls this every frame, so it reuses "out" instead of making new objects.
export function lightAt(hour, date = new Date(), out = makeLight()) {
  const { rise, set } = sunTimes(date);
  const list = stops(rise, set);
  // Find the two stops around this hour (after the last stop it is night until the first one)
  let a = list[list.length - 1], b = list[0], f = 0;
  for (let i = 0; i < list.length - 1; i++) {
    if (hour >= list[i][0] && hour < list[i + 1][0]) { a = list[i]; b = list[i + 1]; break; }
  }
  if (a !== list[list.length - 1]) f = (hour - a[0]) / (b[0] - a[0]);
  const smooth = f * f * (3 - 2 * f);
  const from = LOOKS[a[1]], to = LOOKS[b[1]];
  COLOR_KEYS.forEach((k) => out[k].copy(from[k]).lerp(to[k], smooth));
  NUMBER_KEYS.forEach((k) => { out[k] = from[k] + (to[k] - from[k]) * smooth; });

  // The sun rises in the east-southeast, crosses the south and sets in the west-southwest
  // (bearing 0 = north, 90 = east; in the scene +X is east and +Z is south)
  const along = (hour - rise) / (set - rise);
  const bearing = THREE.MathUtils.degToRad(120 + 120 * along);
  const height = Math.sin(Math.PI * along) * 0.8;
  out.sunDir.set(Math.sin(bearing), height, -Math.cos(bearing)).normalize();
  // At night the light swings over to the moon
  out.sunDir.lerp(MOON_DIR, out.moon).normalize();
  // Never let the light come from under the water
  if (out.sunDir.y < 0.03) { out.sunDir.y = 0.03; out.sunDir.normalize(); }
  return out;
}

export function makeLight() {
  const light = { sunDir: new THREE.Vector3() };
  COLOR_KEYS.forEach((k) => { light[k] = new THREE.Color(); });
  return light;
}
