// Page changes that glide, using the View Transition API.
// BrowserRouter ignores react-router's viewTransition prop, so the link click starts the transition itself:
// the browser takes a picture of the old page, the route changes inside the callback, and the browser animates
// from the old picture to the new page. Anything with a view-transition-name (see app.css) glides to its new place.
// It does nothing, and the link works normally, when the browser has no View Transitions, when the visitor asked
// for less motion, or when the click opens a new tab (ctrl, shift, middle button).
import { flushSync } from "react-dom";
import { prefersReducedMotion } from "./settings.js";

// before(e) runs just before the old page is photographed and may return a function. That function runs
// right after the route changes, before the new page is photographed (use it to take names off the old page).
export const glideTo = (navigate, to, before) => (e) => {
  const calm = prefersReducedMotion();
  if (!document.startViewTransition || calm || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const after = before ? before(e) : null;
  document.startViewTransition(() => { flushSync(() => navigate(to)); window.scrollTo(0, 0); if (after) after(); });
};
