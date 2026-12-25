// Calisigh project page: title link, app control docs, annotated screenshots, then Overview/Features/Architecture boxes.
import { useEffect } from "react";
import Navbar from "../layout/navbar.js"
import Footer from "../layout/footer.jsx";

import MonthsView from "../../resources/art/projects/calisigh/months-view.png"
import YearsView from "../../resources/art/projects/calisigh/years-view.png"
import ChatView from "../../resources/art/projects/calisigh/chat-view.png"
import AddAlarmView from "../../resources/art/projects/calisigh/add-alarm-view.png"
import EditAlarmView from "../../resources/art/projects/calisigh/edit-alarm-view.png"
import EditDuplicateAlarmView from "../../resources/art/projects/calisigh/duplicate-date-selection.png"
import EventView from "../../resources/art/projects/calisigh/event-view.png"

// One entry per screenshot block: image(s), alt text, heading, tag prefix, bullet text. flip=true puts the image on the right.
const sections = [
  {
    img: MonthsView,
    alt: "Month View",
    label: "Month View",
    tag: "mv",
    items: [
      "mv.1 * Month & Year 🗓️ displayed at the top of the calendar grid",
      "mv.2 * Column day headers → the week starts on Sunday or Monday (a setting)",
      "mv.3 * Event chip → shows the event's time and title, colored by its preset",
      "mv.4 * Day cell → contains the day number and that day's events",
      "mv.4.1 * Current day is highlighted",
      "mv.5 * Today button → jumps back to the current month",
      "mv.6 * Search → finds events and highlights the matching days",
      "mv.7 * View switch → Month, Week or Year",
      "mv.8 * Upcoming → the next events on the calendar",
      "mv.9 * Bookmarks → pinned events, ✕ removes the bookmark",
      "mv.10 * Chat sees → picks which dates the AI assistant can read",
    ],
  },
  {
    img: AddAlarmView,
    alt: "Add Alarm View",
    label: "Add Alarm View",
    tag: "av",
    flip: true,
    items: [
      "av.1 * Date label → the day the alarm is being added to",
      "av.2 * Title field → text input for the alarm's title",
      "av.3 * Description field → optional notes",
      "av.4 * Time field → the clock icon opens a time picker",
      "av.5 * Preset row → applies a preset's color and starting text",
      "av.6 * Bookmark checkbox → pins the event to the sidebar",
      "av.7 * Add picture → attaches an image shown in the day cell",
      "av.8 * Repeat → No repeat, Weekly or Yearly",
      "av.9 * Save button → saves the alarm and closes the view",
      "av.10 * Cancel button → discards changes and closes the view",
    ],
  },
  {
    imgs: [EditAlarmView, EditDuplicateAlarmView],
    alt: "Edit Alarm View",
    label: "Edit Alarm View",
    tag: "ev",
    items: [
      "ev.1 * Date label → the date of the alarm being edited",
      "ev.2 * Title field → pre-filled with the alarm's current title",
      "ev.3 * Description field → pre-filled with the alarm's current notes",
      "ev.4 * Time field → pre-filled with the alarm's current time",
      "ev.5 * Preset row → the event's preset is highlighted",
      "ev.6 * Bookmark checkbox → pins or unpins the event",
      "ev.7 * Add picture → attaches an image shown in the day cell",
      "ev.8 * Save button → saves all edits and closes the view",
      "ev.9 * Repeat button → opens the Repeat Until section",
      "ev.10 * Delete button → removes the alarm and closes the view",
      "ev.11 * Cancel button → discards all changes and closes the view",
      "ev.12 * Weekly → repeat the alarm every week",
      "ev.13 * Yearly → repeat the alarm every year",
      "ev.14 * End date field → the last day the repeat runs",
      "ev.15 * Confirm button → confirms the repeat and collapses the section",
      "ev.16 * Cancel (repeat) button → discards the repeat and collapses the section",
    ],
  },
  {
    img: YearsView,
    alt: "Year View",
    label: "Year View",
    tag: "yv",
    flip: true,
    items: [
      "yv.1 * Year 🗓️ displayed at the top of the calendar",
      "yv.2 * Month card → click it to open that month",
      "yv.3 * Dot → marks a day with events",
      "yv.4 * Current day is highlighted",
      "yv.5 * View switch → Year is selected",
    ],
  },
  {
    img: ChatView,
    alt: "Chat View",
    label: "Chat View",
    tag: "c",
    items: [
      "c.1 * Message box → type a question about your calendar",
      "c.2 * Send button → sends the message to the assistant",
      "c.3 * Calisigh Helper's message → initiate/response",
      "c.4 * User's message → reply/response",
      "c.5 * Model picker → choose which local Ollama model answers",
      "c.6 * History and New chat → reopen past conversations or start fresh",
      "c.7 * Attach button → add a picture or document to the message",
    ],
  },
  {
    img: EventView,
    alt: "Event View",
    label: "Event View",
    tag: "e",
    flip: true,
    items: [
      "e.1 * Event title → displays the alarm's title in large text",
      "e.2 * Event description → displays the alarm's notes below the title",
      "e.3 * Stop button → stops the alarm and closes the event view",
      "e.4 * Snooze buttons → ring again in 5 or 10 minutes",
    ],
  },
];

const Calisigh = () => {

  // Runs once on mount to set the browser tab title
  useEffect(() => {
    document.title = "Calisigh";
  }, []);

  // Page layout, top to bottom: title, app controls, screenshot sections, then Overview/Features/Architecture boxes
  return (
    <div className="custom-calendar-container">
      <Navbar/>

      <h1 className="workspace-page-title">
        <a
          href="https://github.com/Marqed4/Calisigh"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="workspace-page-title-text">Calisigh</span>
        </a>
      </h1>

      <div className="app-controls-section">
        <p className="app-controls-docs-label">App Controls</p>
        <ul className="app-controls-list">
          <li><span className="mv-tag">a.1</span> Left arrow button ← navigates to the previous months/years</li>
          <li><span className="mv-tag">a.2</span> Right arrow button → navigates to the next months/years</li>
          <li><span className="mv-tag">a.3</span> FAQ/About button → link for Calisigh documentation</li>
          <li><span className="mv-tag">a.4</span> Chat button → initiate integrated Calisigh AI assistant</li>
          <li><span className="mv-tag">a.4.1</span> Calisigh's AI Assistant has knowledge of your events</li>
          <li><span className="mv-tag">a.5</span> Settings button → access app settings or user preferences</li>
          <li><span className="mv-tag">a.6</span> Mini calendar sidebar → compact monthly overview for quick date navigation</li>
          <li><span className="mv-tag">a.7</span> Remove button ✕ removes user inputs, e.g., events, backgrounds, alarm sounds</li>
        </ul>
      </div>

      <div className="calisigh-views">
        {sections.map(({ img, imgs, alt, label, tag, flip, items }, sectionIndex) => (
          <div
            key={tag}
            className={`months-view-section${flip ? " months-view-section--flip" : ""}`}
          >
            {/* First section's screenshot is visible on page load, so it loads eagerly; the rest lazy-load as the visitor scrolls down. */}
            {imgs ? (
              <div className="png-column">
                {imgs.map((src, i) => (
                  <img key={i} src={src} className="months-view-example" alt={alt} loading={sectionIndex === 0 ? "eager" : "lazy"} />
                ))}
              </div>
            ) : (
              <img src={img} className="months-view-example" alt={alt} loading={sectionIndex === 0 ? "eager" : "lazy"} />
            )}
            <div className="months-view-docs">
              <p className="months-view-docs-label">{label}</p>
              <ul className="months-view-list">
                {items.map((item, i) => {
                  // Items written like "mv.1.1 * text" bring their own tag, the rest get auto-numbered (tag.1, tag.2, ...)
                  const hasCustomTag = item.match(/^[a-z]+[\d.]*\s*\*/);
                  if (hasCustomTag) {
                    const [customTag, ...rest] = item.split(" * ");
                    return (
                      <li key={i}>
                        <span className="mv-tag">{customTag}</span>
                        {rest.join(" * ")}
                      </li>
                    );
                  }
                  return (
                    <li key={i}>
                      <span className="mv-tag">{tag}.{i + 1}</span>
                      {item}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ))}
      </div>

      <div className="custom-calendar-content">

        <div className="custom-calendar-layout-overview">
          <h2 className="section-heading">Overview</h2>
          <p className="overview-body">
            <strong>Calisigh</strong> is a feature-rich desktop application built with <strong>Tauri</strong>,
            combining a <strong>React</strong> frontend with a
            <strong>Maven</strong>-packaged <strong>Java</strong> backend.<br/><br/>
            The backend is distributed as a JAR that embeds a local <strong>Spark Java REST API</strong>.
            The Rust/Tauri layer communicates with that local server to deliver calendar data to the UI.<br/><br/>
            Calisigh also includes an on-device AI engine, <strong>Ollama 3.2</strong>,
            which adapts to the user's hardware to run efficiently and cost-effectively.<br/><br/>
            The application is fully packaged with <strong>Tauri</strong> and bundled with a <strong>Temurin 21 JDK</strong> to run the backend on the user's PC.
          </p>
        </div>

        <div className="custom-calendar-layout-features">
          <h2 className="section-heading">Features</h2>
          <p className="features-body">
            • Switch between <strong>Month</strong>, <strong>Week</strong> and <strong>Year</strong> views<br/><br/>
            • Add, edit, repeat, bookmark and remove <strong>events</strong>, with color-coded presets<br/><br/>
            • Built-in <strong>AI assistant</strong> with awareness of events recorded on your calendar<br/><br/>
            • Personalize your experience with custom <strong>backgrounds</strong> (JPG, PNG, GIF, WEBP) and <strong>alert sounds</strong> (MP3, WAV, and more)<br/><br/>
            • Compact <strong>mini calendar sidebar</strong> for quick date navigation at a glance
          </p>
        </div>

        <div className="custom-calendar-layout-architecture">
          <h2 className="section-heading">Architecture</h2>
          <p className="architecture-body">
            React (UI)<br/>
            ↓<br/><br/>
            Tauri (Rust + WebView)<br/>
            ↓<br/><br/>
            Spark Java REST Server<br/>
            ↓<br/><br/>
            Calendar Logic (Java/JDK)
          </p>
        </div>
      </div>
      <Footer />
    </div>
  );
};

export default Calisigh;