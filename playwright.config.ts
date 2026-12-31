import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 100000,
  use: {
    baseURL: "http://localhost:4321",
    channel: process.env.CI ? "chromium" : "chrome",
    headless: true,
    trace: "off",
    screenshot: "off",
  },
});
