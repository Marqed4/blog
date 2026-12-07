// Music on or off. The Music button in the navbar flips it, and App shows or hides the tape from it.
// Hiding the tape removes it, so the music stops. The visitor's choice is saved. On by default.
import { useSyncExternalStore } from "react";

const KEY = "ae-music";
let on = true;
try { on = localStorage.getItem(KEY) !== "off"; } catch { /* storage blocked, keep the default */ }
const listeners = new Set();

export const setMusic = (next) => {
  on = next;
  try { localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* storage blocked, the choice just is not saved */ }
  listeners.forEach((fn) => fn());
};

// React hook: returns whether the music is on, and re-renders when it changes
export const useMusic = () => useSyncExternalStore(
  (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  () => on,
);
