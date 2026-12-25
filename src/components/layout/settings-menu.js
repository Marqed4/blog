// The nav's Settings popover: a gear button at the far right of the top nav that opens
// a small glass panel with view/graphics/frame-rate/film-grain radio groups.
// Saves to localStorage via settings.js and tells the rest of the site (world.js, this
// file's own FilmGrain) through the "settings:change" window event.
import { useEffect, useRef, useState } from "react";
import { readSettings, writeSettings } from "./settings.js";
import { isArtOnly, setArtOnly, onArtOnlyChange } from "./art-view.js";
import { isNight } from "../pages/lab/world/daylight.js";
import "./settings-panel.css";

// One row of radio-style option buttons for one setting. aria-pressed marks the current
// choice; each option is a real <button role="radio">, not a div with a click handler.
const OptionRow = ({ label, name, value, options, onChange }) => (
  <div className="ae-settings-row" role="radiogroup" aria-label={label}>
    <span className="ae-settings-row-label">{label}</span>
    <div className="ae-settings-row-options">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={`ae-settings-option${value === opt.value ? " is-selected" : ""}`}
          onClick={() => onChange(name, opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  </div>
);

const SettingsPanel = ({ onClose, buttonRef, extraRows }) => {
  const [settings, setSettings] = useState(() => readSettings());
  const [artOnly, setArtOnlyState] = useState(() => isArtOnly());
  const panelRef = useRef(null);
  // Keep the View row in step when Escape or a nav link turns the art view off
  useEffect(() => onArtOnlyChange(setArtOnlyState), []);

  const update = (name, value) => {
    const next = writeSettings({ [name]: value });
    setSettings(next);
  };

  // Escape closes and returns focus to the gear button; outside click closes too.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
        buttonRef.current?.focus();
      }
    };
    const onPointerDown = (event) => {
      if (panelRef.current && !panelRef.current.contains(event.target) &&
          !buttonRef.current?.contains(event.target)) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [onClose, buttonRef]);

  return (
    <div className="ae-settings-panel" ref={panelRef} role="menu" aria-label="Settings">
      <OptionRow
        label="View"
        name="view"
        value={artOnly ? "art" : "full"}
        onChange={(_, value) => setArtOnly(value === "art")}
        options={[
          { value: "full", label: "Full site" },
          { value: "art", label: "Art only" },
        ]}
      />
      <OptionRow
        label="Graphics"
        name="graphics"
        value={settings.graphics}
        onChange={update}
        options={[
          { value: "auto", label: "Auto" },
          { value: "high", label: "High" },
          { value: "low", label: "Low" },
          { value: "off", label: "Off" },
        ]}
      />
      <OptionRow
        label="Frame rate"
        name="fps"
        value={settings.fps}
        onChange={update}
        options={[
          { value: "30", label: "30" },
          { value: "60", label: "60" },
        ]}
      />
      <OptionRow
        label="Film grain"
        name="grain"
        value={settings.grain}
        onChange={update}
        options={[
          { value: "on", label: "On" },
          { value: "off", label: "Off" },
        ]}
      />
      {extraRows}
    </div>
  );
};

// ---------- Icons (inline SVG, drawn in the nav text color) ----------

// A gear: 8 teeth around a solid ring with a hole for the axle. It turns on hover (see the CSS).
const GearIcon = () => (
  <svg className="ae-icon ae-gear-svg" viewBox="0 0 24 24" aria-hidden="true">
    {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
      <rect key={a} x="10.4" y="1.2" width="3.2" height="4.6" rx="0.7" transform={`rotate(${a} 12 12)`} />
    ))}
    <path fillRule="evenodd" d="M12 4.6a7.4 7.4 0 1 0 0.001 0Z M12 9.1a2.9 2.9 0 1 1 -0.001 0Z" />
  </svg>
);

// Points around the center (12, 12) for the sun's rays: angle in degrees, distance from center
const at = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [12 + Math.cos(a) * r, 12 + Math.sin(a) * r].map((v) => v.toFixed(2)).join(" ");
};
// Sol's rays, the old woodcut way: 8 straight spikes, with 8 wavy flames between them
const SPIKES = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => `M${at(d - 7, 6.6)} L${at(d, 11.4)} L${at(d + 7, 6.6)} Z`).join(" ");
const FLAMES = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5]
  .map((d) => `M${at(d, 6.8)} Q${at(d + 9, 8.3)} ${at(d, 9.2)} Q${at(d - 9, 10.1)} ${at(d, 11)}`)
  .join(" ");

// Sol: a sun with a face. Resting: eyes open, mouth calm. On hover he winks and smiles.
const SunIcon = () => (
  <svg className="ae-icon ae-sol" viewBox="0 0 24 24" aria-hidden="true">
    <path className="ae-sol-spikes" d={SPIKES} />
    <path className="ae-sol-flames" d={FLAMES} />
    <circle cx="12" cy="12" r="5.6" />
    {/* The face is carved into the disc in a dark line */}
    <g className="ae-face ae-face-rest">
      <circle cx="10" cy="11" r="0.75" /><circle cx="14" cy="11" r="0.75" />
      <path d="M10.6 14.3 q1.4 0.4 2.8 0" />
    </g>
    <g className="ae-face ae-face-hover">
      <circle cx="10" cy="11" r="0.75" /><path d="M13.1 11.1 q0.9 -0.8 1.8 0" />
      <path d="M10.1 13.6 q1.9 1.7 3.8 0" />
    </g>
  </svg>
);

// Luna: a crescent with a face on her body. Resting: asleep (eye shut). On hover her eye opens
// and she smiles.
const MoonIcon = () => (
  <svg className="ae-icon ae-luna" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M14 3 A9 9 0 1 0 14 21 A12 12 0 0 1 14 3 Z" />
    <g className="ae-face ae-face-rest">
      <path d="M6.6 10.6 q0.8 0.7 1.6 0" />
      <path d="M7 14.4 q0.7 0.35 1.4 0" />
    </g>
    <g className="ae-face ae-face-hover">
      <circle cx="7.4" cy="10.5" r="0.75" />
      <path d="M6.8 13.9 q0.9 1.1 1.9 0" />
    </g>
  </svg>
);

// The gear button plus its popover. Kept as one component so the nav only needs to
// mount <SettingsMenu extraRows={...} />, the open/close state lives here.
export const SettingsMenu = ({ extraRows }) => {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);

  return (
    <div className="ae-settings-anchor">
      <button
        type="button"
        ref={buttonRef}
        className="ae-button ae-button--small ae-nav-link ae-settings-gear"
        aria-label="Settings"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        <GearIcon />
      </button>
      {open && (
        <SettingsPanel
          onClose={() => setOpen(false)}
          buttonRef={buttonRef}
          extraRows={extraRows}
        />
      )}
    </div>
  );
};

export default SettingsMenu;

// Whether the scene currently reads as night, for the icon: an explicit day/night
// setting wins outright, Auto falls back to the visitor's own clock via isNight().
const currentlyNight = (settings) => {
  if (settings.timeOfDay === "night") return true;
  if (settings.timeOfDay === "day") return false;
  return isNight();
};

// The sun/moon button next to the gear. Clicking it sets an explicit day or night
// (never writes "auto" itself; use the Settings panel to go back to Auto). In Auto
// mode the icon still needs to track the real clock, so it re-checks isNight() once a
// minute while mounted, not just on "settings:change".
export const DayNightToggle = () => {
  const [settings, setSettings] = useState(() => readSettings());
  // A plain counter that only exists to wake this component up once a minute in Auto mode,
  // so currentlyNight() re-reads the clock. Kept separate from `settings` itself, which should
  // only ever change in response to a real "settings:change" event.
  const [, retick] = useState(0);

  useEffect(() => {
    const onChange = (event) => setSettings(event.detail);
    window.addEventListener("settings:change", onChange);
    const clockTick = setInterval(() => retick((n) => n + 1), 60000);
    return () => {
      window.removeEventListener("settings:change", onChange);
      clearInterval(clockTick);
    };
  }, []);

  const night = currentlyNight(settings);

  return (
    <button
      type="button"
      className="ae-button ae-button--small ae-nav-link ae-daynight-toggle"
      aria-pressed={night}
      aria-label={night ? "Switch to day" : "Switch to night"}
      title={night ? "Luna" : "Sol"}
      onClick={() => {
        // Flip to the other one. If that matches what the visitor's clock would show anyway,
        // go back to following the clock, so there is no separate "auto" setting to find.
        const want = night ? "day" : "night";
        const clock = isNight() ? "night" : "day";
        writeSettings({ timeOfDay: want === clock ? "auto" : want });
      }}
    >
      {night ? <MoonIcon /> : <SunIcon />}
    </button>
  );
};
