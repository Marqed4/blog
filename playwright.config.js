// Playwright config: tests run against the production build, served by e2e/serve.mjs.
// Locally, set PW_CHANNEL=chrome to use your installed Chrome. CI downloads its own Chromium.
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./e2e",
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: "node e2e/serve.mjs",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
  },
});
