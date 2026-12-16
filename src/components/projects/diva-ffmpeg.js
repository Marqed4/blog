// DivaFFMPEG project page: title link, hero gif, feature sections (video, image, audio), then info boxes.
import { useEffect } from "react";
import Navbar from "../layout/navbar.js";
import Footer from "../layout/footer.jsx";
import "./diva-ffmpeg.css";

import Frontpage from "../../resources/art/projects/diva-ffmpeg/frontpage.gif";
import VideoTools from "../../resources/art/projects/diva-ffmpeg/video-tools.gif";
import ImageTools from "../../resources/art/projects/diva-ffmpeg/image-tools.gif";
import AudioTools from "../../resources/art/projects/diva-ffmpeg/audio-tools.gif";


// One entry per section: gif (null = text only), heading, tag prefix, bullet text. flip puts the gif on the right, inProgress shows a badge (unused right now).
const sections = [
  {
    gif: VideoTools,
    alt: "Video Processing",
    label: "Video Processing",
    tag: "vp",
    items: [
      "Video conversion - swap formats without memorizing codec incantations",
      "Video compression - real compress slider, live progress bar, no guessing",
      "Trim and merge - cut what you don't need, stitch together what you do",
      "Resolution and FPS presets - 360p to 4k, and 24fps to 120fps",
    ],
  },
  {
    gif: ImageTools,
    alt: "Image Processing",
    label: "Image Processing",
    tag: "ip",
    flip: true,
    items: [
      "Image conversion - change formats and pick the quality",
      "Resize and compress - shrink the pixels or the file size",
      "Crop and rotate - cut a rectangle, turn, mirror or flip",
      "Filters - effects like grayscale and invert",
    ],
  },
  {
    gif: AudioTools,
    alt: "Audio Processing",
    label: "Audio Processing",
    tag: "ap",
    items: [
      "Audio conversion - change formats and bitrate",
      "Extract and trim - pull sound out of a video, keep only the part you want",
      "Speed - slow down or speed up without changing the pitch",
      "Fade and volume - ease in and out, louder or quieter",
    ],
  },
];

const DivaFFMPEG = () => {
  // Runs once on mount to set the browser tab title
  useEffect(() => {
    document.title = "DivaFFMPEG";
  }, []);

  // Page layout: title, intro, hero gif, feature sections (no gif = text-only, inProgress = badge), info boxes, disclaimer
  return (
    <div className="diva-ffmpeg-container">
      <Navbar />

      <h1 className="workspace-page-title">
        <a
          href="https://github.com/Marqed4/DivaFFMPEG"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="workspace-page-title-text">DivaFFMPEG</span>
        </a>
      </h1>
      
      <p className="diva-ffmpeg-description">A terminal UI wrapper around ffmpeg, because typing flags is beneath her.</p>
      <p className="diva-ffmpeg-description">Convert, compress, trim, and merge your video. Point, select, done.</p>

      <img src={Frontpage} className="diva-ffmpeg-hero" alt="DivaFFMPEG front page" />

      <div className="diva-ffmpeg-views">
        {sections.map(({ gif, alt, label, tag, flip, inProgress, items }) => (
          <div
            key={tag}
            className={`diva-ffmpeg-view-section${flip ? " diva-ffmpeg-view-section--flip" : ""}${!gif ? " diva-ffmpeg-view-section--textonly" : ""}`}
          >
            {gif && <img src={gif} className="diva-ffmpeg-screenshot" alt={alt} />}
            <div className="diva-ffmpeg-view-docs">
              <p className="diva-ffmpeg-view-label">
                {label}
                {inProgress && <span className="diva-ffmpeg-progress-badge">In Progress</span>}
              </p>
              <ul className="diva-ffmpeg-view-list">
                {items.map((item, i) => {
                  // Splits "Bold part - rest" so the part before the first " - " can be bolded; no dash = plain text
                  const [bold, ...rest] = item.split(" - ");
                  return (
                    <li key={i}>
                      <span className="diva-ffmpeg-tag">{tag}.{i + 1}</span>
                      {rest.length ? (
                        <><strong>{bold}</strong>{" - "}{rest.join(" - ")}</>
                      ) : (
                        bold
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ))}
      </div>

      <div className="diva-ffmpeg-content">
        <div className="diva-ffmpeg-layout-overview">
          <h2 className="section-heading">Overview</h2>
          <p className="overview-body">
            <strong>DivaFFMPEG</strong> is a <strong>Rust</strong> terminal UI built on{" "}
            <strong>ratatui</strong> and <strong>crossterm</strong>, wrapping ffmpeg's CLI
            in a point-and-select interface.<br /><br />
            Pick a file, choose an operation, and DivaFFMPEG builds and runs the ffmpeg
            command for you, with live progress instead of raw log scroll.
          </p>
        </div>

        <div className="diva-ffmpeg-layout-features">
          <h2 className="section-heading">Features</h2>
          <p className="features-body">
            • <strong>Video conversion</strong> - swap formats without memorizing codec flags<br /><br />
            • <strong>Video compression</strong> - real compress slider with live progress bar<br /><br />
            • <strong>Trim and merge</strong> - cut what you don't need, stitch what you do<br /><br />
            • <strong>Resolution and FPS presets</strong> - 360p to 4k, 24fps to 120fps<br /><br />
            • <strong>Image tools</strong> - convert, resize, compress, crop, rotate, filter<br /><br />
            • <strong>Audio tools</strong> - convert, extract, trim, speed, fade, volume
          </p>
        </div>

        <div className="diva-ffmpeg-layout-architecture">
          <h2 className="section-heading">Architecture</h2>
          <p className="architecture-body">
            ratatui / crossterm<br />
            (Terminal UI)<br />
            ↓<br /><br />
            ansi-to-tui / lipgloss<br />
            (Styling)<br />
            ↓<br /><br />
            ffmpeg<br />
            (Media processing)
          </p>
        </div>
      </div>

      <p className="diva-ffmpeg-ethics">
        DivaFFMPEG takes zero liability for whatever you point it at. Your files, your choices.
      </p>

      <Footer />
    </div>
  );
};

export default DivaFFMPEG;
