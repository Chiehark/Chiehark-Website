import { allowedOrigin } from "../utils/origins";
import { env } from "cloudflare:workers";

export const settings = env as Cloudflare.Env & {
  TURNSTILE_SECRET?: string;
  CK_SETUP_KEY?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  LOCAL_MAILBOX?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
  AI?: Ai;
};
export const sql = (query: string, ...args: unknown[]) => settings.DB.prepare(query).bind(...args);
export const rows = async <T = Record<string, unknown>>(query: string, ...args: unknown[]) =>
  (await sql(query, ...args).all<T>()).results;
export const batch = (...statements: D1PreparedStatement[]) => settings.DB.batch(statements);
export const localMailbox = () =>
  settings.LOCAL_MAILBOX === "1" && settings.BETTER_AUTH_URL === "http://localhost:4321";
export async function sendMail(to: string, subject: string, text: string) {
  if (localMailbox()) {
    await sql("INSERT INTO ck_mail(email,subject,body) VALUES (?,?,?)", to, subject, text).run();
  } else {
    if (!settings.EMAIL || !settings.EMAIL_FROM) throw new Error("Email not configured");
    await settings.EMAIL.send({ to, from: settings.EMAIL_FROM, subject, text });
  }
}
export function setupAllowed(request: Request) {
  const key = settings.CK_SETUP_KEY;
  return (
    !!key &&
    key.length >= 32 &&
    request.headers.get("x-setup-key") === key &&
    request.method === "POST" &&
    new URL(request.url).origin === settings.BETTER_AUTH_URL
  );
}
export const deny = (status = 403) =>
  Response.json({ error: { code: "ACCESS_DENIED", message: "Access denied" } }, { status });
export const sameSite = (r: Request) =>
  r.headers.get("origin") === new URL(r.url).origin &&
  allowedOrigin(new URL(r.url).origin, settings.BETTER_AUTH_URL);
