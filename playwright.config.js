// Playwright config: tests run against the production build, served by e2e/serve.mjs.
// Locally, set PW_CHANNEL=chrome to use your installed Chrome. CI downloads its own Chromium.
// CI-only: no GPU on the runner means the 3D world falls back to software rendering, which
// pegs the main thread hard enough that clicks never settle before the 30s test timeout (even
// on simple, unrelated controls like the Settings button). Two CI-only changes address this
// without touching any app code: seed graphics:"off" (world.js draws one still frame then
// idles instead of animating every frame) via storageState, and force a deterministic
// software-GL path instead of relying on Chromium's own auto-detection.
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./e2e",
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    channel: process.env.PW_CHANNEL || undefined,
    storageState: process.env.CI ? "./e2e/ci-storage-state.json" : undefined,
    launchOptions: process.env.CI ? { args: ["--use-gl=swiftshader", "--disable-gpu-compositing"] } : undefined,
  },
  webServer: {
    command: "node e2e/serve.mjs",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
  },
});
