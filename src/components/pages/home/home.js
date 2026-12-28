// Home page: an After Effects style workspace with tabs (Home, Render Queue, LeetCode),
// floating project tiles, a theme color picker, and a contact form.
import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { subscribeNow } from "../../layout/nowplaying.js";
import { ProjectsArray } from "../projects.js";
import LeetCodeDex from "./leetcode.js";
import { applyThemeAnimated, loadTheme, resetTheme, saveTheme } from "../../../theme.js";
import { useFloatingBoxesGL } from "./floating-boxes-gl.js";
import FlightTimeline from "./flight-timeline.js";
import FileMenu from "./file-menu.js";
import { EFFECTS as Effects, ELEMENT_3D } from "./effects.js";

import Navbar from "../../layout/navbar.js";
import Footer from "../../layout/footer.jsx";

// Toolbar tools; each one switches the page cursor to the matching CSS cursor ("auto" = normal)
const CursorTools = [
  { icon: "↖", label: "Selection (normal cursor)", cursor: "auto" },
  { icon: "✋", label: "Hand cursor", cursor: "grab" },
  { icon: "⌕", label: "Zoom cursor", cursor: "zoom-in" },
  { icon: "♢", label: "Crosshair cursor", cursor: "crosshair" },
  { icon: "▣", label: "Cell cursor", cursor: "cell" },
];

const CURSOR_STORAGE_KEY = "home-cursor-tool";
const EFFECTS_STORAGE_KEY = "home-active-effects";

// Reads the saved effect names from localStorage, oldest-toggled-on first (the same order they
// were originally turned on), dropping anything that isn't a real button today (a name can
// change, like "FilmConvert Nitrate" did once already, and an old saved name would otherwise
// silently light up a button that no longer matches any effect).
const loadEffects = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(EFFECTS_STORAGE_KEY) || "[]");
    if (Array.isArray(saved)) return saved.filter((name) => Effects.includes(name));
  } catch {
    /* storage can be blocked or hold bad data; start with nothing on */
  }
  return [];
};

// Remembers which effects are on between visits, in the order they were turned on
const saveEffects = (names) => {
  try {
    localStorage.setItem(EFFECTS_STORAGE_KEY, JSON.stringify(names));
  } catch {
    /* noop */
  }
};


// Touch screens have no cursor, so the tools are shown but disabled there
const canChangeCursor = () => window.matchMedia("(hover: hover)").matches;

// Saved cursor from the last reload, or the normal cursor if none/invalid
const loadCursorTool = () => {
  try {
    const saved = sessionStorage.getItem(CURSOR_STORAGE_KEY);
    return CursorTools.some((tool) => tool.cursor === saved) ? saved : "auto";
  } catch {
    return "auto";
  }
};

// Saves the cursor, or clears it when called with null. Storage can be blocked, so failures are ignored.
const saveCursorTool = (cursor) => {
  try {
    if (cursor) sessionStorage.setItem(CURSOR_STORAGE_KEY, cursor);
    else sessionStorage.removeItem(CURSOR_STORAGE_KEY);
  } catch {
    // Choice just won't persist
  }
};

// One floating tile: its visual tilt/glow is now drawn by the shared WebGL canvas in
// floating-boxes-gl.js. This component only renders the real HTML text and link, so the
// tile is always readable, clickable and reachable by Tab, no matter what the canvas is doing.
const FloatingRectangle = ({ className, to, href, label }) => {
  // Pick the element: router Link for pages, plain <a> for the #contact anchor
  const TileLink = to ? Link : "a";
  const destination = to ? { to } : { href };

  return (
    <div className={`ae-floating-rectangle ${className}`}>
      <TileLink
        {...destination}
        className="ae-floating-rectangle-link"
        aria-label={to ? `Open ${label} project` : "Scroll to get in touch"}
      >
        <span className="ae-floating-rectangle-face">
          <strong>{label}</strong>
          <small>{to ? "OPEN ↗" : "CONTACT ↓"}</small>
        </span>
      </TileLink>
    </div>
  );
};

// Home page component
const Home = () => {
  // Holds the floating-tiles container, so the tilt loop can find the real tile elements
  // inside it. See floating-boxes-gl.js for what drives them.
  const floatingRectanglesRef = useRef(null);
  // Which tab is open: composition (Home), renderQueue or leetCode
  const [activePanel, setActivePanel] = useState("composition");
  // The tiles are rebuilt when the composition tab is reopened, so the tilt loop needs the
  // open tab to know when to pick up the new elements
  useFloatingBoxesGL(floatingRectanglesRef, activePanel);
  // Cursor chosen from the toolbar; "auto" is the normal cursor
  const [cursorTool, setCursorTool] = useState(loadCursorTool);
  const cursorToolsEnabled = canChangeCursor();
  // Keep the choice across reloads; leaving the home page clears it so the normal cursor is restored
  useEffect(() => {
    saveCursorTool(cursorTool);
  }, [cursorTool]);
  useEffect(() => () => saveCursorTool(null), []);
  // The tape's "View in editor" button sends the visitor here with the tab to open
  const route = useLocation();
  // The song the tape is playing, shown as an audio clip in the timeline
  const [song, setSong] = useState({ title: "", playing: false });
  useEffect(() => subscribeNow(setSong), []);
  useEffect(() => {
    if (route.state && route.state.tab) {
      setActivePanel(route.state.tab);
      window.scrollTo({ top: 0 });
    }
  }, [route.state]);
  // True while the message is being sent, which disables the button and shows "Sending…"
  const [isSending, setIsSending] = useState(false);
  // Result of the last send, which is "" before any send, then "sent" or "error". The note under the form shows it.
  const [sendResult, setSendResult] = useState("");
  // Current Stroke/Fill colors, starting from what was saved in localStorage
  const [theme, setTheme] = useState(loadTheme);

  // Stroke drives the purple accents, Fill drives the blue/teal accents (see theme.js).
  const handleThemeChange = (key) => (event) => {
    const next = { ...theme, [key]: event.target.value };
    setTheme(next);
    saveTheme(next);
    applyThemeAnimated(next);
  };

  // Reset: resetTheme clears storage, applies defaults and returns them for state
  const handleThemeReset = () => setTheme(resetTheme());

  // Which effects are currently toggled on, restored from localStorage (see loadEffects/
  // saveEffects above) and kept in sync with it on every toggle. Keyed by the exact name shown
  // on the button, dispatched to whatever listens for window "scene:fx" (Bobbert's World); the
  // scene only ever learns about an effect through that event, so a restored effect is re-fired
  // once on mount below, or the button would show pressed while the scene shows nothing.
  const [activeEffects, setActiveEffects] = useState(() => new Set(loadEffects()));
  const toggleEffect = (name) => () => {
    setActiveEffects((prev) => {
      const next = new Set(prev);
      const on = !next.has(name);
      if (on) next.add(name); else next.delete(name);
      window.dispatchEvent(new CustomEvent("scene:fx", { detail: { name, on } }));
      saveEffects([...next]);
      return next;
    });
  };

  // Tell the scene about every effect restored from localStorage, once, after mount (the
  // initial state above only sets React's state, it never reaches the "scene:fx" listener).
  useEffect(() => {
    activeEffects.forEach((name) => {
      window.dispatchEvent(new CustomEvent("scene:fx", { detail: { name, on: true } }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Set the browser tab title when the page loads
  useEffect(() => {
    document.title = "Marqed's Homepage";
  }, []);

  // The site is static and has no server, so the form sends the message to Web3Forms, which emails it to me.
  // The access key below is meant to be public. It only allows sending mail to my address, and the Web3Forms dashboard limits it to marqed.it.
  const handleContactSubmit = async (event) => {
    // Stops the browser from reloading the page when the form is submitted
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    // The botcheck field is hidden, so a visitor never fills it in. If it has text, a bot sent the form, so we skip sending and act as if it worked.
    if (formData.get("botcheck")) {
      form.reset();
      setSendResult("sent");
      return;
    }
    // Extra fields that Web3Forms needs, or uses to label the email I receive
    formData.append("access_key", "1b3eb193-5219-4dbf-b735-f6c66468da41");
    formData.append("subject", `Website message from ${formData.get("name")}`);
    formData.append("from_name", "marqed.it contact form");

    setSendResult("");
    setIsSending(true);
    try {
      const response = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: formData,
      });
      const result = await response.json();
      // Web3Forms reports success in the response body, so both the HTTP status and result.success are checked
      if (response.ok && result.success) {
        form.reset();
        setSendResult("sent");
      } else {
        setSendResult("error");
      }
    } catch {
      // The request failed before getting an answer, for example because the visitor is offline
      setSendResult("error");
    }
    setIsSending(false);
  };

  // Layout: navbar, then the workspace window (titlebar, tab buttons, left panel | stage | right panel,
  // flight timeline), then the contact form. The stage shows Home, LeetCode or the Render Queue depending on activePanel.
  return (
    <>
      <div className="home-container" data-cursor={cursorTool}>
        <Navbar />

        <main className="ae-workspace-shell">
          <div className="ae-window-titlebar">
            <span className="ae-window-filename">*.aep</span>
            <span className="ae-window-mode">Workspace: Portfolio</span>
            <div className="ae-window-controls" aria-hidden="true">
              <span className="ae-window-minimize" />
              <span className="ae-window-maximize" />
              <span className="ae-window-close">×</span>
            </div>
          </div>
          <div className="ae-workspace-menubar">
            {/* File is a real menu (File > Import adds parts of the 3D world); the rest is decoration */}
            <FileMenu />
            <span className="ae-workspace-menubar-rest" aria-hidden="true">
              Edit&nbsp;&nbsp; Composition&nbsp;&nbsp; Layer&nbsp;&nbsp; Effect&nbsp;&nbsp; Animation&nbsp;&nbsp; View&nbsp;&nbsp; Window&nbsp;&nbsp; Help
            </span>
          </div>
          <div className="ae-workspace-tools" role="toolbar" aria-label="Cursor tools">
            {CursorTools.map((tool, index) => (
              <Fragment key={tool.cursor}>
                {/* Separator between the navigation tools and the shape tools */}
                {index === 3 && <span className="ae-tool-separator" aria-hidden="true" />}
                <button
                  type="button"
                  className={cursorTool === tool.cursor ? "ae-tool-active" : ""}
                  aria-label={tool.label}
                  aria-pressed={cursorTool === tool.cursor}
                  title={cursorToolsEnabled ? tool.label : "Cursor tools need a mouse"}
                  disabled={!cursorToolsEnabled}
                  onClick={() => setCursorTool(tool.cursor)}
                >
                  {tool.icon}
                </button>
              </Fragment>
            ))}
            <span className="ae-tool-spacer" />
            <span>16:9&nbsp; | &nbsp;100%</span>
          </div>
          <div className="ae-panel-tabs" role="tablist" aria-label="Workspace panels">
            <span>PROJECT</span>
            <button
              type="button"
              id="composition-tab"
              className={`ae-panel-tab${activePanel === "composition" ? " ae-panel-tab-active" : ""}`}
              role="tab"
              aria-selected={activePanel === "composition"}
              aria-controls="composition-panel"
              onClick={() => setActivePanel("composition")}
            >
              HOME
            </button>
            <button
              type="button"
              id="render-queue-tab"
              className={`ae-panel-tab${activePanel === "renderQueue" ? " ae-panel-tab-active" : ""}`}
              role="tab"
              aria-selected={activePanel === "renderQueue"}
              aria-controls="render-queue-panel"
              onClick={() => setActivePanel("renderQueue")}
            >
              RENDER QUEUE
            </button>
            <button
              type="button"
              id="leetcode-tab"
              className={`ae-panel-tab${activePanel === "leetCode" ? " ae-panel-tab-active" : ""}`}
              role="tab"
              aria-selected={activePanel === "leetCode"}
              aria-controls="leetcode-panel"
              onClick={() => setActivePanel("leetCode")}
            >
              LEETCODE
            </button>
          </div>

          <div className="ae-workspace-main">
            <aside className="ae-project-panel" aria-label="Effect controls and project panel">
              <div className="ae-dock-tabs" aria-hidden="true">
                <span className="is-active">Effect Controls</span>
                <span>Project</span>
              </div>
              <div className="ae-inspector-header">Blog Composition</div>
              <ul className="ae-effect-list" aria-label="Effects">
                {Effects.map((effect) => (
                  <li key={effect}>
                    <button
                      type="button"
                      className={effect === ELEMENT_3D ? "ae-effect-toggle ae-effect-toggle--call" : "ae-effect-toggle"}
                      aria-pressed={activeEffects.has(effect)}
                      onClick={toggleEffect(effect)}
                    >
                      <span aria-hidden="true" className="ae-effect-marker">▸</span>
                      {effect}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="ae-project-header">Project</div>
              <ul className="ae-project-list">
                <li className="is-active">Marqed Portfolio</li>
                <li>PopularVote</li>
                <li>Calisigh</li>
                <li>Pets</li>
                <li>TimeRabbit</li>
              </ul>
            </aside>

            <div className="ae-stage-pane">
              {/* World is now mounted once at the app level (app.js) behind every
                  route; the stage itself stays see-through so it shows through here. */}
              {activePanel === "composition" ? (
                <>
                  <div
                    className="home-content"
                    id="composition-panel"
                    role="tabpanel"
                    aria-labelledby="composition-tab"
                  >
                    <section className="home-intro-card">
                      <p className="home-intro-label">Composition / Introduction</p>
                      <p className="home-intro-headline">Hi, I’m Zach; online, I go by Marqed.</p>
                      <p className="home-intro-body">
                        I’m a Brooklyn College senior finishing a B.S. in Information Systems and a B.S. in Business Management (Dec 2026), and an M.S. Computer Science student. I build full-stack apps and desktop tools. I’m interested in software and IT opportunities, and I share my technical and creative work here.
                      </p>
                    </section>

                  </div>
                  <div className="ae-floating-rectangles" ref={floatingRectanglesRef}>
                    <FloatingRectangle
                      className="ae-floating-rectangle--popularvote"
                      to="/PopularVote"
                      label="PopularVote"
                    />
                    <FloatingRectangle
                      className="ae-floating-rectangle--calisigh"
                      to="/Calisigh"
                      label="Calisigh"
                    />
                    <FloatingRectangle
                      className="ae-floating-rectangle--projects"
                      to="/Projects"
                      label="Projects"
                    />
                    <FloatingRectangle
                      className="ae-floating-rectangle--gallery"
                      to="/Gallery"
                      label="Pets"
                    />
                    <FloatingRectangle
                      className="ae-floating-rectangle--contact"
                      href="#contact"
                      label="Get in touch"
                    />
                  </div>
                </>
              ) : activePanel === "leetCode" ? (
                <LeetCodeDex />
              ) : (
                <section
                  className="ae-render-queue"
                  id="render-queue-panel"
                  role="tabpanel"
                  aria-labelledby="render-queue-tab"
                >
                  <div className="ae-render-queue-heading">
                    <div>
                      <p className="home-card-label">Render Queue</p>
                      <h1>Projects</h1>
                    </div>
                    <span>{ProjectsArray.length} items</span>
                  </div>
                  <div className="ae-render-queue-list">
                    {ProjectsArray.map((project) => (
                      <Link
                        key={project.id}
                        className="ae-render-queue-item"
                        to={`/${project.title.replace(/\s+/g, "")}`}
                      >
                        <span className="ae-render-queue-status" aria-hidden="true" />
                        <span className="ae-render-queue-copy">
                          <strong>{project.title}</strong>
                          <span>{project.description.split("\n")[0]}</span>
                        </span>
                        <span className="ae-render-queue-action">Open project ↗</span>
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <aside className="ae-inspector-panel" aria-label="Character panel">
              <div className="ae-dock-stack" aria-hidden="true">
                <div>Info</div>
                <div>Audio</div>
                <div>Effects &amp; Presets</div>
                <div>Libraries</div>
                <div>Align</div>
              </div>
              <div className="ae-inspector-header">Character</div>
              <div className="ae-character-controls" aria-hidden="true">
                <div className="ae-character-font">
                  <span>Franklin Gothic...</span>
                  <span>Regular</span>
                </div>
                <div className="ae-character-row">
                  <span>36 px</span>
                  <span>Auto</span>
                </div>
                <div className="ae-character-row">
                  <span>127%</span>
                  <span>135%</span>
                </div>
                <div className="ae-character-tools">
                  <span>B</span><span>I</span><span>U</span><span>All Caps</span>
                </div>
              </div>
              <div className="ae-character-controls ae-character-theme">
                <div className="ae-character-colors">
                  <label htmlFor="theme-fill">Fill</label>
                  <input
                    id="theme-fill"
                    type="color"
                    className="ae-character-swatch"
                    value={theme.fill}
                    onChange={handleThemeChange("fill")}
                    aria-label="Fill color, the secondary accent"
                    title="Fill: secondary accent color"
                  />
                  <label htmlFor="theme-stroke">Stroke</label>
                  <input
                    id="theme-stroke"
                    type="color"
                    className="ae-character-swatch"
                    value={theme.stroke}
                    onChange={handleThemeChange("stroke")}
                    aria-label="Stroke color, the main accent"
                    title="Stroke: main accent color"
                  />
                </div>
                <button type="button" className="ae-character-reset" onClick={handleThemeReset}>
                  Reset colors
                </button>
              </div>
            </aside>
          </div>

          {/* The Timeline follows the 3D camera's flight and can move it (see flight-timeline.js) */}
          <FlightTimeline song={song} effects={[...activeEffects].reverse()} onRemoveEffect={(name) => toggleEffect(name)()} />
        </main>
        <section className="ae-contact-section" id="contact" aria-labelledby="contact-title">
          <div className="ae-contact-cloud" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="ae-contact-copy">
            <p className="home-card-label">Output / Get in touch</p>
            <h2 id="contact-title">Let’s make something.</h2>
            <p>Send a note and it’ll land straight in my inbox.</p>
            <a href="mailto:zacherywfrancis@gmail.com">zacherywfrancis@gmail.com</a>
          </div>
          <form className="ae-contact-form" onSubmit={handleContactSubmit}>
            <label>
              Name
              <input name="name" autoComplete="name" required />
            </label>
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label className="ae-contact-message">
              Message
              <textarea name="message" rows="3" required />
            </label>
            {/* Spam trap that people and screen readers never see. Bots tend to fill in every field, and handleContactSubmit rejects any message where this one has text. */}
            <input type="text" name="botcheck" tabIndex="-1" autoComplete="off" aria-hidden="true" style={{ display: "none" }} />
            <button type="submit" className="ae-send-button" disabled={isSending}>
              <span>{isSending ? "Sending…" : "Send message"}</span>
            </button>
            <p className="ae-contact-note" aria-live="polite">
              {/* The note shows one of four messages, depending on whether a send is running and how the last one ended */}
              {isSending && "Sending your message…"}
              {!isSending && sendResult === "sent" && "Sent. Thanks, I'll get back to you soon."}
              {!isSending && sendResult === "error" && (
                <>
                  Could not send that. Try again, or email{" "}
                  <a href="mailto:zacherywfrancis@gmail.com">zacherywfrancis@gmail.com</a> directly.
                </>
              )}
              {!isSending && !sendResult && "Your message is emailed straight to me."}
            </p>
          </form>
        </section>
      </div>
      <Footer />
    </>
  );
};

export default Home;
