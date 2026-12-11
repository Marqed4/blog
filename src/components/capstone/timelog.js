// CISC 4900 time log page: summary stats and a list of dated work entries, shown 5 at a time with View more / Show less.
import { useEffect, useState } from "react";
import Navbar from "../layout/navbar.js";
import Footer from "../layout/footer.jsx";
import "./timelog.css";

// Fall 2026 semester (Brooklyn College): classes run Aug. 28 - Dec. 21, 2026.
// Dates are "YYYY-MM-DD" strings. Only SEMESTER_START and SEMESTER_END are shown on the page.
const SEMESTER_START = "2026-08-28";
const SEMESTER_END = "2026-12-21";

// How to add a new entry:
// 1. Copy one of the objects below.
// 2. Write date as "YYYY-MM-DD". Duration is hours, like 1.5.
// 3. category should match one of: "Supervisor discussion", "Team discussion",
//    "Design", "Coding", "Documentation", "Testing & Debugging",
//    "Research, Training, Learning", "Other"
// 4. Keep newest entries at the top of the array.
// 5. Only log days that have actually happened - don't log ahead of today.
const entries = [
  {
    date: "2026-12-05",
    duration: 1,
    category: "Testing & Debugging",
    description: "Cleaned up lint errors so the frontend CI job passes. Hours estimated on Dec 11 from the commit.",
  },
  {
    date: "2026-12-03",
    duration: 2,
    category: "Coding",
    description: "Updated the example session data and the PostgreSQL schema script and doc, and removed the changelog and an old migration file. Hours estimated on Dec 11 from the commit.",
  },
  {
    date: "2026-12-11",
    duration: 0,
    category: "Other",
    description: "Turned in the Final Deliverable for the course. Homework, not counted in hours.",
  },
  {
    date: "2026-12-11",
    duration: 0.5,
    category: "Other",
    description: "Turned in the Time Logs and Exit Survey for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-12-10",
    duration: 6,
    category: "Documentation",
    description: "Final presentation work, into the early hours of Dec 11. Finished the video edit (music bed, privacy fixes, VS Code tab cleanup, trimmed dead air, re-recorded and rebuilt the ending, fixed subtitles, compressed the final render). Expanded the slide deck to the 30-slide final draft (use cases, trade-offs, clustering efficiency, schedule, value and real use, references) and checked it against the grading rubric.",
  },
  {
    date: "2026-10-08",
    duration: 1.5,
    category: "Security Research",
    description: "Read up on Supabase row level security policy design before writing the policies that restrict the anon key to specific columns and rows.",
  },
  {
    date: "2026-10-15",
    duration: 2,
    category: "Clustering Research",
    description: "Looked into TF-IDF clustering approaches before building the client-side clustering for encrypted sessions (E2E-4).",
  },
  {
    date: "2026-11-02",
    duration: 1,
    category: "Framework Debugging",
    description: "Read changelogs and issue threads to trace why the socket setup broke after the Flask 3.1.3 upgrade, before fixing it.",
  },
  {
    date: "2026-11-23",
    duration: 0.5,
    category: "License Research",
    description: "Compared AGPLv3 against GPLv3 before changing the README and legal docs to AGPLv3.",
  },
  {
    date: "2026-11-24",
    duration: 4,
    category: "Key Derivation",
    description: "Worked through HKDF domain separation again for the hash pipeline's mixing key, redoing part of it a second time, before building pipelineKey.js.",
  },
  {
    date: "2026-12-09",
    duration: 0.75,
    category: "CI Learning",
    description: "Learned how GitHub Actions CI actually works: triggers, jobs, steps, the checkout step, why a fresh runner needs an install step before tests, and default fail-fast step sequencing (a failing step halts the rest of the job unless continue-on-error or if: always() is set).",
    challenges: "Understood triggers, checkout and the install-step dependency chain quickly. The one thing that took multiple passes was the default fail-fast behavior itself (a failing step stops everything after it).",
  },
  {
    date: "2026-12-07",
    duration: 2,
    category: "Documentation",
    description: "Tightened the comments in session_store.py, session_manager.py, websocket_manager.py, crypto.js and foil-theme.css, trimmed a couple of stale doc files, and wrote Research Analysis.md answering the FNV collision question left open on Nov 27.",
    challenges: "Still open from the research doc: the actual collision rate for FNV-based pipelines has not been measured against real session data.",
  },
  {
    date: "2026-12-01",
    duration: 0,
    category: "Other",
    description: "Updated the presence of the project on my website: changed the capstone overview page and the PopularVote project page, and swapped in new screenshots and a guided flow GIF. Not counted in hours.",
  },
  {
    date: "2026-11-27",
    duration: 10.25,
    category: "Coding",
    description: "Built the hash pipeline interface and its unit tests (not yet wired into the app), changed the app fonts, added a GitHub Actions CI workflow, and rewrote the README again. Updated the PostgreSQL schema script and added cropped screenshots (plus uniform-size versions) of the landing page, host dashboard, privacy options, passcode panel and session summary.",
    challenges: "Not yet measured: how much hashing the clustering can take before the groups stop making sense. That is the research question I still owe.",
  },
  {
    date: "2026-11-26",
    duration: 1,
    category: "Research, Training, Learning",
    description: "Watched part of \"Complete GitHub Actions Course\" (DevOps Directive, https://www.youtube.com/watch?v=Xwpi0ITkL3U) on how a workflow runs lint, tests and a build on every push. Found in my YouTube watch history.",
  },
  {
    date: "2026-11-24",
    duration: 8.25,
    category: "Coding",
    description: "Built the guarded hash pipeline (pipeline.js) with limits on formula length, steps and output size, and wrote tests for it (pipeline.test.js). Changed the legal notes to AGPLv3 to match the license file, did a small refactor of the sidebar, home page and device ID code, and added 14 dark mode screenshots to the README from the Classic, Private and Anonymous flows.",
    challenges: "The pipeline only knows a fixed list of operations and never uses eval, so a formula typed by a user cannot run code. Still open: how the shared password reaches participants without the server seeing it.",
    reflection: "Writing the limits first made the tests easy to write.",
  },
  {
    date: "2026-11-23",
    duration: 2,
    category: "Other",
    description: "Turned in the Peer Evaluation (Front End & Accessibility) and the Peer Evaluation (Testing & Quality Assurance) for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-11-23",
    duration: 1,
    category: "Supervisor discussion",
    description: "Spoke with Prof. Chuang about how to proceed with the rest of the project and how to wrap it up by the end of the semester.",
    challenges: "Decide what to cut first if time gets tight: the hashing pipeline, the analysis layer, or the crypto fixes.",
  },
  {
    date: "2026-11-23",
    duration: 4,
    category: "Documentation",
    description: "Wrote a progress report comparing the proposal to the code, for the advisor meeting: what is done, what is missing, the choices I made, and a plan for the hashing pipeline. Changed the README to say AGPLv3 and to list the three privacy levels, and gave the encrypted tier one name on the start screen.",
    challenges: "The documents no longer match the code. Requirements v2 says no device ID is stored, but the app saves device IDs in session_viewers. The README also said GPLv3 while the repo uses AGPLv3.",
    reflection: "Writing down what is missing made the next steps clear.",
  },
  {
    date: "2026-11-26",
    duration: 4,
    category: "Documentation",
    description: "Retook the README screenshots and made three GIFs with ffmpeg, then cut the README down to six images with a link to the full screenshots folder and an index for it. Cleaned up the documents folder: removed decorative banner comments from the SQL files, moved the Mermaid sources out of the repo and ignored them, and replaced curly apostrophes with straight ones. Added limits on host notes (30,000 characters, PDFs up to 50 pages) with a counter in the notes box and tests. Backend tests: 109 passed. Frontend tests: 132 passed.",
    challenges: "The screenshot script could not record video here, so it now captures frames from the browser and ffmpeg builds the GIFs. I have not looked at the slide deck since editing it, so text overflow on the changed slides is unchecked.",
    reflection: "Cutting the README from 19 screenshots to 6 made it much easier to scan.",
  },
  {
    date: "2026-11-25",
    duration: 10.25,
    category: "Coding",
    description: "Renamed the three privacy tiers to Standard, Encrypted and Passcode and replaced the encrypted and hashed_identity columns with one privacy_mode column, with a two-step database migration. Moved the privacy handling into one backend module and one frontend module, turned on per-session device hashing for both encrypted modes, and stopped encrypted rooms from saving a participant's questions in the browser or copying them to Supabase at sign-in. Added a step bar (Collect, Group, Answer, Wrap up) that puts the next action in one button, and reworded the interface in plain terms. Updated the schema docs, diagrams and slide deck to match.",
    challenges: "My migration added a second append_participant_answer function next to the one already in the database, so the API could not choose between them. I found it by checking the live database after running step 1, and removed the extra copy. Step 2 of the migration (dropping the old columns) waits until the new code is deployed.",
    reflection: "Checking the real database after the migration caught a problem the tests could not.",
  },
  {
    date: "2026-11-20",
    duration: 2,
    category: "Documentation",
    description: "Refactoring Codebase & Re-Drafted README.md. Removed an unused import and an unused variable from the backend, wrote a debloat plan and ledger, ran the backend tests (83 passed) and the frontend tests (33 passed), and re-drafted the project README so it matches the code.",
  },
  {
    date: "2026-11-10",
    duration: 0,
    category: "Other",
    description: "Turned in the Demonstration Video for the course. This was about 3-4 hours. Homework, not counted in hours. ",
  },
  {
    date: "2026-11-09",
    duration: 4,
    category: "Documentation",
    description: "Recorded the demo in OBS, trimmed the recording in LosslessCut and edited it in After Effects.",
  },
  {
    date: "2026-11-08",
    duration: 4,
    category: "Coding",
    description: "Wrote a Playwright script that plays the three privacy tiers for the demo, and a log window that shows what goes over the wire.",
  },
  {
    date: "2026-11-07",
    duration: 1,
    category: "Other",
    description: "Turned in the Peer Evaluation (Responsible Design) for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-11-05",
    duration: 8,
    category: "Coding",
    description: "Added hashed identity rooms: a passcode-derived room key, a per-session user hash, and a key-check route so a mistyped passcode can be told apart from the real one. The sidebar history now shows a privacy tier badge (Normal, Encrypted or Hashed identity). Also reorganized the frontend components into folders, set up vitest, and added backend and frontend tests and a CHANGELOG.",
    challenges: "The sidebar never selected the encrypted and hashed_identity columns, so every saved session showed as Normal. Fixed. Not verified: whether both columns exist on the live Supabase sessions table. The tier wording also differs between the app and the badge.",
    reflection: "Writing tests for the badge is what exposed the missing columns.",
  },
  {
    date: "2026-11-04",
    duration: 2,
    category: "Research, Training, Learning",
    description: "Watched two videos for the React tests and the look switch: \"React Testing Library Tutorial #1\" (Net Ninja, https://www.youtube.com/watch?v=7dTTFW7yACQ) and \"View Transitions API first look\" (https://www.youtube.com/watch?v=lsXqparnx24). Found in my YouTube watch history.",
  },
  {
    date: "2026-11-04",
    duration: 6,
    category: "Coding",
    description: "Added the passcode card for Anonymous rooms, the footer and the Clear on exit setting. Wrote tests for the sidebar history and its privacy badge.",
  },
  {
    date: "2026-11-03",
    duration: 2,
    category: "Coding",
    description: "Added the Appearance box (ThemePicker) with the Foil and Playful looks and the look-switch animation. Moved the frontend components into home, host, participant, account, chat and shared folders.",
  },
  {
    date: "2026-11-02",
    duration: 1,
    category: "Other",
    description: "Turned in the Slides (Full Draft) and the Time Logs for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-11-02",
    duration: 4,
    category: "Testing & Debugging",
    description: "Fixed a socket crash on Flask 3.1.3, wired up the unique device count, and made the localhost API fallback dev-only so the live site never calls localhost. Updated the README and run instructions, and added the sixteenth presentation draft.",
    challenges: "The crash only showed up after the Flask upgrade, so it took a while to trace to the socket setup.",
    reflection: "Dev-only fallbacks are easy to forget about until they break production.",
  },
  {
    date: "2026-10-31",
    duration: 8,
    category: "Coding",
    description: "Deployed the app live on Render. Added unique device tracking per session (viewerCount), dark backgrounds (Studio, Obsidian, Foil), and a Bebas Neue display font with a foil-derived button and trim theme. Guarded against a missing session code and kept drafts when a submit fails.",
    challenges: "A database layer commit overwrote routes/sessions.py, so I had to restore it. Background images were several MB each and had to be compressed.",
    reflection: "Checking what a commit touches before pushing would have avoided the overwrite.",
  },
  {
    date: "2026-10-26",
    duration: 6,
    category: "Coding",
    description: "Redesigned the look of the frontend with a new font, a cooler color palette and matching dark mode across every page, and added a footer linking to the project's GitHub. Then reviewed the database layer and fixed the risky parts: re-clustering no longer deletes clusters before the new ones are saved, large rooms are no longer cut off at 1000 rows, and deletes are scoped to their session.",
    challenges: "Rules Gothic Condensed is a paid font, so the site falls back to Oswald until the font file is added. The SQL functions for atomic updates aren't run yet, and the database changes are untested against live Supabase. Upvotes can still lose a vote when two land at once. Next: replace the placeholder GitHub URL and pass session_code from the manager.",
    reflection: "Reading the schema before writing the SQL caught a wrong id type (uuid, not bigint) that would have failed on the first run.",
  },
  {
    date: "2026-10-25",
    duration: 1,
    category: "Other",
    description: "Turned in the Peer Evaluation (Code Review) for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-10-23",
    duration: 1,
    category: "Other",
    description: "Turned in the Peer Evaluation (Version Control) for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-10-23",
    duration: 8,
    category: "Coding",
    description: "Curators can now answer clusters from the participant view, before this promoting someone changed nothing on their screen. Fixed the host listening for curator:updated when the backend emits curator:promoted. Saved the E2E room key per session in localStorage (E2E-6) so a refresh or server restart no longer makes encrypted sessions unreadable, and added an opt-in setting to clear saved data when leaving the site.",
    challenges: "A session made before the fix had already lost its key, so its content can't be recovered. The clear-on-exit setting also runs on refresh, since the browser can't tell a refresh from closing the tab.",
    reflection: "Keeping the key in localStorage trades some device-level exposure for usability, but the server still never sees it.",
  },
  {
    date: "2026-10-22",
    duration: 1,
    category: "Research, Training, Learning",
    description: "Watched \"Pytest Tutorial\" (Tech With Tim, https://www.youtube.com/watch?v=EgpLj86ZHFQ), for testing the Flask backend. Found in my YouTube watch history.",
  },
  {
    date: "2026-10-22",
    duration: 2,
    category: "Testing & Debugging",
    description: "Fixed the site not loading data locally. The backend's service role key in .env was actually the anon key, so row level security denied every query and session loading failed. Also made the root npm run dev start Flask and Vite together, since it only ran the frontend and new sessions were stuck on the NEW placeholder.",
    challenges: "The Python on PATH was the MSYS one without Flask, so the dev script has to find a Python that can import the backend's packages.",
    reflection: "Decoding the key's role claim found the problem faster than reading the code. The schema itself was fine.",
  },
  {
    date: "2026-10-19",
    duration: 1,
    category: "Coding",
    description: "Reviewed and cleaned up the comments in crypto.js, the module handling in-browser decrypting for encrypted sessions.",
    challenges: "I didn't originally plan to do the decryption in the browser, but it turned out to be a lot more resourceful than routing it through the server.",
    reflection: "Keeping decryption client-side avoids ever exposing plaintext to the backend, which fits the E2E design better than my original plan.",
  },
  {
    date: "2026-10-15",
    duration: 8,
    category: "Coding",
    description: "Built client-side TF-IDF clustering for encrypted sessions (E2E-4), closing the gap where encrypted sessions could collect submissions but never reach RESULTS. Found and fixed two plaintext-leak bugs in the cluster-submit path along the way, and a silent error-swallow in session creation. Added a pytest suite covering the touched backend code.",
    challenges: "The backend's /cluster route already committed to a specific cluster shape (representativeQuery/questions[].text) before any client-side clustering existed, so the E2E CLUSTERING PLAN.md's original id-mapping sketch didn't fit without a bigger redesign.",
    reflection: "Would plan the storage contract and the clustering approach together next time."
  },
  {
    date: "2026-10-08",
    duration: 5,
    category: "Design",
    description: "Moved the project to a fresh Supabase database (v4900) and wrote its PostgreSQL schema script. Changed curators to jsonb and turned on row level security so the browser's anon key can only read a few public session columns and its own user rows. Documented it in a schema doc, put the Supabase schema screenshot into the README, design document and the PowerPoint's schema slide. In progress, transfering example sessions.",
    challenges: "Both .env files still point at the old database, swap the keys, run the check script, and fix any policy that blocks sign-in or session history.",
    reflection: "The old schema gave the anon key full access to every table, and that key ships in the frontend. Locking it down before the encrypted sessions go live was worth the extra time.",
  },
  {
    date: "2026-10-07",
    duration: 7,
    category: "Coding",
    description: "Wrote the client-side crypto module (ECDH key exchange, HKDF key wrapping, AES-GCM). Limited the server's room-key relay to the sender's own session and committed the Docker setup. Then wired the crypto into Home, Host and Participant: an encrypted checkbox on session creation, host key distribution, participant encrypt on submit, and host decrypt for the feed. The relay now also forwards the host's public key so joiners can unwrap the room key.",
    challenges: "The host role is client-supplied, so any client can join as host and delete a session; added a P0 card. The wiring builds but I haven't run the live socket flow yet. Encrypted sessions can't cluster until client-side clustering (E2E-4) exists, and a refresh loses the room key (E2E-6).",
    reflection: "Writing the known limits into the module header made the remaining E2E cards concrete.",
  },
  {
    date: "2026-10-07",
    duration: 1,
    category: "Documentation",
    description: "Added a Running with Docker section to the README and shortened the 10-02 entry.",
    challenges: "Docker isn't installed locally, so the documented steps are untested.",
    reflection: "Two or three sentences per field is enough for a log entry.",
  },
  {
    date: "2026-10-06",
    duration: 2,
    category: "Research, Training, Learning",
    description: "Watched two sets of videos for the encrypted rooms and Docker. Web Crypto: JSConf (https://www.youtube.com/watch?v=cZTHGPn1jdU) and Zariga Tongy (https://www.youtube.com/watch?v=Ps9rbkpaILQ). Docker: The Coding Sloth (https://www.youtube.com/watch?v=DQdB7wFEygo). Found in my YouTube watch history.",
  },
  {
    date: "2026-10-06",
    duration: 2,
    category: "Coding",
    description: "Containerized the app with a multi-stage Dockerfile (Node builds the Vite frontend, Python 3.12 runs gunicorn with one eventlet worker), a docker-compose.yml, and a .dockerignore. Chose Docker over Kubernetes, Rust and Snowflake.",
    challenges: "Docker isn't installed here, so the build is untested. Compose maps port 6967 to 2167 because the CORS allowlist only permits localhost:6967, and the backend must stay at one worker since session state is in memory.",
    reflection: "Kubernetes and Snowflake add overhead for a single Flask service on Supabase, and Rust adds nothing over WebCrypto.",
  },
  {
    date: "2026-10-06",
    duration: 2,
    category: "Testing & Debugging",
    description: "Audited the codebase against the kanban board and moved six unstarted cards from In progress back to Ready.",
    challenges: "The backend only relays key-exchange events and stores ciphertext; the frontend has no crypto yet. Issue #1 (backend decrypts by key) contradicts the E2E design and should be rewritten.",
    reflection: "The board overstated progress. Checking the code before trusting card status keeps it honest.",
  },
  {
    date: "2026-10-05",
    duration: 1,
    category: "Other",
    description: "Turned in the Peer Evaluation (Professional & Ethic Practice) for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-10-02",
    duration: 11.25,
    category: "Documentation",
    description: "Built out the GitHub kanban board with the GitHub CLI. Added 85 cards from the requirements doc, audited the code for half-built features, and added 10 Ready cards for the gaps. Set Priority (P0-P2) and Size (XS-XL) on every card and wrote a legend in the board README.",
    challenges: "Draft cards can't hold labels, so I used Priority and Size fields. The audit found no tests, no host check on the cluster route, and a wrong frontend folder in render.yaml. Next: frontend crypto and the P0 security cards.",
    reflection: "Several features marked done in the requirements doc (rate limiting, upvotes, FD1) are only partly built, so the board is now more accurate than the doc. Priority and Size are my own estimates.",
  },
  {
    date: "2026-09-29",
    duration: 2,
    category: "Other",
    description: "Gave the live presentation for the course and received 10/10 points with written feedback. Hours estimated on Dec 11.",
  },
  {
    date: "2026-09-28",
    duration: 1,
    category: "Other",
    description: "Turned in the Peer Evaluation (Product Thinking) for the course. Hours estimated on Dec 11.",
  },
  {
    "date": "2026-09-25",
    duration: 1,
    category: "Creating kanban",
    description: "Creating the project's kanban- adding issues and work in past/present/future stages of the project.",
    challenges: "Remembering issues that were fixed without documentation.",
    reflection: "This is a component that needed to be started at the time of the project's initializtion. Some work was documented inline and outside of the repsitory.",
  },
  {
    date: "2026-09-19",
    duration: 2,
    category: "Research",
    description: "Deepening my understanding of end-to-end encryption by watching a series of YouTube videos and reviewing real-world implementations to better grasp both the technology and its legal considerations.",
    challenges: "Integrating AI still requires users to rely on an open model provider such as `@huggingface/`, which makes the setup process more tedious and expensive than ideal.",
  },
  {
    date: "2026-09-19",
    duration: 4,
    category: "Coding",
    description: "Used a typescript API to show a .pptx revelant to \"CISC-4900 Popular Vote\" Presentation on HTML",
    challenges: "Black screen in frame, Frame duplication bug, clean no scroll-bar approach. Fixed: `fetch(PPTX_URL).then((res) => res.arrayBuffer()).then((buffer) => {if (!cancelled) previewer.preview(buffer);});` duplicated buffer.",
  },
  {
    date: "2026-09-18",
    duration: 12.25,
    category: "Coding",
    description: "Implemented backend support for encrypted sessions: key-exchange socket events, an encrypted session flag, ciphertext passthrough on submissions, and a client-side cluster branch.",
    challenges: "Frontend lives in a separate repo, and with no migration file the encrypted column write had to be best-effort.",
    reflection: "Should have checked where the frontend lived before scoping, but backend-only work still locks in the wire contract it must match.",
  },
  {
    date: "2026-09-17",
    duration: 4,
    category: "Documentation & Refactor",
    description: "Wrote a design document update with Mermaid diagrams (architecture, ER, state machine, encrypted-session sequence) reconciling the outdated v4.0 PDF with the current Flask/Supabase stack, then split the repo into backend/ and frontend/ folders, sourcing the missing frontend from a sibling project copy.",
    challenges: "The old render.yaml and frontend package.json scripts still referenced a Node server/ folder from before the Flask port, had to fix those instead of just relocating them as-is.",
    reflection: "Splitting the repo surfaced how much stale config (render.yaml, package.json scripts) had silently drifted from what's actually deployed; worth auditing configs like that whenever a major port happens, not just the code.",
  },
  {
    date: "2026-09-16",
    duration: 4,
    category: "Thinking/Deciding",
    description: "Drafted an E2E encryption and client-side clustering plan for PopularVote per Prof. Chuang's advice, so the server and Supabase never see plaintext.",
    challenges: "Gemini can't cluster ciphertext, so local embeddings must replace it for encrypted sessions, with a catch-up pass on moderator reconnect.",
    reflection: "Still undecided on opt-in vs. global encryption, TF-IDF vs. embeddings, and self-hosted vs. CDN model files; no schema changes needed.",
  },
  {
    date: "2026-09-14",
    duration: 3,
    category: "Other",
    description: "Submitted the Slides (1st Draft) for the course and received 10/10 points. Hours estimated on Dec 11.",
  },
  {
    date: "2026-09-14",
    duration: 6,
    category: "Coding",
    description: "Ported the backend from Node/Express to Python/Flask.",
    challenges: "Rebuilding session middleware and CORS setup without Express's request helpers.",
    reflection: "Flask's smaller footprint made the route handlers easier to reason about line by line.",
  },
  {
    date: "2026-09-13",
    duration: 2,
    category: "Research, Training, Learning",
    description: "Watched videos for the move from Node to Flask. Flask: Tech With Tim (https://www.youtube.com/watch?v=xIgPMguqyws). Rate limit, gunicorn: Turtle Code (https://www.youtube.com/watch?v=-qMVefwWxaQ) and Rob Does Coding (https://www.youtube.com/watch?v=i5Ow7SQl9u8). Found in my YouTube watch history.",
  },
  {
    date: "2026-09-12",
    duration: 3,
    category: "Testing & Debugging",
    description: "Verified hydrate() correctly rebuilds in-memory sessions from Supabase after a simulated restart.",
    challenges: "Had to fake a mid-flight session (OPEN phase with unanswered clusters) to actually exercise the rebuild path.",
    reflection: "Confirmed the write-through cache survives a redeploy without losing session state.",
  },
  {
    date: "2026-09-10",
    duration: 5,
    category: "Coding",
    description: "Implemented SessionManager's in-memory dict and the write-through pattern to Supabase.",
    challenges: "Deciding where the single source of truth lives when both memory and Postgres can be read from.",
    reflection: "Write-through kept things simple for a single-process deployment; documented the tradeoff for later.",
  },
  {
    date: "2026-09-08",
    duration: 1,
    category: "Other",
    description: "Turned in the Resume for the course. Hours estimated on Dec 11.",
  },
  {
    date: "2026-09-08",
    duration: 4,
    category: "Coding",
    description: "Scaffolded the Flask app structure: routes/, managers/, database/ packages and blueprint registration.",
    challenges: "Wiring four blueprints under one /api prefix without circular imports.",
    reflection: "Stashing session_manager and socketio on the Flask app object solved the import cycle cleanly.",
  },
  {
    date: "2026-09-06",
    duration: 3,
    category: "Documentation",
    description: "Started BACKEND_OVERVIEW.docx, drafted the data model section covering sessions/submissions/clusters.",
    challenges: "Keeping the snake_case (DB) vs camelCase (JSON/Gemini) naming straight while writing it up.",
    reflection: "Writing the doc surfaced a few inconsistent field names worth fixing later.",
  },
  {
    date: "2026-09-04",
    duration: 2,
    category: "Supervisor discussion",
    description: "Met with course instructor to review project scope and confirm the semester deliverables.",
    challenges: "Narrowing scope so the AI clustering feature is achievable within the semester.",
    reflection: "Got confirmation that incremental clustering is a reasonable stretch goal, not a required one.",
  },
  {
    date: "2026-09-02",
    duration: 2,
    category: "Research, Training, Learning",
    description: "Read through the CISC 4900 project proposal guidelines and drafted a rough deliverables timeline.",
    challenges: "Estimating how much time the AI/clustering layer would take without having built one before.",
    reflection: "Blocked out the semester into definition, backend core, AI layer, and polish/testing phases.",
  },
  {
    date: "2026-08-31",
    duration: 2,
    category: "Design",
    description: "Reviewed the capstone rubric and sketched an initial system architecture for the PopularVote build (from over the summer).",
    challenges: "Deciding how much of the existing PopularVote product to reuse vs. rebuild for the course version.",
    reflection: "Settled on reusing the product's frontend and product-proven feature set, rebuilding the backend for the course.",
  },
];

// Newest first no matter what order entries were typed in (the sort keeps same-day entries in the order written)
entries.sort((a, b) => b.date.localeCompare(a.date));

// Adds up all hours. Bad or missing values count as 0. That avoids NaN totals.
const totalHours = entries.reduce((sum, e) => sum + (Number(e.duration) || 0), 0);

// How many entries show before clicking View more
const INITIAL_VISIBLE = 5;

// Turns "2026-11-05" into "Thu, Nov 5, 2026". T00:00:00 keeps the local day. Otherwise US dates show a day early.
const formatDate = (iso) =>
  new Date(iso + "T00:00:00").toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

// One entry card. Pulled out so the screen list (paged) and the print list
// (always all entries) can both use it without copy-pasting the markup.
const EntryCard = ({ entry }) => (
  <div className="timelog-entry">
    <div className="timelog-entry-header">
      <span className="timelog-entry-date">{formatDate(entry.date)}</span>
      <span className="timelog-entry-duration">{entry.duration}h</span>
      <span className="timelog-entry-category">{entry.category}</span>
    </div>

    <p className="timelog-entry-description">{entry.description}</p>

    {entry.challenges && (
      <p className="timelog-entry-field">
        <span className="timelog-entry-field-label">Challenges / next steps: </span>
        {entry.challenges}
      </p>
    )}

    {entry.reflection && (
      <p className="timelog-entry-field">
        <span className="timelog-entry-field-label">Reflection: </span>
        {entry.reflection}
      </p>
    )}
  </div>
);

const PopularVoteTimeLog = () => {
  // Keeps track of how many entries are showing right now
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);

  // Sets the browser tab title once when the page loads ([] = run once)
  useEffect(() => {
    document.title = "Popular Vote: Time Log";
  }, []);

  // Entries are newest-first, so slicing from 0 shows the latest ones
  const visibleEntries = entries.slice(0, visibleCount);
  // True while some entries are still hidden
  const hasMore = visibleCount < entries.length;

  // Layout: header, summary stats, then entries.
  // Entries show 5 at a time.
  // View more and Show less adjust it.
  // Empty list shows a short message.
  // Challenges and reflection show only if present.
  return (
    <div className="timelog-container">
      <Navbar />

      <div className="timelog-card">
        <div className="timelog-header">
          <p className="timelog-tagline">CISC 4900 Capstone, Zachery Francis</p>
          <p className="timelog-tagline">
            <a
              href="https://github.com/Marqed4/CISC-4900-PopularVote"
              target="_blank"
              rel="noopener noreferrer"
            >
              CISC-4900-PopularVote
            </a>
          </p>
          <p className="timelog-tagline">
            Fall 2026 semester: {formatDate(SEMESTER_START)} - {formatDate(SEMESTER_END)}
          </p>
          <p className="timelog-tagline">
            Note on hours: my earlier entries understated the time I spent, because I only counted
            the core task itself. I have revised them to include the time around it, such as setup,
            reading, testing, fixing and rework.
          </p>
        </div>

        <div className="timelog-summary">
          <div className="timelog-summary-stat">
            <p className="timelog-summary-label">Sessions Logged</p>
            <p className="timelog-summary-value">{entries.length}</p>
          </div>
          <div className="timelog-summary-stat">
            <p className="timelog-summary-label">Total Hours</p>
            <p className="timelog-summary-value">{totalHours}</p>
          </div>
        </div>

        <section className="timelog-section">
          <h2 className="timelog-section-title">Sessions</h2>

          {entries.length === 0 ? (
            <p className="timelog-empty">No entries logged yet.</p>
          ) : (
            <>
              <div className="timelog-entries">
                {visibleEntries.map((entry, i) => (
                  <EntryCard entry={entry} key={`${entry.date}-${i}`} />
                ))}
              </div>

              {/* Print-only: always every entry, expanded, no View more button to click. */}
              <div className="timelog-entries timelog-print-entries">
                {entries.map((entry, i) => (
                  <EntryCard entry={entry} key={`print-${entry.date}-${i}`} />
                ))}
              </div>


              {hasMore && (
                <button
                  type="button"
                  className="ae-button timelog-view-more"
                  onClick={() => setVisibleCount((c) => c + 5)}
                >
                  View more ({entries.length - visibleCount} left)
                </button>
              )}

              {!hasMore && entries.length > INITIAL_VISIBLE && (
                <button
                  type="button"
                  className="ae-button timelog-view-more"
                  onClick={() => setVisibleCount(INITIAL_VISIBLE)}
                >
                  Show less
                </button>
              )}
            </>
          )}
        </section>
      </div>
      <Footer />
    </div>
  );
};

export default PopularVoteTimeLog;