// A small "? Guide" pill fixed at the top left. Hover, keyboard focus or a tap opens a short
// list of directions for the site, plus a short description of the background's tour (kept in
// sync with world.js via the "world:tour-request"/"world:tour-info" events, not hard-coded;
// see buildTourText below for the fallback used when no event arrives). Escape or a tap
// outside closes it.
import { useEffect, useRef, useState } from "react";

// The directions. Edit the text here, one line per item.
const LINES = [
  "Top bar: Home, Projects, About and Resume.",
  "On Home, the strip under the title has HOME, RENDER QUEUE and LEETCODE.",
  "LEETCODE is a book. Press Code on a problem to read my solution.",
  "The Character panel on Home changes the site colors.",
  "The harbor behind the page is live. Scroll once and it starts flying a loop on its own. See the tour below.",
  "Click open water to make a fish jump.",
  "The gear in the top bar sets graphics, frame rate, camera motion, film grain, sound and music.",
  "The cassette at the bottom right plays music. Press its key to start.",
];

// Static fallback, used when world.js never answers "world:tour-request" (reduced
// motion, the world turned off in Settings, or it simply has not mounted yet).
const FALLBACK_TOUR_TEXT = "The background flies a loop over New York. It starts at the Statue of Liberty, " +
  "dives briefly under the harbor, crosses to the Battery, follows the Hudson past One World Trade to " +
  "Chelsea and Midtown, flies over Central Park, comes down the East River under the Manhattan and " +
  "Brooklyn Bridges, rises high over Brooklyn, and returns to Liberty. One loop takes about 6 minutes.";

// Turns a list of chapter names into one readable sentence, deduping repeats (a loop
// can revisit a name, "The harbor" for example) while keeping their first-seen order.
const describeChapters = (chapters) => {
  const seen = new Set();
  const unique = chapters.filter((name) => {
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  if (unique.length === 0) return null;
  if (unique.length === 1) return `The background flies a loop over New York, through ${unique[0]}.`;
  const last = unique[unique.length - 1];
  const rest = unique.slice(0, -1).join(", ");
  return `The background flies a loop over New York, passing ${rest} and ${last}.`;
};

const buildTourText = (info) => {
  const names = (info.chapters || []).map((c) => (typeof c === "string" ? c : c.name));
  const sentence = describeChapters(names);
  if (!sentence) return FALLBACK_TOUR_TEXT;
  const minutes = Math.round((info.loopSeconds || 0) / 60) || 1;
  return `${sentence} One loop takes about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
};

const Guide = () => {
  const [open, setOpen] = useState(false);
  const [tourText, setTourText] = useState(FALLBACK_TOUR_TEXT);
  const box = useRef(null);
  // Remembers if the last touch of the pill was a mouse, so a click does not undo the hover.
  // Any key press clears it, so Enter on the pill works again for keyboard users.
  const lastPointer = useRef("");

  // While open: ask world.js for its real tour chapters. If nothing answers in time
  // (reduced motion, the world off, not mounted), the static fallback copy stays put.
  useEffect(() => {
    if (!open) return undefined;
    let answered = false;
    const onInfo = (e) => {
      answered = true;
      setTourText(buildTourText(e.detail || {}));
    };
    window.addEventListener("world:tour-info", onInfo);
    window.dispatchEvent(new CustomEvent("world:tour-request"));
    const fallbackTimer = setTimeout(() => {
      if (!answered) setTourText(FALLBACK_TOUR_TEXT);
    }, 400);
    return () => {
      window.removeEventListener("world:tour-info", onInfo);
      clearTimeout(fallbackTimer);
    };
  }, [open]);

  // While open: Escape closes it, and so does a tap anywhere outside (phones have no hover)
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onOutside = (e) => {
      if (box.current && !box.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, [open]);

  // Mouse hover opens and closes it. Touch pointers are ignored here and use the click below.
  const hover = (isOpen) => (e) => {
    lastPointer.current = e.pointerType;
    if (e.pointerType === "mouse") setOpen(isOpen);
  };

  // Mouse: hover already opened it, so a click does nothing. Touch and keyboard: toggle.
  const click = () => {
    if (lastPointer.current === "mouse") return;
    setOpen(!open);
  };

  // Keyboard focus opens it. A tap also focuses the button, so only :focus-visible counts.
  const focus = (e) => {
    if (e.target.matches(":focus-visible")) setOpen(true);
  };

  // Tabbing out of the whole guide closes it
  const blur = (e) => {
    if (!box.current.contains(e.relatedTarget)) setOpen(false);
  };

  // The panel only renders while open. aria-describedby points the pill at it for screen readers.
  // The wrapper also has ae-site because the shared button styles only apply inside it.
  return (
    <div className="ae-site ae-guide" ref={box} onPointerEnter={hover(true)} onPointerLeave={hover(false)} onBlur={blur} onKeyDown={() => { lastPointer.current = ""; }}>
      <button
        type="button"
        className="ae-button ae-button--small ae-guide-pill"
        aria-expanded={open}
        aria-describedby={open ? "ae-guide-panel" : undefined}
        onClick={click}
        onFocus={focus}
      >
        ? Guide
      </button>
      {open && (
        <div className="ae-guide-panel" id="ae-guide-panel" role="tooltip">
          <ul className="ae-guide-list">
            {LINES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="ae-guide-tour">
            <h3 className="ae-guide-tour-heading">The tour</h3>
            <p>{tourText}</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default Guide;
