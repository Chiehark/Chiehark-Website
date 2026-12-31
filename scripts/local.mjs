import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync, readFileSync, appendFileSync } from "node:fs";
if (!existsSync(".dev.vars")) writeFileSync(".dev.vars", "", { mode: 0o600 });
for (const name of [
  "EMDASH_ENCRYPTION_KEY",
  "BETTER_AUTH_SECRET",
  "CK_SETUP_KEY",
  "BETTER_AUTH_URL",
  "LOCAL_MAILBOX",
]) {
  if (!readFileSync(".dev.vars", "utf8").includes(name + "=")) {
    const value =
      name === "BETTER_AUTH_URL"
        ? "http://localhost:4321"
        : name === "LOCAL_MAILBOX"
          ? "1"
          : name === "EMDASH_ENCRYPTION_KEY"
            ? "emdash_enc_v1_" + randomBytes(32).toString("base64url")
            : randomBytes(32).toString("hex");
    appendFileSync(".dev.vars", name + "=" + value + "\n");
  }
}
