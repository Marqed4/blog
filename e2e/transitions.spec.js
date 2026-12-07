// View Transition checks: the page glide between routes, the card-to-title glide, the theme sweep,
// reduced motion, and a browser that has no View Transitions. Run at desktop width (layout is the same at others).
const { test, expect } = require("@playwright/test");

// Counts transitions and records which named layers they create
const spy = () => {
  window.__vt = { starts: 0, layers: [] };
  const original = document.startViewTransition && document.startViewTransition.bind(document);
  if (!original) return;
  document.startViewTransition = (cb) => {
    window.__vt.starts += 1;
    const t = original(cb);
    t.ready.then(() => {
      window.__vt.layers = [...new Set(document.getAnimations().map((a) => a.effect && a.effect.pseudoElement).filter(Boolean))];
    }).catch(() => {});
    return t;
  };
};

test.use({ viewport: { width: 1280, height: 800 } });

test("a top bar link glides, and the tape gets its own layer", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(spy);
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page).toHaveURL(/\/Projects$/);
  await expect.poll(() => page.evaluate(() => window.__vt.starts)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__vt.layers.some((l) => l.includes("(ae-tape)")))).toBe(true);
});

test("a project card glides its name into the next page title, then cleans up", async ({ page }) => {
  await page.goto("/Projects");
  await page.evaluate(spy);
  await page.locator(".project-card").first().click();
  await expect(page).not.toHaveURL(/\/Projects$/);
  await expect.poll(() => page.evaluate(() => window.__vt.layers.some((l) => l.includes("(page-title)")))).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.vtCard || null)).toBeNull();
  expect(await page.evaluate(() => [...document.querySelectorAll(".project-name")].filter((e) => e.style.viewTransitionName).length)).toBe(0);
});

test("Back and Forward still work after a glide", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(/\/Details$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/Details$/);
});

test("rapid clicks end on the last page with no leftover names", async ({ page }) => {
  await page.goto("/");
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const name of ["Projects", "About", "Resume", "Home"]) await page.getByRole("link", { name, exact: true }).click({ noWaitAfter: true });
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.style.viewTransitionName).length)).toBe(0);
  expect(errors).toEqual([]);
});

test("reduced motion: pages change with no transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(spy);
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page).toHaveURL(/\/Projects$/);
  expect(await page.evaluate(() => window.__vt.starts)).toBe(0);
});

test("a browser without View Transitions still navigates", async ({ page }) => {
  await page.addInitScript(() => { delete Document.prototype.startViewTransition; });
  await page.goto("/");
  await page.getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(/\/Details$/);
});

test("changing the theme colors sweeps, and the colors end up applied", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(spy);
  const before = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--b-shift"));
  await page.evaluate(() => {
    const input = document.querySelector("input[type=color]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "#22cc88");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => window.__vt.starts)).toBeGreaterThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--b-shift"))).not.toBe(before);
});

test("theme change with reduced motion is instant", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(spy);
  await page.evaluate(() => {
    const input = document.querySelector("input[type=color]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "#22cc88");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(await page.evaluate(() => window.__vt.starts)).toBe(0);
});
