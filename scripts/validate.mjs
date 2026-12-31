import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
for (const file of files) {
  if (
    /(^|\/)(\.dev\.vars.*|\.env(?:$|\.(?!example))|\.private|\.cloudflare|\.wrangler|\.astro|brand|test-results|playwright-report)(\/|$)|\.(png|jpg|jpeg|heic|webp|sqlite|pem|log)$/i.test(
      file,
    )
  )
    throw Error("Private file " + file);
  const contents = readFileSync(file, "utf8");
  if (
    /(?:^|\s)emdash_enc_v1_[A-Za-z0-9_-]{43}|data:image\/\w+;base64,|\/Users\/[\w.-]+\/|-----BEGIN [A-Z ]*PRIVATE KEY-----/m.test(
      contents,
    )
  )
    throw Error("Check " + file);
}
console.log("Reviewed " + files.length + " tracked paths for private artifacts.");
