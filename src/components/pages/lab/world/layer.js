// A part of the world the visitor can import or remove (File > Import on the home page).
// It is only built the first time it is turned on, so a phone that never asks for the trees
// never downloads or builds them. Turning it off hides it and stops its updates.
//
// lazyLayer(scene, build) returns { on, real, setOn(on), setNight(n), setQuality(q), update(...) }.
// - build() makes the real part, which has a .group and maybe update, setNight and setQuality.
// - real is the built part while the layer is on, and null otherwise.
// - setNight and setQuality are remembered, so a part built later starts with the right values.
// - update(...) passes its arguments on, and does nothing while the layer is off.

export function lazyLayer(scene, build) {
  let real = null;
  let night = null;
  let quality = 0;

  const layer = {
    on: false,
    get real() {
      return layer.on ? real : null;
    },
    setOn(on) {
      layer.on = Boolean(on);
      // Built the first time it is turned on
      if (layer.on && !real) {
        real = build();
        scene.add(real.group);
        if (night !== null && real.setNight) real.setNight(night);
        if (real.setQuality) real.setQuality(quality);
      }
      if (real) real.group.visible = layer.on;
    },
    setNight(n) {
      night = n;
      if (real && real.setNight) real.setNight(n);
    },
    setQuality(q) {
      quality = q;
      if (real && real.setQuality) real.setQuality(q);
    },
    update(...args) {
      if (layer.on && real && real.update) return real.update(...args);
      return undefined;
    },
  };
  return layer;
}
