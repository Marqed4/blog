// This Website project page: a page about the site itself, links out, stack, how it was built, data and APIs, fun facts.
import { useEffect } from "react";
import Navbar from "../layout/navbar.js";
import Footer from "../layout/footer.jsx";
import "./website.css";

// Other sites the owner built, each with a live link and a repo link. Checked against ProjectsArray and app.js.
const otherSites = [
  { name: "Calisigh", repository: "https://github.com/Marqed4/Calisigh" },
  { name: "PopularVote", link: "https://popularvote.marqed.it", repository: "https://github.com/Marqed4/PopularVote" },
  { name: "CISC-4900-PopularVote", repository: "https://github.com/Marqed4/CISC-4900-PopularVote" },
  { name: "Diva FFMPEG", repository: "https://github.com/Marqed4/DivaFFMPEG" },
  { name: "Sudoku", link: "https://sudoku.marqed.it", repository: "https://github.com/Marqed4/Sudoku" },
  { name: "TimeRabbit", repository: "https://github.com/Marqed4/TimeRabbit" },
];

const ThisWebsite = () => {
  // Runs once on mount to set the browser tab title
  useEffect(() => {
    document.title = "This Website";
  }, []);

  // Layout: title, intro, then four info boxes (links, stack, APIs, fun facts)
  return (
    <div className="website-container">
      <Navbar />

      <h1 className="workspace-page-title">
        <a
          href="https://github.com/Marqed4/blog"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="workspace-page-title-text">This Website</span>
        </a>
      </h1>

      <p className="website-description">The site you are on right now is also a project.</p>
      <p className="website-description">
        A React single page app that runs on top of a live 3D New York harbor, built from the
        city's real building data, with an interface sound engine, a working music tape, and a
        page of solved LeetCode problems.
      </p>

      <div className="website-content">
        <div className="website-layout-links">
          <h2 className="section-heading">Other Sites &amp; Repos</h2>
          <ul className="website-links-list">
            {otherSites.map((site) => (
              <li key={site.name}>
                <span className="website-links-name">{site.name}</span>
                {site.link && (
                  <a href={site.link} target="_blank" rel="noopener noreferrer">Live</a>
                )}
                {site.repository && (
                  <a href={site.repository} target="_blank" rel="noopener noreferrer">Source</a>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="website-layout-stack">
          <h2 className="section-heading">Stack &amp; How It Is Built</h2>
          <p className="stack-body">
            <strong>React 19</strong> with <strong>react-router-dom 7</strong> for the page
            routes, <strong>framer-motion</strong> for the parallax and the fade-in reveals,
            and <strong>Create React App</strong> (react-scripts 5) for the build.<br /><br />
            The background is a <strong>three.js</strong> scene with hand-written shaders for the
            sky, water and buildings. About 89,000 real building footprints are turned into 3D in a
            <strong> Web Worker</strong>, so the page never freezes while they load, and all 1.08
            million of the city's footprints are painted onto the ground map, so the high views
            still show the whole street grid. The Statue of
            Liberty was modeled in <strong>Blender</strong>; the Brooklyn Bridge, boats and cars are
            built in code.<br /><br />
            No CSS framework, every page has its own plain CSS file. Deployed with{" "}
            <strong>gh-pages</strong> to GitHub Pages, live at{" "}
            <a href="https://marqed.it" target="_blank" rel="noopener noreferrer">marqed.it</a>.<br /><br />
            Body text and the music tape label are set in <strong>Iosevka Etoile</strong>, and code
            blocks use <strong>Iosevka</strong>.
          </p>
        </div>

        <div className="website-layout-apis">
          <h2 className="section-heading">Data &amp; APIs It Uses</h2>
          <p className="apis-body">
            • <strong>NYC Open Data</strong>: building footprints and roof heights, and the borough
            shorelines, for the 3D city (Map data: NYC Open Data, modified)<br /><br />
            • <strong>YouTube IFrame API</strong>: embeds and controls the YouTube player in the music tape<br /><br />
            • <strong>SoundCloud Widget API</strong>: same job for SoundCloud tracks in the tape<br /><br />
            • <strong>Web3Forms</strong>: sends the contact form on the home page without a backend<br /><br />
            • <strong>YouTube thumbnails</strong> (i.ytimg.com): track art pulled straight from the video id
          </p>
        </div>

        <div className="website-layout-facts">
          <h2 className="section-heading">Fun Facts</h2>
          <p className="facts-body">
            • The home page is styled like an After Effects workspace, panels and all<br /><br />
            • The music tape has a shuffle roll animation and a playlist of over 60 tracks<br /><br />
            • Click and scroll both have sound: the scroll sound is a mechanical ratchet cut from
            a real recording, faster while scrolling, slowing down and fading out when it stops<br /><br />
            • The LeetCode page holds 190 solved problems, each with its own write-up<br /><br />
            • The sky follows your own clock: sunrise, day, sunset, dusk and night with stars and lit
            windows, or pick day or night with the sun and moon button<br /><br />
            • The camera never stops: it flies a loop past the Statue of Liberty, up the Hudson, over
            Midtown and under the Brooklyn Bridge, with ferries, ships and car traffic on the way<br /><br />
            • Click open water and a big fish jumps out. Watch the camera when it dives under the
            harbor<br /><br />
            • The settings gear has graphics quality, frame rate, camera motion, film grain, sound
            and music, and slow computers drop to a lighter version on their own
          </p>
        </div>
      </div>
      <Footer />
    </div>
  );
};

export default ThisWebsite;
