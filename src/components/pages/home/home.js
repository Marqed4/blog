// Home page: an After Effects style workspace with tabs (Home, Render Queue, LeetCode),
// floating project tiles, a theme color picker, and a contact form.
import { Fragment, useEffect, useRef, useState } from "react";
import { motion, useSpring } from "framer-motion";
import { Link, useLocation } from "react-router-dom";
import { subscribeNow } from "../../layout/nowplaying.js";
import { ProjectsArray } from "../projects.js";
import LeetCodeDex from "./leetcode.js";
import { applyTheme, loadTheme, resetTheme, saveTheme } from "../../../theme.js";

import HomeBanner from "../../../resources/art/background-project/gradients/orange-glob-marble.gif";
import Navbar from "../../layout/navbar.js";
import Footer from "../../layout/footer.jsx";

// Fake effect names shown in the left panel (decorative)
const Effects = [
  "Twixtor",
  "RSMB",
  "Element 3D",
  "FilConvert Nitrate",
  "Glow",
  "Shine",
  "Transform",
  "S_ClampChroma",
  "Mocha AE",
  "Add Grain",
];

// Toolbar tools; each one switches the page cursor to the matching CSS cursor ("auto" = normal)
const CursorTools = [
  { icon: "↖", label: "Selection (normal cursor)", cursor: "auto" },
  { icon: "✋", label: "Hand cursor", cursor: "grab" },
  { icon: "⌕", label: "Zoom cursor", cursor: "zoom-in" },
  { icon: "♢", label: "Crosshair cursor", cursor: "crosshair" },
  { icon: "▣", label: "Cell cursor", cursor: "cell" },
];

const CURSOR_STORAGE_KEY = "home-cursor-tool";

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

// One floating tile that drifts toward/away from the mouse. Internal pages use `to` (router Link), the contact tile uses `href`.
const FloatingRectangle = ({ className, to, href, label }) => {
  const rectangleRef = useRef(null);
  // Springs make the tile ease to its target instead of snapping. A lower stiffness and a higher damping make it settle slower, with less bounce.
  const springConfig = { stiffness: 110, damping: 24, mass: 0.6 };
  const x = useSpring(0, springConfig);
  const y = useSpring(0, springConfig);
  const rotateX = useSpring(0, springConfig);
  const rotateY = useSpring(0, springConfig);
  const scale = useSpring(1, springConfig);
  // Pick the element: router Link for pages, plain <a> for the #contact anchor
  const TileLink = to ? Link : "a";
  const destination = to ? { to } : { href };

  // Listens to the mouse on the whole window so the tile reacts when the cursor gets near
  useEffect(() => {
    const handleMouseMove = (event) => {
      const rectangle = rectangleRef.current;
      if (!rectangle) return;

      const bounds = rectangle.getBoundingClientRect();
      const offsetX = bounds.left + bounds.width / 2 - event.clientX;
      const offsetY = bounds.top + bounds.height / 2 - event.clientY;
      const distance = Math.hypot(offsetX, offsetY);
      // Tile only reacts within 280px of the cursor
      const range = 280;

      // Too far away (or reduced motion): settle back to rest
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || distance >= range) {
        x.set(0);
        y.set(0);
        rotateX.set(0);
        rotateY.set(0);
        scale.set(1);
        return;
      }

      // proximity: 0 at the edge of the range, 1 when the cursor is on the tile
      const proximity = 1 - distance / range;
      // Unit direction away from the cursor (|| 1 avoids dividing by zero)
      const directionX = offsetX / (distance || 1);
      const directionY = offsetY / (distance || 1);

      // Push away from the cursor, tilt in 3D and grow slightly, all scaled by how close the cursor is.
      // These amounts are half of the original ones (30px push, 18 degree tilt, 6% growth) to keep the movement gentle.
      x.set(directionX * 15 * proximity);
      y.set(directionY * 15 * proximity);
      rotateX.set(-directionY * 9 * proximity);
      rotateY.set(directionX * 9 * proximity);
      scale.set(1 + 0.03 * proximity);
    };

    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, [rotateX, rotateY, scale, x, y]);

  return (
    <motion.div
      ref={rectangleRef}
      className={`ae-floating-rectangle ${className}`}
      style={{ x, y, rotateX, rotateY, scale }}
    >
      <TileLink
        {...destination}
        className="ae-floating-rectangle-link"
        aria-label={to ? `Open ${label} project` : "Scroll to get in touch"}
      >
        <span className="ae-floating-rectangle-face">
          <strong>{label}</strong>
          <small>{to ? "OPEN PROJECT ↗" : "SCROLL TO CONTACT ↓"}</small>
        </span>
      </TileLink>
    </motion.div>
  );
};

// Home page component
const Home = () => {
  // Which tab is open: composition (Home), renderQueue or leetCode
  const [activePanel, setActivePanel] = useState("composition");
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
  // True briefly after submit so the paper plane animation plays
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
    applyTheme(next);
  };

  // Reset: resetTheme clears storage, applies defaults and returns them for state
  const handleThemeReset = () => setTheme(resetTheme());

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
    // The paper plane animation runs for at least 1.6 seconds, even when the request finishes sooner
    const minimumWait = new Promise((resolve) => window.setTimeout(resolve, 1600));
    try {
      const response = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: formData,
      });
      const result = await response.json();
      await minimumWait;
      // Web3Forms reports success in the response body, so both the HTTP status and result.success are checked
      if (response.ok && result.success) {
        form.reset();
        setSendResult("sent");
      } else {
        setSendResult("error");
      }
    } catch {
      // The request failed before getting an answer, for example because the visitor is offline
      await minimumWait;
      setSendResult("error");
    }
    setIsSending(false);
  };

  // Layout: navbar, then the workspace window (titlebar, tab buttons, left panel | stage | right panel,
  // timeline), then the contact form. The stage shows Home, LeetCode or the Render Queue depending on activePanel.
  return (
    <>
      <div className="home-container" data-cursor={cursorTool}>
        <Navbar />
        <img src={HomeBanner} alt="" className="home-banner-bg" />
        <div className="home-banner-mirror-top" aria-hidden="true">
          <img src={HomeBanner} alt="" />
        </div>
        <div className="home-banner-mirror-right" aria-hidden="true">
          <img src={HomeBanner} alt="" />
        </div>
        <div className="home-banner-mirror-corner" aria-hidden="true">
          <img src={HomeBanner} alt="" />
        </div>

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
          <div className="ae-workspace-menubar" aria-hidden="true">
            File&nbsp;&nbsp; Edit&nbsp;&nbsp; Composition&nbsp;&nbsp; Layer&nbsp;&nbsp; Effect&nbsp;&nbsp; Animation&nbsp;&nbsp; View&nbsp;&nbsp; Window&nbsp;&nbsp; Help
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
            <span>16:9&nbsp; · &nbsp;100%</span>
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
                    <span aria-hidden="true">▸</span>
                    {effect}
                  </li>
                ))}
              </ul>
              <div className="ae-project-header">Project</div>
              <ul className="ae-project-list">
                <li className="is-active">Marqed Portfolio</li>
                <li>PopularVote</li>
                <li>Calisigh</li>
                <li>Gallery</li>
                <li>TimeRabbit</li>
              </ul>
            </aside>

            <div className="ae-stage-pane">
              {activePanel === "composition" ? (
                <>
                  <div
                    className="home-content"
                    id="composition-panel"
                    role="tabpanel"
                    aria-labelledby="composition-tab"
                  >
                    <section className="home-card home-intro-card">
                      <p className="home-card-label">Composition / Introduction</p>
                      <p>
                        Hi, I’m Zach; online, I go by Marqed.<br /><br />
                        I’m a Brooklyn College senior finishing a B.S. in Information Systems (Dec 2026), with an M.S. in Computer Science to follow. I build full-stack apps and desktop tools. I’m interested in software and IT opportunities, and I share my technical and creative work here.
                      </p>
                    </section>

                  </div>
                  <div className="ae-floating-rectangles">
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
                      label="Gallery"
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

          <section className="ae-timeline" aria-label="Decorative composition timeline">
            <div className="ae-timeline-heading">
              <strong>Timeline</strong>
              <span>HOME_COMP&nbsp; · &nbsp;00:00:12:18</span>
            </div>
            <div className="ae-timeline-ruler" aria-hidden="true">
              <span>0s</span><span>3s</span><span>6s</span><span>9s</span><span>12s</span>
            </div>
            <div className="ae-timeline-track" aria-hidden="true">
              <span className="ae-track-name">INTRO / TYPE</span>
              <span className="ae-track-clip ae-track-clip-intro" />
            </div>
            <div className="ae-timeline-track" aria-hidden="true">
              <span className="ae-track-name">PROJECTS</span>
              <span className="ae-track-clip ae-track-clip-projects" />
            </div>
            <div className="ae-timeline-track" aria-hidden="true">
              <span className="ae-track-name">CONTACT</span>
              <span className="ae-track-clip ae-track-clip-contact" />
            </div>
            <div className="ae-timeline-track">
              <span className="ae-track-name">AUDIO</span>
              <span className={`ae-track-clip ae-track-clip-audio${song.title ? " has-song" : ""}${song.playing ? " is-playing" : ""}`}>{song.title}</span>
            </div>
          </section>
        </main>
        <section className={`ae-contact-section${isSending ? " is-sending" : ""}`} id="contact" aria-labelledby="contact-title">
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
              <svg className="ae-paper-plane" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M22 2 11 13" />
                <path d="m22 2-7 20-4-9-9-4Z" />
              </svg>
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
