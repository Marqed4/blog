// Browser checks for the site, run at phone, tablet and desktop widths.
// These are the checks that used to be done by hand: pages load, nothing scrolls sideways, cards do not overlap,
// the tape shows the right player for the page, its controls sit over their drawings, and the Music button works.
const { test, expect } = require("@playwright/test");

const WIDTHS = [390, 768, 1280];
const PAGES = ["/", "/Details", "/Projects", "/Resume", "/Gallery"];

for (const width of WIDTHS) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    for (const path of PAGES) {
      test(`${path} loads with no script errors and no sideways scroll`, async ({ page }) => {
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(path);
        await page.waitForSelector(".ae-tape");
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        expect(sideways).toBe(false);
        expect(errors).toEqual([]);
      });
    }

    test("Details cards do not overlap each other", async ({ page }) => {
      await page.goto("/Details");
      await page.waitForSelector(".education-and-skills");
      const overlaps = await page.evaluate(() => {
        const cards = [...document.querySelectorAll(".education-and-skills > div")].map((e) => [e.className, e.getBoundingClientRect()]);
        const bad = [];
        for (let i = 0; i < cards.length; i++) {
          for (let j = i + 1; j < cards.length; j++) {
            const a = cards[i][1], b = cards[j][1];
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`${cards[i][0]} x ${cards[j][0]}`);
          }
        }
        return bad;
      });
      expect(overlaps).toEqual([]);
    });

    test("Home shows the cassette and other pages show the deck strip", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator(".ae-tape-frame")).toBeVisible();
      await expect(page.locator(".ae-tape-deck")).toHaveCount(0);
      await page.goto("/Projects");
      await expect(page.locator(".ae-tape-deck")).toBeVisible();
      await expect(page.locator(".ae-tape-frame")).toHaveCount(0);
    });

    for (const path of ["/", "/Projects"]) {
      test(`tape controls on ${path} sit over their drawings`, async ({ page }) => {
        await page.goto(path);
        await page.waitForSelector(".ae-tape");
        const misses = await page.evaluate(() => {
          const names = ["shuffle", "list-key", "pause", "play", "knob"];
          return names.filter((n) => {
            const e = document.querySelector(`.ae-tape-${n}`);
            if (!e) return true;
            const b = e.getBoundingClientRect();
            return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) !== e;
          });
        });
        expect(misses).toEqual([]);
      });
    }

    test("the Shuffle key rolls the title", async ({ page }) => {
      await page.goto("/Projects");
      await page.locator(".ae-tape-shuffle").click();
      await expect(page.locator(".ae-tape")).toHaveClass(/is-shuffling/);
    });

    test("the Music button hides the tape, and the choice is kept after a reload", async ({ page }) => {
      await page.goto("/Details");
      // Music lives inside the Settings popover now, open it first. The row is a
      // role="group" labeled "Music tape" with separate On/Off buttons inside it.
      const gear = page.getByRole("button", { name: "Settings" });
      await gear.click();
      const musicGroup = page.getByRole("group", { name: "Music tape" });
      await expect(musicGroup.getByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
      await musicGroup.getByRole("button", { name: "Off" }).click();
      await expect(page.locator(".ae-tape")).toHaveCount(0);
      await page.reload();
      await gear.click();
      await expect(page.getByRole("group", { name: "Music tape" }).getByRole("button", { name: "Off" }))
        .toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".ae-tape")).toHaveCount(0);
      await page.getByRole("group", { name: "Music tape" }).getByRole("button", { name: "On" }).click();
      await expect(page.locator(".ae-tape")).toBeVisible();
    });
  });
}

test("time log: entries are listed newest first", async ({ page }) => {
  await page.goto("/CISC-4900-PopularVote-TimeLog");
  // Only the entries showing on screen (the print copy of the list is hidden)
  const dates = (await page.locator(".timelog-entry-date:visible").allTextContents()).map((t) => new Date(t).getTime());
  expect(dates.length).toBeGreaterThan(1);
  expect(dates).toEqual([...dates].sort((a, b) => b - a));
});
