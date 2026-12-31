import { loadEnvFile } from "node:process";
if (!process.env.CK_SETUP_KEY) loadEnvFile(".dev.vars");
const { CK_SETUP_KEY: key, BETTER_AUTH_URL: origin } = process.env;
const email =
  process.argv.slice(2).find((x) => !x.startsWith("--")) ||
  (origin === "http://localhost:4321" ? "admin@example.test" : "");
if (!key || !email || !origin)
  throw Error("Configure CK_SETUP_KEY, BETTER_AUTH_URL and administrator email");
async function send(route, data) {
  const res = await fetch(new URL(route, origin), {
    method: "POST",
    redirect: "error",
    headers: {
      origin,
      "content-type": "application/json",
      "x-emdash-request": "1",
      "x-setup-key": key,
    },
    body: JSON.stringify(data),
  });
  if (res.status === 409 && route.includes("_emdash")) return {};
  if (!res.ok) throw Error(route + " " + res.status + " " + (await res.text()).slice(0, 240));
  return res.json();
}
const result = await send("/_emdash/api/setup", {
  title: "Chiehark Blog",
  tagline: "Life, design & travel",
  includeContent: !process.argv.includes("--empty"),
});
if (result.data?.seedComplete === false) throw Error("Seed incomplete. Repeat setup.");
console.log(await send("/api/bootstrap", { email }));
