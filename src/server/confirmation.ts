import { sql, sendMail, batch } from "./db";
import type { Viewer } from "./auth";
import type { Action } from "./policy";
export async function digest(data: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data))),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function confirm(user: Viewer, action: Action, code?: string, newCode?: string) {
  const op = await digest(JSON.stringify([user.role, user.email, action]));
  if (!code) {
    const checks = [];
    for (const email of action.op === "email" ? [user.email, action.email] : [user.email]) {
      const token = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
      const hash = await digest(token);
      checks.push(
        sql(
          "INSERT INTO ck_confirmation VALUES(?,?,?,?,unixepoch()+300)",
          hash,
          user.id,
          user.sessionId,
          op + ":" + email,
        ),
      );
      await sendMail(
        email,
        "Chiehark · 确认操作 · Confirm " + action.op,
        "验证码 · Verification code\n" +
          token +
          "\n5 分钟内有效。Expires in 5 minutes. Never share this code.",
      );
    }
    await batch(
      sql(
        "DELETE FROM ck_confirmation WHERE session_id=? AND substr(operation,1,65)=?",
        user.sessionId,
        op + ":",
      ),
      ...checks,
    );
    return Response.json({ confirm: true, challenge: op, second: action.op === "email" });
  }
  const consume = async (value: string, email: string) =>
    sql(
      "DELETE FROM ck_confirmation WHERE id=? AND session_id=? AND user_id=? AND operation=? AND expires>unixepoch() AND EXISTS(SELECT 1 FROM users WHERE id=? AND role=? AND disabled=0) RETURNING id",
      await digest(value),
      user.sessionId,
      user.id,
      op + ":" + email,
      user.id,
      user.role,
    ).first();
  if (
    !(await consume(code, user.email)) ||
    (action.op === "email" && !(await consume(newCode || "", action.email)))
  )
    return Response.json(
      { message: "验证已失效，请重新发起操作。Verification expired." },
      { status: 403 },
    );
  return null;
}
