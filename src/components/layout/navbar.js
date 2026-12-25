// Top navigation bar shown on every page: link buttons on desktop, a hamburger menu on small screens.
import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { glideTo } from "./glide.js";
import { sfxOn, setSfx } from "./sounds.js";
import { useMusic, setMusic } from "./tapevisible.js";
import { SettingsMenu, DayNightToggle } from "./settings-menu.js";

// The site colors are picked in the Character panel on Home (see theme.js).

const Navbar = () => {
  const navigate = useNavigate();
  // Tracks whether the mobile dropdown menu is open
  const [menuOpen, setMenuOpen] = useState(false);
  // Scroll and click sounds on or off (saved by sounds.js)
  const [fx, setFx] = useState(sfxOn());
  // The music tape on or off (saved by tapevisible.js)
  const music = useMusic();

  // Builds the 4 page links. Called twice (toolbar + mobile menu) so the list only lives in one place.
  const renderLinks = (isMobile = false) => {
    // Only the mobile links close the menu on click; desktop links have no menu to close
    const closeMenu = isMobile ? () => setMenuOpen(false) : undefined;
    // NavLink tells us isActive, so the current page's button gets the "is-active" highlight
    const linkClass = ({ isActive }) =>
      `ae-button ae-button--small ae-nav-link${isActive ? " is-active" : ""}`;

    return (
      <>
        <NavLink to="/" end className={linkClass} onClick={(e) => { glideTo(navigate, "/")(e); closeMenu?.(); }}>
          Home
        </NavLink>
        <NavLink to="/Projects" className={linkClass} onClick={(e) => { glideTo(navigate, "/Projects")(e); closeMenu?.(); }}>
          Projects
        </NavLink>
        <NavLink to="/Details" className={linkClass} onClick={(e) => { glideTo(navigate, "/Details")(e); closeMenu?.(); }}>
          About
        </NavLink>
        <NavLink to="/Resume" className={linkClass} onClick={(e) => { glideTo(navigate, "/Resume")(e); closeMenu?.(); }}>
          Resume
        </NavLink>
      </>
    );
  };

  // Layout: link row, then the hamburger button.
  // The mobile menu shows only while menuOpen.
  // "end" keeps Home from always matching.
  return (
    <nav className="ae-top-nav" aria-label="Main navigation">
      <div className="ae-nav-window">
        <div className="ae-nav-toolbar">{renderLinks()}</div>

        <div className="ae-nav-actions">
          <DayNightToggle />
          <SettingsMenu
            extraRows={
              <>
                {/* Sound and Music: On and Off buttons, the same as every other row */}
                <div className="ae-settings-row" role="group" aria-label="Scroll and click sounds">
                  <span className="ae-settings-row-label">Sound</span>
                  <div className="ae-settings-row-options">
                    <button type="button" aria-pressed={fx} className={`ae-settings-option${fx ? " is-selected" : ""}`} onClick={() => { setSfx(true); setFx(true); }}>On</button>
                    <button type="button" aria-pressed={!fx} className={`ae-settings-option${!fx ? " is-selected" : ""}`} onClick={() => { setSfx(false); setFx(false); }}>Off</button>
                  </div>
                </div>
                <div className="ae-settings-row" role="group" aria-label="Music tape">
                  <span className="ae-settings-row-label">Music</span>
                  <div className="ae-settings-row-options">
                    <button type="button" aria-pressed={music} className={`ae-settings-option${music ? " is-selected" : ""}`} onClick={() => setMusic(true)}>On</button>
                    <button type="button" aria-pressed={!music} className={`ae-settings-option${!music ? " is-selected" : ""}`} onClick={() => setMusic(false)}>Off</button>
                  </div>
                </div>
              </>
            }
          />
          <button
            type="button"
            className="ae-button ae-button--small ae-menu-toggle"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-expanded={menuOpen}
            aria-controls="ae-mobile-menu"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            {menuOpen ? "×" : "☰"}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div className="ae-mobile-menu" id="ae-mobile-menu">
          {renderLinks(true)}
        </div>
      )}
    </nav>
  );
};

export default Navbar;
