import { settings, sql, rows } from "./db";
import { group, live } from "./posts";
import { translatePost, segments } from "./translate";
type Job = { entry: string; revision: string; locale: string; article: string; source: string };
export async function translate(text: string, from: string, to: string) {
  const ai = settings.AI;
  if (!ai) throw Error("Workers AI unavailable");
  const parts = [];
  for (const part of segments(text)) {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const res = await Promise.race([
      ai.run("@cf/meta/m2m100-1.2b", { text: part, source_lang: from, target_lang: to }),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(Error("Translation timeout")), 15000);
      }),
    ]).finally(() => clearTimeout(deadline));
    if (!("translated_text" in res) || !res.translated_text) throw Error("No translation");
    parts.push(res.translated_text);
  }
  return parts.join(to === "en" ? " " : "");
}
const eligible = `${live} AND p.live_revision_id IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM ec_posts h WHERE coalesce(h.translation_group,h.id)=${group} AND h.locale<>p.locale AND h.status='published' AND h.deleted_at IS NULL)`;
export async function maintain() {
  const clean = await rows<{ storage_key: string }>("SELECT storage_key FROM ck_cleanup LIMIT 25");
  if (clean.length) {
    await settings.MEDIA.delete(clean.map((f) => f.storage_key));
    await settings.DB.batch(
      clean.map((f) => sql("DELETE FROM ck_cleanup WHERE storage_key=?", f.storage_key)),
    );
  }
  await sql("DELETE FROM ck_confirmation WHERE expires<=unixepoch()").run();
  if (!settings.AI) return;
  const next = await sql(
    `SELECT p.id entry,p.live_revision_id revision,${group} article,p.locale,r.data source FROM ec_posts p JOIN revisions r ON r.id=p.live_revision_id LEFT JOIN ck_translation t ON t.entry=p.id WHERE ${eligible} AND (t.entry IS NULL OR (t.retry<=unixepoch() AND t.attempts<4 AND t.result IS NULL)) ORDER BY p.published_at LIMIT 1`,
  ).first<Job>();
  if (!next) return;
  const { entry, revision, locale, source } = next,
    target = locale === "zh" ? "en" : "zh";
  const lease = await sql(
    `INSERT INTO ck_translation(entry,revision,locale,retry,attempts)
 SELECT id,live_revision_id,?,unixepoch()+300,1 FROM ec_posts p WHERE id=? AND live_revision_id=? AND ${eligible}
 ON CONFLICT(entry) DO UPDATE SET attempts=attempts+1,retry=unixepoch()+300 WHERE retry<=unixepoch() AND revision=excluded.revision AND result IS NULL AND attempts<4`,
    target,
    entry,
    revision,
  ).run();
  if (!lease.meta.changes) return;
  try {
    const result = await translatePost(JSON.parse(source), (text) =>
      translate(text, locale, target),
    );
    await sql(
      `UPDATE ck_translation SET result=? WHERE entry=? AND revision=? AND result IS NULL AND EXISTS (SELECT 1 FROM ec_posts p WHERE id=? AND p.live_revision_id=? AND ${eligible})`,
      JSON.stringify(result),
      entry,
      revision,
      entry,
      revision,
    ).run();
  } catch {
    console.warn("Translation failed, see Dashboard for retry status");
  }
}
