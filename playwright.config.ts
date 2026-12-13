import { defineConfig } from "@playwright/test";
import { availableParallelism } from "node:os";

// V165 PR 3 (§3-2): Playwright never starts a server here any more. Every entry goes through
// scripts/run-playwright.mjs, which builds into dist-qa/<runId>, serves it on an ephemeral
// 127.0.0.1 port and passes QA_BASE_URL / QA_OUTPUT_DIR in the environment. This removes the
// fixed :1437 / dist-qa race between parallel runs (ERR_ADDRESS_IN_USE) and keeps each run's
// failure artifacts in its own result directory.
const baseURL = process.env.QA_BASE_URL;
if (!baseURL) {
  throw new Error(
    "QA_BASE_URL is not set: run Playwright through the launcher (npm.cmd run test:visual / " +
      "npm.cmd run screenshot:public / node scripts/run-playwright.mjs).",
  );
}
const outputDir = process.env.QA_OUTPUT_DIR;
if (!outputDir) {
  throw new Error(
    "QA_OUTPUT_DIR is not set: run Playwright through the launcher so each run keeps its own " +
      "result directory (and its failure screenshots).",
  );
}

const localWorkers = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)));

export default defineConfig({
  // V165 PR 3 E2: three layers under tests/e2e (core / visual / regression) plus the @manual specs.
  // CORE (every PR) runs core + visual; FULL adds regression; manual is the published screenshots.
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/support/global-setup.ts",
  // V165 PR 3 E2: with several projects Playwright would append "-<project>" to every snapshot
  // name. The 27 approved baselines keep their names, so the template is pinned to the old shape.
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{-snapshotSuffix}{ext}",
  outputDir,
  fullyParallel: true,
  // CI (windows-latest, 4 vCPU) runs two workers. Measured on that runner: see PR #166.
  workers: process.env.CI ? 2 : localWorkers,
  // An explicit project keeps --workers from inheriting a per-project cap.
  projects: [
    { name: "core", testDir: "./tests/e2e/core" },
    {
      name: "visual",
      testDir: "./tests/e2e/visual",
      // Baselines use the mountain scene. Core tests cover the randomized default.
      use: {
        storageState: {
          cookies: [],
          origins: [{
            origin: new URL(baseURL).origin,
            localStorage: [{ name: "life-launcher-v2-display-v1", value: '{"scene":0,"randomScene":false}' }],
          }],
        },
      },
    },
    { name: "regression", testDir: "./tests/e2e/regression" },
    { name: "manual", testDir: "./tests/e2e/manual" },
  ],
  use: {
    baseURL,
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    // V165 PR 3 (§3-2): a failed run keeps its trace and its failure screenshot in QA_OUTPUT_DIR.
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
