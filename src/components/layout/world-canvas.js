// Where the live 3D world's canvas is, shared without searching the page for it.
// world.js registers its canvas when it starts and clears it when it shuts down;
// site-ascii.js gets it through worldFrameDrawn() below to copy the scene into its ASCII intro.
let canvas = null;
// Someone who wants each finished frame (the ASCII intro), or null
let frameListener = null;

export const setWorldCanvas = (c) => { canvas = c; };

// The browser clears a WebGL canvas soon after each frame is shown, so copying it at a random
// moment often gives a blank picture. world.js calls worldFrameDrawn() right after it draws,
// while the picture is still there, and the listener copies it then.
export const setFrameListener = (fn) => { frameListener = fn; };
export const worldFrameDrawn = () => { if (frameListener && canvas) frameListener(canvas); };
