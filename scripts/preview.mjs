import "./local.mjs";
import { spawnSync } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";

const result = spawnSync("astro", ["preview", "--background", "--port", "4321"], {
  stdio: "inherit",
});
if (result.status !== 0) process.exit(result.status ?? 1);
for (let i = 0; i < 45; i++) {
  const response = await fetch("http://localhost:4321/_emdash/api/setup/status").catch(() => null);
  if (response?.status === 403) break;
  if (i === 44) throw Error("Local preview did not become ready");
  await pause(1000);
}
await import("./setup.mjs");
