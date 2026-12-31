// Browser check for the LeetCode "Competition-dex" book page: switching chapters while
// scrolled deep into a long chapter should land at the top of the new chapter, not snap to
// whatever the browser clamps the scroll to when the new chapter is much shorter.
const { test, expect } = require("@playwright/test");

test("turning a book page while scrolled down lands at the top of the new chapter", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");

  // Open the Render Queue's LEETCODE tab, then the book cover
  await page.getByRole("tab", { name: "LEETCODE" }).click();
  await expect(page.getByRole("button", { name: "Open the competition-dex" })).toBeVisible();
  await page.getByRole("button", { name: "Open the competition-dex" }).click();
  await expect(page.locator(".ae-book-page-label", { hasText: "Contents" })).toBeVisible();

  const contentsItems = page.locator(".ae-book-contents-item");
  const count = await contentsItems.count();
  expect(count).toBeGreaterThan(1); // need at least 2 chapters for this check to mean anything

  // Go to the first chapter (alphabetical, usually the longest in a real problem log) and
  // scroll deep into the page, well past where a much shorter chapter's content would reach.
  await contentsItems.nth(0).click();
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(300);
  const scrolledDeep = await page.evaluate(() => window.scrollY);
  expect(scrolledDeep).toBeGreaterThan(200);

  // Turn to the last chapter (alphabetically last, "Uncategorized" per the file's own note,
  // usually one of the shorter ones) and check it lands at that chapter's top, not the old
  // scroll depth and not an arbitrary clamp to the page's new (shorter) bottom.
  await contentsItems.nth(count - 1).click();
  await page.waitForTimeout(800); // smooth scroll settle

  const atTop = await page.evaluate(() => {
    const nav = document.querySelector(".ae-top-nav");
    const navH = nav ? nav.getBoundingClientRect().height + 32 : 90;
    const stage = document.querySelector(".ae-book-stage");
    const top = stage.getBoundingClientRect().top;
    return Math.abs(top - navH) < 40; // the stage's top sits just under the nav
  });
  expect(atTop).toBe(true);
  expect(errors).toEqual([]);
});
