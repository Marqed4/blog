// Drives the glassy tilt on each floating project tile. This used to run through a shared p5.js
// WEBGL canvas, but p.draw() never actually drew anything with it (no p5 drawing calls at all),
// it only ran a per-frame loop to ease two numbers into CSS variables. A plain
// requestAnimationFrame loop does the exact same job with no canvas, no WebGL context, and no p5
// dependency pulled in just for this.
// The tile's own text and link stay plain HTML on top (see home.js), so they are always
// readable, clickable and reachable by keyboard, no matter what this loop is doing.
import { useEffect } from "react";
import { prefersReducedMotion } from "../../layout/settings.js";

// How close the cursor needs to be (in pixels) before a tile starts tilting toward it
const TILT_RANGE = 280;
// Degrees of tilt at maximum proximity (cursor right on top of the tile)
const MAX_TILT_DEGREES = 16;
// How quickly a tile's tilt eases toward its target each frame (0..1, higher = snappier)
const EASE = 0.14;

// One tile's live tracked state: the element and its eased tilt
class TileState {
  constructor(element) {
    this.element = element;
    this.rotX = 0;
    this.rotY = 0;
    this.targetRotX = 0;
    this.targetRotY = 0;
  }
}

// Reads every ".ae-floating-rectangle" inside the container and keeps a TileState per tile.
const collectTiles = (container) =>
  [...container.querySelectorAll(".ae-floating-rectangle")].map((element) => new TileState(element));

// panel is the Home tab that is open. The tiles only exist while the composition tab is open,
// so React throws them away and builds new ones when the visitor switches tabs and comes back.
// Passing the tab in means this effect runs again on that switch and picks up the new tiles;
// without it the loop kept tilting the old, removed elements and the new ones stayed flat.
export const useFloatingBoxesGL = (containerRef, panel) => {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const reducedMotion = prefersReducedMotion();
    let tiles = collectTiles(container);
    if (tiles.length === 0) return undefined;

    let frameId = null;
    const tick = () => {
      tiles.forEach((tile) => {
        // Ease the current rotation toward its target, instead of snapping to it
        tile.rotX += (tile.targetRotX - tile.rotX) * EASE;
        tile.rotY += (tile.targetRotY - tile.rotY) * EASE;

        // The button face is real HTML (rounded, raised, see text.css), the tilt is handed to
        // it as CSS variables
        const face = tile.face || (tile.face = tile.element.querySelector(".ae-floating-rectangle-face"));
        if (face) {
          face.style.setProperty("--rx", `${tile.rotX.toFixed(2)}deg`);
          face.style.setProperty("--ry", `${tile.rotY.toFixed(2)}deg`);
        }
      });
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);

    // One shared mousemove listener drives every tile's tilt target from its real position.
    // Reduced motion keeps every target at 0, so tiles stay flat but the glassy look still shows.
    const handleMouseMove = (event) => {
      if (reducedMotion) return;
      tiles.forEach((tile) => {
        const rect = tile.element.getBoundingClientRect();
        const offsetX = rect.left + rect.width / 2 - event.clientX;
        const offsetY = rect.top + rect.height / 2 - event.clientY;
        const distance = Math.hypot(offsetX, offsetY);
        if (distance >= TILT_RANGE) {
          tile.targetRotX = 0;
          tile.targetRotY = 0;
          return;
        }
        const proximity = 1 - distance / TILT_RANGE;
        const directionX = offsetX / (distance || 1);
        const directionY = offsetY / (distance || 1);
        tile.targetRotX = -directionY * MAX_TILT_DEGREES * proximity;
        tile.targetRotY = directionX * MAX_TILT_DEGREES * proximity;
      });
    };
    // Touch screens never fire mousemove, so tiles simply stay at their 0 default there:
    // that is the "no tilt on touch is fine" behaviour, with no extra touch-specific code.
    window.addEventListener("mousemove", handleMouseMove);

    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      window.removeEventListener("mousemove", handleMouseMove);
      tiles = [];
    };
  }, [containerRef, panel]);
};
