// Full-viewport ASCII intro overlay, shown for the first 5 seconds of the first load in a tab
// (see the storage flag below for exactly when it shows).
// It is the opening scene itself turned into text: about 12 times a second it copies the live
// 3D world's canvas into a tiny picture (one pixel per text cell) and draws each cell as a
// character, brighter pixels getting denser characters, in that pixel's own color. So the
// statue, the sky and the water show up in ASCII exactly where they are in the real scene.
// Until the world draws its own first frame (usually well under a second, since the render
// loop starts right at mount and does not wait on textures), the background shows plain, with
// no stand-in scene. An earlier version drew an invented sunset here that did not match the
// real shot (the statue, boats, the bridge, the skyline), which read as unnatural; showing
// nothing briefly is more honest than showing the wrong scene.
// It fades out over 900ms so that it is gone 5 seconds after the page started opening (or sooner,
// on the visitor's first scroll, which the World reports as "world:reveal").
import { useEffect, useRef, useState } from "react";
import { setFrameListener } from "./world-canvas.js";

// Shown once per tab: the first load in a new tab shows it, and a reload (F5) in that same
// tab does not, because sessionStorage keeps the flag until the tab is closed. Route changes
// are not what this flag is for: SiteAscii is mounted in app.js outside the routes, so it
// never unmounts when the page changes and never gets the chance to run again anyway.
const REVEAL_STORAGE_KEY = "site-ascii-revealed";
const REVEAL_FADE_MS = 900;
const SHOW_MS = 5000; // the intro is fully gone 5 seconds after the page started opening
const FRAME_MS = 80; // about 12 frames a second: choppy on purpose, like an old terminal

// From empty to full: each cell picks the character that matches its brightness
const RAMP = " .`:-~=+*#%@";
// Size of one text cell in CSS pixels. Finer than a plain terminal font would read, chosen to
// show real shape (the statue, the kaiju) without costing too much: measured at about 45ms per
// frame on a 4x-throttled desktop (a rough stand-in for a mid phone), comfortably under the
// 80ms frame budget below. A full halving of both numbers measured near 100ms, over budget,
// so this is as fine as it goes without a different drawing approach (e.g. an image buffer).
const CELL_W = 6;
const CELL_H = 10;
const BACKGROUND = "#0c0a08";

const wasAlreadyRevealed = () => {
  try {
    return sessionStorage.getItem(REVEAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

const markRevealed = () => {
  try {
    sessionStorage.setItem(REVEAL_STORAGE_KEY, "1");
  } catch {
    // Not saved this time, the intro just shows again on the next page; harmless.
  }
};


export default function SiteAscii() {
  const canvasRef = useRef(null);
  const [visible, setVisible] = useState(() => !wasAlreadyRevealed());
  const [fadingOut, setFadingOut] = useState(false);

  // Draw the scene as text, over and over, until the intro is gone
  useEffect(() => {
    if (!visible) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    // The tiny copy of the world: one pixel per text cell
    const sample = document.createElement("canvas");
    const sctx = sample.getContext("2d", { willReadFrequently: true });
    let width = 0, height = 0, cols = 0, rows = 0;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.floor(width / CELL_W);
      rows = Math.floor(height / CELL_H);
      sample.width = cols;
      sample.height = rows;
    };

    const draw = () => {
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, width, height);
      // The latest frame the world handed over (see the frame listener below). Before the
      // first one arrives, the background alone shows: no invented stand-in scene.
      if (!haveFrame) return;
      ctx.font = `bold ${CELL_H}px monospace`;
      ctx.textBaseline = "top";
      const pixels = sctx.getImageData(0, 0, cols, rows).data;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = (r * cols + c) * 4;
          const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
          // Brightness 0 to 1, lifted a little so dark water still gets dots
          const light = Math.min(1, Math.pow((0.3 * red + 0.59 * green + 0.11 * blue) / 255, 0.8) * 1.15);
          const ch = RAMP[Math.round(light * (RAMP.length - 1))];
          if (ch === " ") continue;
          // The pixel's own color, brightened so thin characters still read
          ctx.fillStyle = `rgb(${Math.min(255, red * 1.35 + 20)}, ${Math.min(255, green * 1.3 + 14)}, ${Math.min(255, blue * 1.2 + 8)})`;
          ctx.fillText(ch, c * CELL_W, r * CELL_H);
        }
      }
    };

    // Copy each frame the world draws into the tiny picture, right after it is drawn (a copy taken
    // at any other moment can come out blank, see world-canvas.js)
    let haveFrame = false;
    setFrameListener((world) => {
      if (!cols || !rows) return;
      sctx.drawImage(world, 0, 0, cols, rows);
      haveFrame = true;
    });

    resize();
    draw();
    const timer = setInterval(draw, FRAME_MS);
    window.addEventListener("resize", resize);
    return () => {
      clearInterval(timer);
      setFrameListener(null);
      window.removeEventListener("resize", resize);
    };
  }, [visible]);

  // Start fading so it is gone 5 seconds after the page started opening (performance.now() counts
  // from then, so the time spent loading the page counts too), or sooner on "world:reveal"
  useEffect(() => {
    if (!visible) return undefined;
    let done = false;
    const leave = () => {
      if (done) return;
      done = true;
      setFadingOut(true);
      markRevealed();
      setTimeout(() => setVisible(false), REVEAL_FADE_MS);
    };
    const timer = setTimeout(leave, Math.max(0, SHOW_MS - REVEAL_FADE_MS - performance.now()));
    window.addEventListener("world:reveal", leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("world:reveal", leave);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`site-ascii${fadingOut ? " is-fading" : ""}`}
    />
  );
}
