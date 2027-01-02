// Root of the site: moves the page content with the mouse (parallax) and maps each URL to its page component.
import { useEffect, useState } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import './components/pages/missing.css';
import NotFound from "./components/pages/missing.jsx";
import { isSmallScreen, prefersReducedMotion as getPrefersReducedMotion } from "./components/layout/settings.js";

import './app.css';

// <---- Landing Page ---->
import './components/layout/navbar.css';
import './components/layout/footer.css'
import './components/pages/home/body.css';
import './components/pages/home/text.css';


// <---- Landing Page ---->
import Home from "./components/pages/home/home.js";

// <---- Details Page ---->
import './components/pages/details.css';
import Details from "./components/pages/details.js";

// <---- Projects Page ---->
import './components/pages/projects.css';
import Projects from "./components/pages/projects.js";

// <---- Gallery Page ---->
import './components/pages/gallery.css';
import Gallery from "./components/pages/gallery.js";

// <---- Resume Page ---->
import './components/pages/resume.css';
import Resume from "./components/pages/resume.js";

// <---- Diva FFMPEG Page ---->
import './components/projects/diva-ffmpeg.css';
import DivaFFMPEG from "./components/projects/diva-ffmpeg.js";

// <---- Sudoku Proj Page ---->
import './components/projects/sudoku.css';
import Sudoku from "./components/projects/sudoku.js";

// <---- Custom Calendar Proj Page ---->
import './components/projects/calisigh.css';
import Calisigh from "./components/projects/calisigh.js";

// <---- PopularVote Proj Page ---->
import './components/projects/popular-vote.css';
import PopularVote from "./components/projects/popular-vote.js";

// <---- Time Rabbit Proj Page ---->
import './components/projects/time-rabbit.css';
import TimeRabbit from "./components/projects/time-rabbit.js";

// <---- This Website Proj Page ---->
import './components/projects/website.css';
import ThisWebsite from "./components/projects/website.js";

// <---- PopularVote Time Log Page (url-only, no nav link) ---->
import './components/capstone/timelog.css';
import PopularVoteTimeLog from "./components/capstone/timelog.js";

// <---- CISC 4900 PopularVote Page ---->
import './components/capstone/overview.css';
import CISC4900PopularVote from "./components/capstone/overview.js";

// <---- CISC 4900 PopularVote PowerPoint Page (url-only, no nav link) ---->
import './components/capstone/slides.css';
import CISC4900PowerPoint from "./components/capstone/slides.js";

import './components/layout/pages.css';

// <---- Guide ---->
import './components/layout/guide.css';
import Guide from "./components/layout/guide.js";

// <---- Music Tape ---->
import './components/layout/tape.css';
import Tape from "./components/layout/tape.js";
import { useMusic } from "./components/layout/tapevisible.js";

// <---- Animated background (replaced by the NYC World, site-wide, see below) ---->
import World from "./components/pages/lab/world.js";
import FilmGrain from "./components/layout/film-grain.js";
import { startArtView } from "./components/layout/art-view.js";



// Why internal links use react-router's <Link> and not <a href>:
// A plain <a href="/Projects"> makes the browser load a brand new document. That
// re-downloads and re-parses the JS bundle, remounts <App>, and restarts the
// parallax springs below, so every click flashes and
// resets the page. <Link to="/Projects"> only swaps the route on the client, so
// <App> stays mounted the whole visit.
// Links that leave the site (other domains, mailto:) stay as <a>, because they
// have to leave the app.
//
// Side effect of client side navigation: the browser no longer jumps to the top on
// its own, so a page opened from a scrolled position would start mid-page.
// ScrollToTop puts that back by scrolling to the top on every route change.
// Scrolls to the top whenever the route changes (see note above)
const ScrollToTop = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
};

// App: parallax content + route table
const App = () => {
  // The Music button in the navbar turns the tape on or off
  const musicOn = useMusic();
  // Mouse position as -0.5..0.5 from the screen center (updated in the mousemove effect)
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  // Whether the user asked their OS for less motion; read once on first render
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && getPrefersReducedMotion()
  );
  // Springs smooth the raw mouse values; reduced motion uses softer settings
  const springConfig = { stiffness: prefersReducedMotion ? 18 : 40, damping: prefersReducedMotion ? 28 : 20, mass: 0.5 };
  const x = useSpring(rawX, springConfig);
  const y = useSpring(rawY, springConfig);

  // Parallax: content moves 50px opposite the mouse; it stays still for reduced motion
  const contentX = useTransform(x, (v) => prefersReducedMotion ? 0 : v * -50);
  const contentY = useTransform(y, (v) => prefersReducedMotion ? 0 : v * -50);

  // The "Art only" view (settings cog): restore it for this visit and wire up Escape
  useEffect(() => { startArtView(); }, []);

  // Keeps prefersReducedMotion in sync if the user changes the OS setting while the site is open
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handlePreferenceChange = () => setPrefersReducedMotion(mediaQuery.matches);

    handlePreferenceChange();
    mediaQuery.addEventListener?.('change', handlePreferenceChange);
    return () => mediaQuery.removeEventListener?.('change', handlePreferenceChange);
  }, []);

  // Tracks the mouse across the whole window and feeds it to the springs
  useEffect(() => {
    const handleMouseMove = (e) => {
      // No parallax on phones and narrow windows: the 50px shift pushed the After Effects
      // workspace off the left edge of the screen, and a phone's tap also counts as a mouse move
      if (prefersReducedMotion || isSmallScreen()) {
        rawX.set(0);
        rawY.set(0);
        return;
      }
      rawX.set(e.clientX / window.innerWidth - 0.5);
      rawY.set(e.clientY / window.innerHeight - 0.5);
    };

    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, [prefersReducedMotion, rawX, rawY]);

  // The content wrapper that holds the route table (path -> page, "*" = 404).
  return (
    <>
      <ScrollToTop />
      <World />
      <FilmGrain />
      <motion.div className="ae-site" style={{ x: contentX, y: contentY }}>
        <Routes>
          <Route path="/" element={<Home/>} />
          <Route path="/Details" element={<Details/>} />
          <Route path="/Resume" element={<Resume/>} />
          <Route path="/Projects" element={<Projects/>} />
          <Route path="/Gallery" element={<Gallery/>} />
          <Route path="/TimeRabbit" element={<TimeRabbit/>} />
          <Route path="/Calisigh" element={<Calisigh/>} />
          <Route path="/PopularVote" element={<PopularVote/>} />
          <Route path="/Sudoku" element={<Sudoku/>} />
          <Route path="/DivaFFMPEG" element={<DivaFFMPEG/>} />
          <Route path="/CISC-4900-PopularVote-TimeLog" element={<PopularVoteTimeLog/>} />
          <Route path="/CISC-4900-PopularVote-PowerPointPresentation" element={<CISC4900PowerPoint/>} />
          <Route path="/CISC-4900-PopularVote" element={<CISC4900PopularVote/>} />
          <Route path="/ThisWebsite" element={<ThisWebsite/>} />
          <Route path="*" element={<NotFound/>} />
        </Routes>
      </motion.div>
      <Guide />
      {musicOn && <Tape />}
    </>
  );
};

export default App;