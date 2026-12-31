import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 100000,
  use: {
    baseURL: "http://localhost:4321",
    headless: true,
    trace: "off",
    screenshot: "off",
  },
  projects: [
    {
      name: "chrome",
      use: { browserName: "chromium", channel: process.env.CI ? "chromium" : "chrome" },
    },
    // The virtual platform authenticator is provided by Chrome DevTools Protocol.
    { name: "firefox", use: { browserName: "firefox" }, grepInvert: /virtual authenticator/ },
    { name: "webkit", use: { browserName: "webkit" }, grepInvert: /virtual authenticator/ },
  ],
});
