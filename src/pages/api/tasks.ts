import type { APIRoute } from "astro";
import { viewer } from "../../server/auth";
import { deny, rows } from "../../server/db";
export const GET: APIRoute = async ({ request }) => {
  const me = await viewer(request);
  if (!me || me.role < 20) return deny();
  const role = me.role;
  const tasks =
    role < 40
      ? await rows(
          `SELECT p.id, coalesce(json_extract(r.data,'$.title'),p.title,p.slug) title,p.version,s.entry IS NOT NULL submitted
  FROM ec_posts p LEFT JOIN revisions r ON p.draft_revision_id=r.id LEFT JOIN ck_review s ON s.entry=p.id
  WHERE p.deleted_at IS NULL AND (p.status='draft' OR p.draft_revision_id IS NOT NULL) AND p.author_id=? ORDER BY p.updated_at DESC LIMIT 8`,
          me.id,
        )
      : role === 40
        ? await rows(`SELECT p.id,coalesce(json_extract(r.data,'$.title'),p.title) title,p.version FROM ck_review s JOIN ec_posts p ON p.id=s.entry LEFT JOIN revisions r ON r.id=p.draft_revision_id
 WHERE p.status='draft' AND p.deleted_at IS NULL AND p.version=s.version AND p.draft_revision_id IS s.revision ORDER BY s.submitted`)
        : await rows(
            `SELECT p.id,p.title,t.attempts FROM ec_posts p LEFT JOIN ck_translation t ON p.id=t.entry WHERE p.deleted_at IS NULL AND ((p.status='scheduled' AND datetime(p.scheduled_at)<datetime('now','-5 minutes')) OR (t.attempts>=4 AND t.result IS NULL AND p.status='published'))`,
          );
  return Response.json({ role, tasks });
};
