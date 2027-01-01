import { account, blog } from "../utils/origins";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins/magic-link";
import { passkey } from "@better-auth/passkey";
import { settings as e, sql, sendMail } from "./db";

export const invited = (email: string) =>
  sql(
    "SELECT 1 FROM ck_invite WHERE email=? AND claimed IS NULL AND expires>unixepoch()",
    email,
  ).first();
export const providers = () => ({
  ...(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: e.GOOGLE_CLIENT_ID,
          clientSecret: e.GOOGLE_CLIENT_SECRET,
          prompt: "select_account" as const,
        },
      }
    : {}),
  ...(e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET
    ? { github: { clientId: e.GITHUB_CLIENT_ID, clientSecret: e.GITHUB_CLIENT_SECRET } }
    : {}),
});
export function auth() {
  if (!e.BETTER_AUTH_URL || !e.BETTER_AUTH_SECRET)
    throw Error("Chiehark Account is not configured");
  const shared = e.BETTER_AUTH_URL === account;
  return betterAuth({
    appName: "Chiehark Account",
    baseURL: e.BETTER_AUTH_URL,
    secret: e.BETTER_AUTH_SECRET,
    ...(shared
      ? {
          trustedOrigins: [blog, account],
          advanced: {
            ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
            crossSubDomainCookies: { enabled: true, domain: "chiehark.com" },
          },
        }
      : {}),
    database: e.DB,
    socialProviders: providers(),
    account: { accountLinking: { disableImplicitLinking: true } },
    session: { cookieCache: { enabled: false }, expiresIn: 60 * 60 * 24 * 30 },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 80,
      customRules: { "/sign-in/magic-link": { window: 60, max: 5 } },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) =>
            !!user.emailVerified && (await invited(user.email)) ? { data: user } : false,
        },
      },
      session: {
        create: {
          before: async (s) =>
            (await sql("SELECT 1 FROM users WHERE id=? AND disabled=0", s.userId).first())
              ? { data: s }
              : false,
        },
      },
    },
    plugins: [
      passkey({
        rpID: shared ? "chiehark.com" : new URL(e.BETTER_AUTH_URL).hostname,
        rpName: "Chiehark",
        origin: e.BETTER_AUTH_URL,
      }),
      magicLink({
        expiresIn: 900,
        storeToken: "hashed",
        async sendMagicLink({ email, url }) {
          if (
            (await invited(email)) ||
            (await sql("SELECT 1 FROM users WHERE email=lower(?) AND disabled=0", email).first())
          )
            await sendMail(
              email,
              "登录 Chiehark · Sign in",
              "此链接仅可使用一次，15 分钟后失效。\nThis sign-in link expires in 15 minutes.\n" +
                url,
            );
        },
      }),
    ],
  });
}
export type Viewer = {
  id: string;
  name: string;
  email: string;
  role: number;
  image: string | null;
  theme: string | null;
  lang: string | null;
  sessionId: string;
};
const viewers = new WeakMap<Request, Promise<Viewer | null>>();
async function read(r: Request) {
  if (!r.headers.get("cookie")?.includes("better-auth.session_token")) return null;
  const result = await auth().api.getSession({
    headers: r.headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!result) return null;
  return sql(
    "SELECT u.id,u.name,u.email,u.role,u.avatar_url image,p.lang,p.theme,? sessionId FROM users u LEFT JOIN ck_pref p ON u.id=p.id WHERE u.id=? AND u.email=? AND u.disabled=0",
    result.session.id,
    result.user.id,
    result.user.email.toLowerCase(),
  ).first<Viewer>();
}
export function viewer(r: Request) {
  if (!viewers.has(r)) viewers.set(r, read(r));
  return viewers.get(r)!;
}
export async function authenticate(r: Request) {
  const user = await viewer(r);
  if (!user || user.role < 20) throw Error("Membership required");
  return { email: user.email, role: user.role, name: user.name, subject: user.id };
}
