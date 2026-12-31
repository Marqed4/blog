// Browser checks for the Home page's File > Import menu (settings.layers), the Timeline's
// imported-layer rows, and the Kaiju Solid (Element 3D) effect's interaction with those layers.
const { test, expect } = require("@playwright/test");

// The File button pulses (ae-call keyframes) until opened once; seed that it has
// already been seen so clicks land reliably without needing force everywhere.
const seenFileMenu = (page) => page.addInitScript(() => {
  try { localStorage.setItem("file-menu-seen", "1"); } catch { /* ignore */ }
});

test.describe("File > Import menu", () => {
  test("opens on click and shows the Import items", async ({ page }) => {
    await seenFileMenu(page);
    await page.goto("/");
    const fileButton = page.getByRole("button", { name: "File" });
    await expect(page.getByRole("menu", { name: "Import into the scene" })).toHaveCount(0);
    await fileButton.click();
    const menu = page.getByRole("menu", { name: "Import into the scene" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(6);
  });

  test("items toggle aria-checked", async ({ page }) => {
    await seenFileMenu(page);
    await page.goto("/");
    await page.getByRole("button", { name: "File" }).click();
    const item = page.getByRole("menuitemcheckbox", { name: "People" });
    const before = await item.getAttribute("aria-checked");
    await item.click();
    await expect(item).toHaveAttribute("aria-checked", before === "true" ? "false" : "true");
    await item.click();
    await expect(item).toHaveAttribute("aria-checked", before);
  });

  test("the choice survives a reload", async ({ page }) => {
    await seenFileMenu(page);
    await page.goto("/");
    await page.getByRole("button", { name: "File" }).click();
    const item = page.getByRole("menuitemcheckbox", { name: "People" });
    await expect(item).toHaveAttribute("aria-checked", "false"); // off by default on desktop
    await item.click();
    await expect(item).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await page.getByRole("button", { name: "File" }).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "People" })).toHaveAttribute("aria-checked", "true");
  });

  test.describe("at 390px", () => {
    test.use({ viewport: { width: 390, height: 800 } });

    test("menu is visible, nothing is checked by default, importing all gives no errors", async ({ page }) => {
      await seenFileMenu(page);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/");
      const fileButton = page.getByRole("button", { name: "File" });
      await expect(fileButton).toBeVisible();
      await fileButton.click();
      const menu = page.getByRole("menu", { name: "Import into the scene" });
      await expect(menu).toBeVisible();
      const items = menu.getByRole("menuitemcheckbox");
      const count = await items.count();
      for (let i = 0; i < count; i++) {
        await expect(items.nth(i)).toHaveAttribute("aria-checked", "false"); // phones start with none
      }
      for (let i = 0; i < count; i++) {
        await items.nth(i).click();
      }
      await page.waitForTimeout(1500);
      expect(errors).toEqual([]);
    });
  });
});

test.describe("Timeline rows for imported layers", () => {
  test("a row appears when a layer is imported and disappears when removed", async ({ page }) => {
    await seenFileMenu(page);
    await page.goto("/");
    await page.getByRole("button", { name: "File" }).click();
    const item = page.getByRole("menuitemcheckbox", { name: "People" });
    await expect(item).toHaveAttribute("aria-checked", "false");
    await expect(page.locator(".ae-track-name.ae-track-name--import", { hasText: "People" })).toHaveCount(0);

    await item.click();
    await expect(item).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".ae-track-name.ae-track-name--import", { hasText: "People" })).toBeVisible();

    await page.getByRole("button", { name: "Remove People" }).click();
    await expect(page.locator(".ae-track-name.ae-track-name--import", { hasText: "People" })).toHaveCount(0);
    // Clicking the Timeline's Remove button is outside the File menu box, so its own
    // outside-click handler closes the menu; reopen it to re-check the item's state.
    await page.getByRole("button", { name: "File" }).click({ force: true });
    await expect(item).toHaveAttribute("aria-checked", "false");
  });

  test("the x button's removal persists across a reload", async ({ page }) => {
    await seenFileMenu(page);
    await page.goto("/");
    await page.getByRole("button", { name: "File" }).click();
    const item = page.getByRole("menuitemcheckbox", { name: "People" });
    await item.click();
    await expect(item).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Remove People" }).click();
    // Removing it closes the menu (outside click); reopen before checking it unticked.
    await page.getByRole("button", { name: "File" }).click({ force: true });
    await expect(item).toHaveAttribute("aria-checked", "false");

    await page.reload();
    await page.getByRole("button", { name: "File" }).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "People" })).toHaveAttribute("aria-checked", "false");
    await expect(page.locator(".ae-track-name.ae-track-name--import", { hasText: "People" })).toHaveCount(0);
  });
});

test("importing the Kaiju Solid still starts the attack with the cars layer off", async ({ page }) => {
  await seenFileMenu(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForTimeout(1500);

  await page.getByRole("button", { name: "File" }).click();

  // Turn the cars layer off (desktop default is on)
  const carsItem = page.getByRole("menuitemcheckbox", { name: "Cars" });
  await expect(carsItem).toHaveAttribute("aria-checked", "true");
  await carsItem.click();
  await expect(carsItem).toHaveAttribute("aria-checked", "false");

  const canvas = page.locator("canvas").first();
  // The before/after screenshots are only meaningful for the visible-change comparison
  // below, which CI skips anyway (graphics:"off" draws one still frame, see below); skip
  // capturing them in CI too, since canvas.screenshot()'s own scroll-into-view/stability
  // wait was occasionally racing a re-render there ("Element is not attached to the DOM").
  const before = process.env.CI ? null : await canvas.screenshot();

  // Element 3D is no longer an Effects button, it lives on the Kaiju Solid import item
  const kaijuItem = page.getByRole("menuitemcheckbox", { name: "Kaiju Solid (Element 3D)" });
  await expect(kaijuItem).toHaveAttribute("aria-checked", "false");
  await kaijuItem.click();
  await expect(kaijuItem).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // The Kaiju Solid row shows on the Timeline, gradient bar, "fx Element 3D" label
  await expect(page.locator(".ae-timeline-track--solid")).toBeVisible();
  await expect(page.locator(".ae-track-name.ae-track-name--import", { hasText: "Kaiju Solid" })).toBeVisible();
  await expect(page.locator(".ae-layer-fx", { hasText: "fx" })).toBeVisible();

  await page.waitForTimeout(4000); // give the follow-camera shot time to move in
  // CI runs with graphics:"off" seeded (see playwright.config.js), so world.js draws one
  // still frame and never animates; the canvas genuinely can't change there. Everywhere
  // else, it should visibly change once the kaiju follow-camera kicks in.
  if (!process.env.CI) {
    const after = await canvas.screenshot();
    expect(Buffer.compare(before, after)).not.toBe(0); // the 3D view visibly changed
  }
  expect(errors).toEqual([]);

  // Removing the row unticks the import. Removing it is also outside the File menu
  // box, so reopen with force: true (same instability as the pulsing button).
  await page.getByRole("button", { name: "Remove Kaiju Solid" }).click();
  await page.getByRole("button", { name: "File" }).click({ force: true });
  await expect(page.getByRole("menuitemcheckbox", { name: "Kaiju Solid (Element 3D)" })).toHaveAttribute("aria-checked", "false");
});
