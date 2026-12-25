// Full-page film grain overlay: a tiny component so Home and /lab (the two pages with
// the 3D scene behind them) share one implementation instead of duplicating the markup.
// Pure CSS, no image asset, see film-grain.css for the actual effect and the
// prefers-reduced-motion off-switch. Also owns its own on/off setting: reads the
// shared "grain" value from settings.js and hides itself when the visitor turns it off
// in the navbar's Settings popover.
import { useEffect, useState } from "react";
import { readSettings } from "./settings.js";
import "./film-grain.css";

const FilmGrain = () => {
  const [on, setOn] = useState(() => readSettings().grain === "on");

  useEffect(() => {
    const onChange = (event) => setOn(event.detail.grain === "on");
    window.addEventListener("settings:change", onChange);
    return () => window.removeEventListener("settings:change", onChange);
  }, []);

  if (!on) return null;
  return <div className="film-grain" aria-hidden="true" />;
};

export default FilmGrain;
