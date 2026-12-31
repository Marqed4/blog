// The homepage Effects buttons' names, shared by home.js (the UI list, the toggle state and
// persistence) and world.js (the post-shader uniforms each button drives). One place for the
// names, so a renamed button can never silently desync from the scene, the way the
// "FilmConvert Nitrate" label once did when only one of the two files was updated.
// Each name is its own constant, and the list is built from them, so reordering the list
// (which changes the button order) can never mix up which effect a name means.
export const TWIXTOR = "Twixtor";
export const RSMB = "RSMB";
export const FILM_GRADE = "FilmConvert Nitrate";
export const GLOW = "Glow";
export const SHINE = "Shine";
export const TRANSFORM = "Transform";
export const S_CLAMP_CHROMA = "S_ClampChroma";
export const MOCHA_AE = "Mocha AE";
export const VR_GLITCH = "VR Digital Glitch";

// The buttons, in the order they show on the homepage. Element 3D is not one of them any more:
// it is the effect on the Kaiju Solid layer (File > Import), which brings the big monster.
export const EFFECTS = [TWIXTOR, RSMB, FILM_GRADE, GLOW, SHINE, TRANSFORM, S_CLAMP_CHROMA, MOCHA_AE, VR_GLITCH];
