import { account, isSite } from "../../utils/origins";
import type { APIRoute } from "astro";
import { auth, viewer } from "../../server/auth";
import { available } from "../../server/posts";
import { deny, sameSite, sendMail, settings, sql, batch } from "../../server/db";
import { action, permitted, sensitive } from "../../server/policy";
import { confirm } from "../../server/confirmation";
import { impact, personal, erase } from "../../server/lifecycle";
import { translate } from "../../server/translation";

const done = (changes: number) => (changes ? Response.json({ ok: true }) : deny(409));
export const POST: APIRoute = async ({ request }) => {
  if (!sameSite(request) || !request.headers.get("content-type")?.startsWith("application/json"))
    return deny();
  const me = await viewer(request);
  if (!me) return deny(401);
  const raw = (await request.json().catch(() => null)) as any;
  const a = action.safeParse(raw).data;
  if (!a) return deny(400);
  if (!permitted(a, me.role)) return deny();
  const id = me.id;
  const online = isSite(new URL(request.url).origin);
  const lang = me.lang === "en" ? "en" : "zh";
  try {
    if (sensitive(a)) {
      const pending = await confirm(me, a, raw.code, raw.newCode);
      if (pending) return pending;
    }
    const update = async (q: string, ...args: unknown[]) =>
      done((await sql(q, ...args).run()).meta.changes);
    switch (a.op) {
      case "profile":
        return update(
          "UPDATE user SET name=?,image=CASE WHEN ? IS NULL THEN image ELSE nullif(?,'') END,updatedAt=datetime('now') WHERE id=?",
          a.name,
          a.image ?? null,
          a.image ?? null,
          id,
        );
      case "preference":
        return update(
          "INSERT INTO ck_pref(id,lang,theme) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET lang=coalesce(excluded.lang,lang),theme=coalesce(excluded.theme,theme)",
          id,
          a.lang ?? null,
          a.theme ?? null,
        );
      case "save": {
        if (!a.saved) {
          await sql("DELETE FROM ck_saved WHERE user_id=? AND article=?", id, a.article).run();
          return done(1);
        }
        return update(
          "INSERT INTO ck_saved(user_id,article) SELECT ?,? WHERE " +
            available +
            " ON CONFLICT(user_id,article) DO UPDATE SET created=created",
          id,
          a.article,
          a.article,
        );
      }
      case "comment":
        return update(
          `INSERT INTO _emdash_comments(id,collection,content_id,parent_id,author_name,author_email,author_user_id,body,status)
    SELECT ?,'posts',?,?,?,'',?,?,'approved' WHERE ${available}
    AND (? IS NULL OR EXISTS(SELECT 1 FROM _emdash_comments WHERE id=? AND content_id=? AND status='approved'))`,
          crypto.randomUUID(),
          a.article,
          a.parent,
          me.name || "Member",
          id,
          a.body,
          a.article,
          a.parent,
          a.parent,
          a.article,
        );
      case "remove":
        return update(
          "UPDATE _emdash_comments SET status='trash',body='',author_name='Anonymous',author_email='',author_user_id=NULL WHERE id=? AND (author_user_id=? OR ?>=40)",
          a.id,
          id,
          me.role,
        );
      case "translate": {
        const c = await sql(
          "SELECT body,content_id FROM _emdash_comments WHERE id=? AND status='approved'",
          a.id,
        ).first<{ body: string; content_id: string }>();
        if (!c || !(await sql("SELECT 1 WHERE " + available, c.content_id).first()))
          return deny(404);
        const translated = await translate(
          c.body,
          /\p{Script=Han}/u.test(c.body) ? "zh" : "en",
          a.lang,
        );
        if (
          !(await sql(
            "SELECT 1 FROM _emdash_comments WHERE id=? AND body=? AND status='approved' AND " +
              available,
            a.id,
            c.body,
            c.content_id,
          ).first())
        )
          return deny(409);
        return Response.json({ translated });
      }
      case "review":
        return update(
          `INSERT OR REPLACE INTO ck_review(entry,owner,version,revision,title,content)
    SELECT id,author_id,version,draft_revision_id,title,content FROM ec_posts WHERE id=? AND author_id=? AND version=? AND status='draft' AND deleted_at IS NULL`,
          a.id,
          id,
          a.version,
        );
      case "withdraw":
        return update("DELETE FROM ck_review WHERE entry=? AND owner=?", a.id, id);
      case "retry":
        return update("DELETE FROM ck_translation WHERE result IS NULL AND entry=?", a.id);
      case "invite": {
        const nonce = crypto.randomUUID();
        const r = await sql(
          `INSERT INTO ck_invite(email,role,issuer,expires,nonce)
     SELECT ?,?,?,unixepoch()+604800,? WHERE NOT EXISTS(SELECT 1 FROM users WHERE email=?)
     ON CONFLICT(email) DO UPDATE SET role=excluded.role,issuer=excluded.issuer,expires=excluded.expires,nonce=excluded.nonce,claimed=NULL WHERE claimed IS NULL OR NOT EXISTS(SELECT 1 FROM users WHERE email=excluded.email)`,
          a.email,
          a.role,
          id,
          nonce,
          a.email,
        ).run();
        if (!r.meta.changes) return deny(409);
        try {
          await sendMail(
            a.email,
            "Chiehark · 加入邀请 · Invitation",
            "使用受邀邮箱登录。Sign in with your invited email within 7 days.\n" +
              (online
                ? account + "/" + lang + "/invite/?key="
                : settings.BETTER_AUTH_URL + "/account/invite?key=") +
              nonce,
          );
        } catch (error) {
          await sql("DELETE FROM ck_invite WHERE nonce=? AND claimed IS NULL", nonce).run();
          throw error;
        }
        return done(1);
      }
      case "cancelInvite":
        return update("DELETE FROM ck_invite WHERE email=? AND claimed IS NULL", a.email);
      case "cancelConfirmation":
        await sql(
          "DELETE FROM ck_confirmation WHERE user_id=? AND session_id=? AND substr(operation,1,65)=?",
          id,
          me.sessionId,
          a.challenge + ":",
        ).run();
        return done(1);
      case "member": {
        const result = await batch(
          sql(
            "UPDATE users SET role=?,disabled=? WHERE id=? AND EXISTS(SELECT 1 FROM user WHERE id=?)",
            a.role,
            +a.disabled,
            a.id,
            a.id,
          ),
          sql("DELETE FROM session WHERE userId=? AND ?=1", a.id, +a.disabled),
          sql("DELETE FROM ck_confirmation WHERE user_id=?", a.id),
        );
        return done(result[0].meta.changes);
      }
      case "revoke":
        return update("DELETE FROM session WHERE userId=? AND id=?", id, a.id);
      case "link":
        return auth().api.linkSocialAccount({
          body: {
            provider: a.provider,
            callbackURL: online ? account + "/" + lang + "/?tab=security" : "/account?tab=security",
          },
          headers: request.headers,
          asResponse: true,
        });
      case "passkey":
        return update("DELETE FROM passkey WHERE userId=? AND id=?", id, a.id);
      case "unlink":
        return update("DELETE FROM account WHERE userId=? AND id=?", id, a.id);
      case "email": {
        await batch(
          sql(
            "DELETE FROM verification WHERE instr(lower(value),?)>0 OR instr(lower(value),?)>0",
            me.email,
            a.email,
          ),
          sql(
            "UPDATE user SET email=?,emailVerified=1,updatedAt=datetime('now') WHERE id=?",
            a.email,
            id,
          ),
          sql("DELETE FROM session WHERE userId=? AND id<>?", id, me.sessionId),
          sql("DELETE FROM ck_confirmation WHERE user_id=?", id),
        );
        return done(1);
      }
      case "export":
        return Response.json(await personal(id));
      case "impact":
        return Response.json(await impact(id));
      case "delete":
        return done(+(await erase(id, a.keepPosts, a.keepComments, a.snapshot)));
    }
  } catch (error) {
    const message = String(error);
    if (message.includes("Last administrator"))
      return Response.json(
        { message: "请先指定另一位管理员。Assign another administrator first." },
        { status: 409 },
      );
    if (message.includes("unavailable") || message.includes("not configured"))
      return Response.json({ message: "服务尚未配置。Service unavailable." }, { status: 503 });
    return Response.json(
      { message: "操作失败，请刷新并重试。Please refresh and try again." },
      { status: 409 },
    );
  }
};
