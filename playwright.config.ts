import { defineConfig } from "@playwright/test";

// Browser tests (npm test). Uses the locally installed Google Chrome so no
// separate browser download is needed; in CI, run `npx playwright install
// chromium` and set PLAYWRIGHT_BROWSER=chromium.
const base = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./tests",
  use: {
    channel: process.env.PLAYWRIGHT_BROWSER === "chromium" ? undefined : "chrome",
    headless: true,
    // The one-time upload consent card (components/UploadConsent.tsx) is
    // pre-accepted so upload tests reach the form directly.
    storageState: base
      ? { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: "snap-upload-consent-v1", value: "1" }] }] }
      : undefined,
  },
});
