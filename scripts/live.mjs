import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// EmDash reads .emdash/seed.json before the template. Never publish the demo by accident.
const seed = JSON.parse(readFileSync("seed/seed.json", "utf8"));
for (const item of seed.content.posts) item.status = "draft";
mkdirSync(".emdash", { recursive: true });
const file = ".emdash/seed.json";
writeFileSync(file, JSON.stringify(seed), { flag: "wx" });
try {
  execFileSync("npm", ["run", "build"], {
    stdio: "inherit",
    env: { ...process.env, CK_LIVE: "1" },
  });
} finally {
  unlinkSync(file);
}
