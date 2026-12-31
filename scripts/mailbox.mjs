import { lastMail } from "../tests/local.mjs";
const email = process.argv[2] || "admin@example.test";
if (!email.endsWith("@example.test"))
  throw Error("Only local example.test addresses are supported");
console.log(lastMail(email) ?? "No message. Request a login link first.");
