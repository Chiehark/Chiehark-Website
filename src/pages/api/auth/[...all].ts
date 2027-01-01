import { verifyLogin } from "../../../server/turnstile";
import { account, blog } from "../../../utils/origins";
import type { APIRoute } from "astro";
import { auth, viewer } from "../../../server/auth";
import { deny, sameSite, settings } from "../../../server/db";
const open = new Set([
  "sign-in/magic-link",
  "magic-link/verify",
  "sign-in/social",
  "callback/google",
  "callback/github",
  "get-session",
  "passkey/generate-authenticate-options",
  "passkey/verify-authentication",
  "sign-out",
]);
const enrolled = new Set([
  "passkey/generate-register-options",
  "passkey/verify-registration",
  "passkey/list-user-passkeys",
  "list-accounts",
  "list-sessions",
]);
export const ALL: APIRoute = async ({ params, request, url }) => {
  if (
    settings.BETTER_AUTH_URL === account &&
    url.origin === blog &&
    params.all === "sign-out" &&
    request.method === "POST" &&
    sameSite(request)
  )
    return auth().api.signOut({ headers: request.headers, asResponse: true });
  if (
    url.origin !== settings.BETTER_AUTH_URL ||
    !["GET", "POST"].includes(request.method) ||
    (request.method === "POST" && !sameSite(request))
  )
    return deny();
  const path = params.all || "";
  if (!open.has(path) && (!enrolled.has(path) || !(await viewer(request)))) return deny();
  if (path === "sign-in/magic-link" && settings.BETTER_AUTH_URL === account) {
    if (
      request.method !== "POST" ||
      !(await verifyLogin(request.headers.get("cf-turnstile-response"), settings.TURNSTILE_SECRET))
    )
      return Response.json({ error: "CHALLENGE_REQUIRED" }, { status: 403 });
  }
  return auth().handler(request);
};
