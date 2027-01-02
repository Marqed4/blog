// The homepage Timeline panel, wired to the 3D camera flight behind the site.
// The world (lab/world.js) reports where the camera is ("world:tour", ten times a second) and the
// named stops along its loop ("world:tour-info"). This panel shows those stops as clips, moves the
// playhead with the camera, and counts the time like After Effects. Clicking or dragging on the
// ruler or the clips sends "world:seek", and the camera glides to that spot.
// Layers stack like an After Effects comp, top to bottom: the pink Camera layer (its keyframes
// are the stops), one adjustment layer per Effects button that is on (newest on top, and like in
// After Effects each one changes everything below it), one layer per File > Import that is on (the
// Kaiju Solid first, filled with the site gradient and carrying Element 3D), then the flight footage
// and the audio.
import { useEffect, useRef, useState } from "react";
import { WORLD_LAYERS, readSettings, writeSettings } from "../../layout/settings.js";

// Seconds as an After Effects timecode, hours:minutes:seconds:frames at 30 frames a second
const timecode = (s) => {
  const total = Math.max(0, s);
  const two = (n) => String(Math.floor(n)).padStart(2, "0");
  return `${two(total / 3600)}:${two((total / 60) % 60)}:${two(total % 60)}:${two((total % 1) * 30)}`;
};
// Short ruler labels like 0:45
const short = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const FlightTimeline = ({ song, effects = [], onRemoveEffect }) => {
  const [info, setInfo] = useState({ chapters: [], loopSeconds: 0 });
  const [now, setNow] = useState({ u: 0, seconds: 0 });
  const lane = useRef(null);
  const dragging = useRef(false);
  // The imported layers (File > Import), kept in step with the settings
  const [layers, setLayers] = useState(() => readSettings().layers);
  useEffect(() => {
    const onChange = (e) => setLayers((e.detail || readSettings()).layers);
    window.addEventListener("settings:change", onChange);
    return () => window.removeEventListener("settings:change", onChange);
  }, []);
  const removeLayer = (id) => writeSettings({ layers: { ...layers, [id]: false } });
  // The Kaiju Solid sits on top of the other imports, the rest keep the menu's order
  const imported = WORLD_LAYERS.filter((l) => layers[l.id]).sort((a, b) => (b.id === "kaiju") - (a.id === "kaiju"));

  // Listen to the world, and ask it for the stops (it may have started before this page)
  useEffect(() => {
    const onInfo = (e) => setInfo(e.detail);
    const onTour = (e) => setNow(e.detail);
    window.addEventListener("world:tour-info", onInfo);
    window.addEventListener("world:tour", onTour);
    window.dispatchEvent(new CustomEvent("world:tour-request"));
    return () => {
      window.removeEventListener("world:tour-info", onInfo);
      window.removeEventListener("world:tour", onTour);
    };
  }, []);

  // Turn a pointer position into a spot on the loop (0 to 1) and send the camera there
  const seekAt = (clientX) => {
    const r = lane.current.getBoundingClientRect();
    const u = Math.min(0.9999, Math.max(0, (clientX - r.left) / r.width));
    setNow((n) => ({ ...n, u }));
    window.dispatchEvent(new CustomEvent("world:seek", { detail: { u } }));
  };
  // Scrubbing works anywhere in the timeline body, over every layer row, the way the playhead
  // line looks like it should. Two things are left alone: clicks on a real control (the x that
  // removes a layer), and the layer-name column on the left, which is not part of the time area.
  const scrubTarget = (e) => {
    if (e.target.closest("button")) return false;
    const r = lane.current?.getBoundingClientRect();
    return !!r && e.clientX >= r.left;
  };
  const onBodyDown = (e) => {
    if (!scrubTarget(e)) return;
    dragging.current = true;
    // Touch keeps its normal behaviour so the page can still be scrolled with a finger on
    // the timeline; a tap still seeks, it just does not start a drag.
    if (e.pointerType !== "touch") e.currentTarget.setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  };
  const onDown = (e) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  };
  const onMove = (e) => { if (dragging.current) seekAt(e.clientX); };
  const onUp = () => { dragging.current = false; };
  // Keyboard: arrow keys step 2 percent, Home and End jump to the ends
  const onKey = (e) => {
    const step = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
    let u = null;
    if (step !== undefined) u = (now.u + step + 1) % 1;
    if (e.key === "Home") u = 0;
    if (e.key === "End") u = 0.98;
    if (u === null) return;
    e.preventDefault();
    setNow((n) => ({ ...n, u }));
    window.dispatchEvent(new CustomEvent("world:seek", { detail: { u } }));
  };

  const { chapters, loopSeconds } = info;
  const ticks = loopSeconds ? [0, 0.25, 0.5, 0.75, 1].map((f) => short(f * loopSeconds)) : ["0:00", "", "", "", ""];
  const current = [...chapters].reverse().find((c) => c.u <= now.u);

  return (
    <section className="ae-timeline" aria-label="Flight path timeline">
      <div className="ae-timeline-heading">
        <strong>Timeline</strong>
        <span>NYC_FLIGHT&nbsp; | &nbsp;{timecode(now.seconds)}{current ? ` | ${current.name}` : ""}</span>
      </div>
      <div
        className="ae-timeline-body"
        style={{ "--u": now.u }}
        onPointerDown={onBodyDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <div className="ae-timeline-ruler" aria-hidden="true">
          {ticks.map((t, i) => <span key={i}>{t}</span>)}
        </div>
        {/* Camera layer: pink like a camera label in After Effects, with a keyframe at each stop */}
        <div className="ae-timeline-track">
          <span className="ae-track-name ae-track-name--camera">CAMERA</span>
          <span className="ae-layer-bar ae-layer-bar--camera">
            <span className="ae-layer-bar-label">Camera 1</span>
            {chapters.map((c, i) => (
              <span key={c.name + i} className="ae-keyframe" style={{ left: `${c.u * 100}%` }} title={c.name} aria-hidden="true" />
            ))}
          </span>
        </div>
        {/* Adjustment layers: one per effect that is on. The x turns that effect off again. */}
        {effects.map((name) => (
          <div className="ae-timeline-track ae-timeline-track--adjust" key={name}>
            <span className="ae-track-name ae-track-name--adjust" title={`Adjustment layer: ${name}`}>{name}</span>
            <span className="ae-layer-bar ae-layer-bar--adjust">
              <span className="ae-layer-bar-label">Adjustment Layer &middot; {name}</span>
              {onRemoveEffect && (
                <button type="button" className="ae-layer-remove" aria-label={`Remove ${name}`} onClick={() => onRemoveEffect(name)}>
                  &times;
                </button>
              )}
            </span>
          </div>
        ))}
        {/* Imported layers: one per File > Import item that is on. The x removes it again. The
            Kaiju is a Solid (site gradient) with the Element 3D effect on it, like in After Effects. */}
        {imported.map((l) => {
          const solid = l.id === "kaiju";
          const name = solid ? "Kaiju Solid" : l.label;
          return (
            <div className={`ae-timeline-track ae-timeline-track--import${solid ? " ae-timeline-track--solid" : ""}`} key={l.id}>
              <span className="ae-track-name ae-track-name--import" title={solid ? "Solid layer with Element 3D" : `Imported layer: ${name}`}>{name}</span>
              <span className={`ae-layer-bar ${solid ? "ae-layer-bar--solid" : "ae-layer-bar--import"}`}>
                <span className="ae-layer-bar-label">
                  {solid ? <>Solid &middot; <span className="ae-layer-fx">fx</span> Element 3D</> : <>Footage &middot; {name}</>}
                </span>
                <button type="button" className="ae-layer-remove" aria-label={`Remove ${name}`} onClick={() => removeLayer(l.id)}>
                  &times;
                </button>
              </span>
            </div>
          );
        })}
        <div className="ae-timeline-track">
          <span className="ae-track-name">FLIGHT PATH</span>
          {/* The scrub lane: one clip per stop, sized by how long the camera spends there */}
          <div
            className="ae-flight-lane"
            ref={lane}
            role="slider"
            tabIndex={0}
            aria-label="Camera position along the flight"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(now.u * 100)}
            aria-valuetext={current ? current.name : undefined}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onKeyDown={onKey}
          >
            {chapters.map((c, i) => {
              const end = i + 1 < chapters.length ? chapters[i + 1].u : 1;
              return (
                <span
                  key={c.name + i}
                  className={`ae-flight-clip${current === c ? " is-current" : ""}`}
                  style={{ left: `${c.u * 100}%`, width: `${(end - c.u) * 100}%` }}
                  title={c.name}
                >
                  {c.name}
                </span>
              );
            })}
          </div>
        </div>
        <div className="ae-timeline-track">
          <span className="ae-track-name">AUDIO</span>
          <span className={`ae-track-clip ae-track-clip-audio${song.title ? " has-song" : ""}${song.playing ? " is-playing" : ""}`}>{song.title}</span>
        </div>
        {/* The playhead: a notch on the ruler and a thin line down through every layer */}
        <span className="ae-playhead" aria-hidden="true" />
      </div>
    </section>
  );
};

export default FlightTimeline;
