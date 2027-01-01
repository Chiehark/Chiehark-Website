// Run with a fresh local preview and the default bilingual fixtures.
import { chromium } from "@playwright/test";
import { login, origin } from "../tests/local.mjs";

const cookie = await login("admin@example.test");
const i = cookie.indexOf("=");
const browser = await chromium.launch({ channel: process.env.CI ? "chromium" : "chrome" });
try {
  const page = await browser.newPage({ baseURL: origin });
  await page
    .context()
    .addCookies([
      { url: origin, name: cookie.slice(0, i), value: cookie.slice(i + 1), httpOnly: true },
    ]);
  await page.addInitScript(() => {
    const data = (window.metrics = { cls: 0, ready: 0 });
    new PerformanceObserver((list) => {
      for (const row of list.getEntries()) if (!row.hadRecentInput) data.cls += row.value;
    }).observe({ type: "layout-shift", buffered: true });
    const obs = new MutationObserver(() => {
      if (
        !document.querySelector('chiehark-tasks a[href*="members"]') ||
        !document.querySelector('main a[href*="/content/posts/"]:not([href$="new"])') ||
        !Array.from(document.querySelectorAll("main h2")).some((h) =>
          /概览|Overview/.test(h.textContent),
        )
      )
        return;
      obs.disconnect();
      requestAnimationFrame(() => (data.ready = performance.now()));
    });
    obs.observe(document, { subtree: true, childList: true });
  });
  const samples = [];
  for (let i = 0; i <= 24; i++) {
    await page.goto("/_emdash/admin/", { waitUntil: "commit" });
    await page.locator('chiehark-tasks a[href*="members"]').waitFor();
    await page
      .locator("main h2")
      .filter({ hasText: /概览|Overview/ })
      .waitFor();
    await page.locator('main a[href*="/content/posts/"]:not([href$="new"])').first().waitFor();
    await page.waitForFunction(() => window.metrics.ready > 0);
    await page.waitForTimeout(i ? 160 : 650);
    if (i) samples.push(await page.evaluate(() => window.metrics));
  }
  const p95 = (k) =>
    samples.map((row) => row[k]).sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
  console.log(
    JSON.stringify({
      browser: browser.version(),
      readyP95: p95("ready"),
      clsP95: p95("cls"),
      samples,
    }),
  );
} finally {
  await browser.close();
}
