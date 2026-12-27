import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "test",
  testMatch: "*.spec.mjs",
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: "line",
  use: {
    browserName: "chromium",
    launchOptions: { executablePath: process.env.PAIRMARGIN_CHROMIUM }
  }
})
