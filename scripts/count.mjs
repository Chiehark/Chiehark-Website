import { execFileSync } from "node:child_process";
const dirs = [
  "src",
  "tests",
  "verification",
  "benchmarks",
  "migrations",
  "scripts",
  "astro.config.mjs",
  "cloudflare.config.ts",
  "playwright.config.ts",
  "vitest.config.ts",
];
const data = JSON.parse(
  execFileSync(
    "cloc",
    ["--json", "--quiet", "--force-lang=HTML,astro", "--exclude-ext=json,md", ...dirs],
    { encoding: "utf8" },
  ),
);
console.log(
  JSON.stringify({ cloc: data.header.cloc_version, scope: dirs, counts: data.SUM }, null, 2),
);
