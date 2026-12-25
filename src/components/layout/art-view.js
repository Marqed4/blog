// "Art only" view: hides every page panel and keeps just the navbar, so a visitor can sit back
// and watch the 3D city. It is a class on <body> (see settings-panel.css). It lasts for this
// visit only (sessionStorage), so a recruiter who comes back later never lands on an empty page.
// Escape, or clicking a link in the navbar, brings the pages back.
const KEY = "site-art-only";
const listeners = new Set();

export const isArtOnly = () => document.body.classList.contains("art-only");

export const setArtOnly = (on) => {
  document.body.classList.toggle("art-only", on);
  try {
    if (on) sessionStorage.setItem(KEY, "1");
    else sessionStorage.removeItem(KEY);
  } catch {
    // Not saved, so it only lasts until the page reloads; harmless.
  }
  if (on) window.scrollTo(0, 0);
  listeners.forEach((fn) => fn(on));
};

// Calls fn whenever the view changes. Returns the function that stops listening.
export const onArtOnlyChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// Run once at startup: restore the view for this visit and wire up the ways out
let started = false;
export const startArtView = () => {
  if (started) return;
  started = true;
  try {
    if (sessionStorage.getItem(KEY) === "1") setArtOnly(true);
  } catch {
    // No sessionStorage: start with the full view
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isArtOnly()) setArtOnly(false);
  });
  // A page link in the navbar means the visitor wants to read that page
  document.addEventListener("click", (e) => {
    if (isArtOnly() && e.target.closest && e.target.closest(".ae-top-nav a")) setArtOnly(false);
  });
};
