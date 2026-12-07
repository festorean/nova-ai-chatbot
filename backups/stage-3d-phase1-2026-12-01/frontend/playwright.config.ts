import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const FAKE_BACKEND_PORT = 8799;
// Only the fake backend accepts this; a live run uses the site's own token.
const FAKE_TOKEN = "playwright-only-token-0000000000000000";

/**
 * By default the site under test talks to a FAKE backend (tests/fake-backend.mjs),
 * so no automated test can reach the real FastAPI backend, Groq or the Google
 * Sheet: enquiry and viewing-request tests "save" leads into the fake only.
 *
 * The live end-to-end chat test is opt-in: NOVA_LIVE=1 points the site at the
 * real backend (NOVA_API_URL, default http://127.0.0.1:8000) and runs only that
 * test's real AI conversation. Never run the lead tests with NOVA_LIVE=1.
 */
const LIVE = process.env.NOVA_LIVE === "1";
const backendUrl = LIVE
  ? (process.env.NOVA_API_URL ?? "http://127.0.0.1:8000")
  : `http://127.0.0.1:${FAKE_BACKEND_PORT}`;

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: "tablet", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2 } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  // Tests run against the production build, not the dev server.
  webServer: [
    ...(LIVE
      ? []
      : [
          {
            command: `node tests/fake-backend.mjs`,
            url: `http://127.0.0.1:${FAKE_BACKEND_PORT}/__ping`,
            env: { FAKE_BACKEND_PORT: String(FAKE_BACKEND_PORT), NOVA_API_TOKEN: FAKE_TOKEN },
            reuseExistingServer: false,
            timeout: 15_000,
          },
        ]),
    {
      command: `npm run start -- -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      // The catalogue is compiled in: a running site must not need the file.
      env: {
        NOVA_API_URL: backendUrl,
        NOVA_CATALOGUE_PATH: "does-not-exist.json",
        ...(LIVE ? {} : { NOVA_API_TOKEN: FAKE_TOKEN }),
      },
      // Never reuse a server that may have been started against the real backend.
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
