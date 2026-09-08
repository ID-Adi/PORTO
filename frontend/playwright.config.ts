import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  outputDir: "/tmp/porto-experience-tests",
  timeout: 35_000,
  expect: { timeout: 10_000 },
  workers: 2,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100",
    trace: "retain-on-failure",
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : [
        {
          command: "node tests/fixtures/public-backend.mjs",
          port: 4002,
          reuseExistingServer: false,
        },
        {
          command: "pnpm build && pnpm exec next start -p 3100",
          url: "http://localhost:3100",
          env: { NEXT_PUBLIC_BACKEND_URL: "http://127.0.0.1:4002" },
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ],
});
