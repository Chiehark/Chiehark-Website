import { account } from "../utils/origins";

export const sitekey = "0x4AAAAAAHMGU7zk7c9EA5oH";
export async function verifyLogin(token: string | null, secret?: string, send = fetch) {
  if (!secret || !token || token.length > 2048 || /\s/.test(token)) return false;
  try {
    const response = await send("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(7000),
      redirect: "manual",
    });
    if (!response.ok) return false;
    const result = (await response.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
    };
    return (
      result.success === true &&
      result.action === "login" &&
      result.hostname === new URL(account).hostname
    );
  } catch {
    return false;
  }
}
