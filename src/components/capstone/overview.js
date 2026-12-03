// CISC 4900 capstone overview page: summary of PopularVote, deliverables, route reference and design notes.
import { useEffect } from "react";
import Navbar from "../layout/navbar.js";
import Footer from "../layout/footer.jsx";
import DecisionTree from "./decision-tree.js";
import { popularVoteDecisions } from "./decisions.js";
import "./overview.css";

import LandingView from "../../resources/art/projects/popularvote/landing.jpg";
import HostDashboard from "../../resources/art/projects/popularvote/host-dashboard.jpg";
import HostGuidedFlow from "../../resources/art/projects/popularvote/host-guided-flow.gif";


// Deliverables list: term is bolded, desc is the explanation after the colon
const deliverables = [
  { term: "Live rooms", desc: "A host opens a session and gets a 6 character room code, and participants join by typing that code." },
  { term: "Anonymous questions", desc: "Anyone in the room can send a question without a name, and Flask-Limiter caps each IP address at 10 questions a minute." },
  { term: "Question grouping with Gemini", desc: "Gemini sorts similar questions into 3 to 7 groups, so the host answers a topic once and not every question separately." },
  { term: "Regrouping that keeps answers", desc: "When new questions arrive after grouping, they are added to the existing groups, and groups the host already answered stay as they were." },
  { term: "Suggested answers", desc: "The app drafts an answer for each group using only the host's notes or an uploaded PDF, a method called retrieval augmented generation (RAG)." },
  { term: "Follow up questions", desc: "For an answered group, the host can ask for 3 to 5 deeper questions and a few new facts." },
  { term: "Live updates", desc: "Flask-SocketIO pushes phase changes, headcounts and groups to every connected browser as they happen." },
  { term: "Session phases", desc: "A session moves through OPEN, CLOSED, CLUSTERING, RESULTS, EXPANDING, ENDED and DELETED, and a phase change that fails is rolled back to the earlier phase." },
  { term: "Saved sessions", desc: "Supabase (Postgres) keeps the data, and the server rebuilds its in-memory copy from it when it starts, using a function called hydrate()." },
];

// API routes grouped by the backend file they live in
const routeGroups = [
  {
    file: "routes/sessions.py",
    label: "Creating a session and working with its groups",
    routes: [
      "POST /api/sessions creates a session and returns a room code.",
      "POST /api/sessions/<code>/close stops new questions from coming in.",
      "POST /api/sessions/<code>/cluster runs Gemini grouping, or runs it again.",
      "POST /api/sessions/<code>/clusters/<id>/answer saves the host's answer to a group.",
      "POST /api/sessions/<code>/upvote adds an upvote to one question.",
      "GET /api/sessions/<code>/summary returns the summary, and only after the session has ended.",
    ],
  },
  {
    file: "routes/submissions.py",
    label: "Receiving questions, limited to 10 a minute per IP address",
    routes: [
      "POST /api/sessions/<code>/submit sends in a question.",
      "DELETE /api/sessions/<code>/submit/<id> removes a question.",
      "POST /api/sessions/<code>/submit/<id>/answer attaches an answer from a participant.",
    ],
  },
  {
    file: "routes/expand.py",
    label: "Follow up questions",
    routes: [
      "POST /api/sessions/<code>/expand generates follow up questions and facts, and the session goes from RESULTS to EXPANDING and back to RESULTS.",
    ],
  },
  {
    file: "routes/chat.py",
    label: "Chat assistant",
    routes: [
      "POST /api/chat continues a conversation that is based on the summaries of a session's groups.",
    ],
  },
];

// Design notes and known limitations, shown as plain bullets
const notes = [
  "Every change is written to the in-memory copy in SessionManager first and to Supabase right after, in the same call, so a slow database makes the request slower.",
  "The in-memory copy lives in one process and there is no Redis, so running more than one gunicorn worker or server would give each one its own separate copy unless I add more work.",
  "There is no real login. The server trusts the role a client claims when it joins a room, and the REST routes do not check it, which I consider acceptable for a room code that is shared out loud and for low stakes questions.",
  "The backend was ported from Node and Express to Python and Flask partway through the project, so a few camelCase names and JavaScript style comments are still in the code.",
];

// Static page, so the only hook is the title effect
const CISC4900PopularVote = () => {
  // Sets the browser tab title once when the page loads ([] = run once)
  useEffect(() => {
    document.title = "CISC 4900 - PopularVote";
  }, []);

  // Layout: links to time log and slides.
  // Then title and screenshots.
  // Then Overview, Deliverables, Architecture cards.
  // Last come route reference and design notes.
  return (
    <div className="cisc4900-container">
      <Navbar />
      <div className="cisc4900-PopularVote-external-links">
        <a href="/CISC-4900-PopularVote-TimeLog" className="ae-button ae-button--small cisc4900-timelog-link">
          View Time Log
        </a>

        <a href="/CISC-4900-PopularVote-PowerPointPresentation" className="ae-button ae-button--small cisc4900-power-point">
          Power Point
        </a>
      </div>

      <h1 className="workspace-page-title">
        <a
          href="https://github.com/Marqed4/CISC-4900-PopularVote"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="workspace-page-title-text">CISC 4900 - PopularVote</span>
        </a>
      </h1>

      <p className="cisc4900-description">CISC 4900 Capstone Project, Brooklyn College</p>
      <p className="cisc4900-description">
        A live question and answer tool that I built over one semester for my capstone. It has a REST API,
        a WebSocket layer for live updates, and AI question grouping, and it stores its data in Postgres.
      </p>

      <div className="cisc4900-screens">
        <img src={LandingView} className="cisc4900-screenshot" alt="Landing page" />
        <img src={HostDashboard} className="cisc4900-screenshot" alt="Host dashboard" />
        <img src={HostGuidedFlow} className="cisc4900-screenshot" alt="Host guided flow" />
      </div>

      <div className="cisc4900-content">
        <div className="cisc4900-layout-overview">
          <h2 className="section-heading">Overview</h2>
          <p className="cisc4900-body">
            <strong>PopularVote</strong> is a live question and answer tool for groups such as classrooms,
            town halls and meetings. A host opens a session and gets a 6 character room code, and
            participants join with that code and send in questions without giving a name.<br /><br />
            The backend is one <strong>Flask</strong> application that does three jobs. It serves a REST API,
            it runs a <strong>Flask-SocketIO</strong> WebSocket server that pushes live updates to every
            browser, and it calls <strong>Gemini</strong> to sort similar questions into topics that the host
            can answer all at once.<br /><br />
            <strong>Supabase</strong> (Postgres) holds the saved data. In front of it, a dictionary in
            <code>SessionManager</code> keeps a copy in memory and writes every change through to the database,
            and the server rebuilds that copy when it starts by calling <code>hydrate()</code>, so a session that
            is in progress survives a redeploy.
          </p>
        </div>

        <div className="cisc4900-layout-features">
          <h2 className="section-heading">Deliverables</h2>
          <ul className="cisc4900-list">
            {deliverables.map((item, i) => (
              <li key={i}><strong>{item.term}</strong>: {item.desc}</li>
            ))}
          </ul>
        </div>

        <div className="cisc4900-layout-architecture">
          <h2 className="section-heading">Architecture</h2>
          <p className="cisc4900-body">
            React + Vite (built frontend, served as static files)<br />
            ↓<br /><br />
            Flask + Flask-SocketIO<br />
            (REST API &amp; WebSockets, under gunicorn + eventlet)<br />
            ↓<br /><br />
            SessionManager<br />
            (in-memory write-through cache)<br />
            ↓<br /><br />
            Supabase<br />
            (Postgres, the saved data)<br />
            ↓<br /><br />
            Gemini AI<br />
            (clustering, RAG-style answers, expansion)
          </p>
        </div>
      </div>

      <div className="cisc4900-routes">
        <h2 className="cisc4900-section-title">Route Reference</h2>
        {routeGroups.map((group) => (
          <div className="cisc4900-route-group" key={group.file}>
            <p className="cisc4900-route-file">{group.file}</p>
            <p className="cisc4900-route-label">{group.label}</p>
            <ul className="cisc4900-route-list">
              {group.routes.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="cisc4900-notes">
        <h2 className="cisc4900-section-title">Design Notes & Known Limitations</h2>
        <ul className="cisc4900-list">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      </div>

      <DecisionTree decisions={popularVoteDecisions} />

      <section className="decision-testing" aria-label="Testing">
        <h2 className="section-heading">Testing</h2>
        <p>
          The repo has 109 backend tests (pytest) and 132 frontend tests (vitest), and both suites passed on
          December 2, 2026. They run against fake credentials, so no test calls Supabase or Gemini.
        </p>
        <p>
          The gaps I found are that nothing runs the tests on each push yet, the frontend has 20 lint errors to
          fix, the WebSocket manager and the chat and expand routes have no dedicated tests, and nothing measures
          how good the clustering is. I wrote a GitHub Actions workflow for the first gap, and it hasn't run yet.
        </p>
      </section>
      <Footer />
    </div>
  );
};

export default CISC4900PopularVote;
