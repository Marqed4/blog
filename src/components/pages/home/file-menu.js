// The File menu in the home page's After Effects menu bar. File > Import adds or removes parts of
// the 3D world behind the page (trees, cars, people, the Chelsea district, the Sea Creature and the
// Kaiju Solid). Each one that is on also shows as a layer on the Timeline (flight-timeline.js).
// The choice is saved in the site settings (settings.layers) and world.js builds a part the
// first time it is imported, so the world starts light and grows as the visitor asks for more.
import { useEffect, useRef, useState } from "react";
import { WORLD_LAYERS, readSettings, writeSettings } from "../../layout/settings.js";

// Saved once the menu has been opened, so the File button stops pulsing for good
const SEEN_KEY = "file-menu-seen";
const loadSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
};

export default function FileMenu() {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(loadSeen);
  const [layers, setLayers] = useState(() => readSettings().layers);
  const boxRef = useRef(null);

  // Stay in step when the settings change somewhere else
  useEffect(() => {
    const onChange = (e) => setLayers((e.detail || readSettings()).layers);
    window.addEventListener("settings:change", onChange);
    return () => window.removeEventListener("settings:change", onChange);
  }, []);

  // Close on a click outside the menu or on Escape
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (id) => writeSettings({ layers: { ...layers, [id]: !layers[id] } });

  return (
    <div className="ae-file-menu" ref={boxRef}>
      <button
        type="button"
        // Pulses (the ae-call keyframes in text.css) until the visitor opens it the first time
        className={`ae-file-menu-button${open ? " is-open" : ""}${seen ? "" : " ae-file-menu-button--call"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="File > Import: add trees, cars, people, the Chelsea district, the Sea Creature or the Kaiju to the scene"
        onClick={() => {
          setOpen(!open);
          if (!seen) {
            setSeen(true);
            try {
              localStorage.setItem(SEEN_KEY, "1");
            } catch {
              // Not saved this visit (private browsing); it still stops pulsing until a reload
            }
          }
        }}
      >
        File
      </button>
      {open && (
        <div className="ae-file-menu-list" role="menu" aria-label="Import into the scene">
          <div className="ae-file-menu-heading">Import</div>
          {WORLD_LAYERS.map((layer) => (
            <button
              key={layer.id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={Boolean(layers[layer.id])}
              className="ae-file-menu-item"
              onClick={() => toggle(layer.id)}
            >
              <span className="ae-file-menu-check" aria-hidden="true">{layers[layer.id] ? "✓" : ""}</span>
              {layer.label}
            </button>
          ))}
          <div className="ae-file-menu-note">Fewer layers run smoother on phones.</div>
        </div>
      )}
    </div>
  );
}
