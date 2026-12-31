import { sql, rows, batch } from "./db";
import { digest } from "./confirmation";
// A changed selection can contain the same number of items. Compare identities
// and revision markers again inside the deletion batch, before any writes.
const inventory = `json_array(
 (SELECT json_group_array(json_array(id,version,status,updated_at,draft_revision_id,live_revision_id,deleted_at) ORDER BY id) FROM ec_posts WHERE author_id=?1),
 (SELECT json_group_array(json_array(id,version,status,updated_at,draft_revision_id,live_revision_id,deleted_at) ORDER BY id) FROM ec_pages WHERE author_id=?1),
 (SELECT json_group_array(json_array(id,status,updated_at) ORDER BY id) FROM _emdash_comments WHERE author_user_id=?1),
 (SELECT json_group_array(json_array(id,content_hash) ORDER BY id) FROM media WHERE author_id=?1),
 (SELECT json_group_array(article ORDER BY article) FROM ck_saved WHERE user_id=?1))`;
async function inspect(id: string) {
  const data = await sql(
    `SELECT ${inventory} refs,
 (SELECT count(*) FROM ec_posts WHERE author_id=?1 AND status='published' AND deleted_at IS NULL) AS posts,
 (SELECT count(*) FROM ec_pages WHERE author_id=?1 AND status='published' AND deleted_at IS NULL) AS pages,
 (SELECT count(*) FROM _emdash_comments WHERE author_user_id=?1) AS comments,
 (SELECT count(*) FROM ec_posts WHERE author_id=?1)+(SELECT count(*) FROM ec_pages WHERE author_id=?1) AS entries,
 (SELECT count(*) FROM media WHERE author_id=?1) AS media,
 (SELECT count(*) FROM ck_saved WHERE user_id=?1) AS saved`,
    id,
  ).first<
    Record<"posts" | "pages" | "comments" | "media" | "entries" | "saved", number> & {
      refs: string;
    }
  >();
  if (!data) throw Error("Missing data");
  const { refs, ...counts } = data;
  return { refs, preview: { ...counts, snapshot: await digest(JSON.stringify([id, refs])) } };
}
export async function impact(id: string) {
  return (await inspect(id)).preview;
}
export async function personal(id: string) {
  const selects = {
    account: "SELECT id,name,email,image,createdAt,updatedAt FROM user WHERE id=?",
    preferences: "SELECT lang,theme FROM ck_pref WHERE id=?",
    logins: "SELECT providerId,createdAt FROM account WHERE userId=?",
    passkeys: "SELECT name,createdAt,deviceType FROM passkey WHERE userId=?",
    sessions: "SELECT createdAt,expiresAt,userAgent FROM session WHERE userId=?",
    bookmarks: "SELECT article,created FROM ck_saved WHERE user_id=?",
    comments: "SELECT id,body,content_id,created_at FROM _emdash_comments WHERE author_user_id=?",
    posts:
      "SELECT id,slug,locale,title,content,excerpt,topic,status FROM ec_posts WHERE author_id=?",
    pages: "SELECT id,slug,locale,title,content,status FROM ec_pages WHERE author_id=?",
    versions: "SELECT collection,entry_id,data,created_at FROM revisions WHERE author_id=?",
    media: "SELECT id,filename,caption,alt,size FROM media WHERE author_id=?",
  };
  return Object.fromEntries(
    await Promise.all(Object.entries(selects).map(async ([name, q]) => [name, await rows(q, id)])),
  );
}
export async function erase(
  id: string,
  keepPosts: boolean,
  keepComments: boolean,
  snapshot: string,
) {
  const { preview, refs } = await inspect(id);
  if (preview.snapshot !== snapshot) return false;
  // The unique options key turns a stale preview into an atomic rollback.
  const ops = [
    sql(
      `INSERT INTO options(name,value) SELECT 'emdash:setup_complete','true' WHERE ${inventory}!=?2`,
      id,
      refs,
    ),
    sql(
      "UPDATE users SET disabled=1,role=10,email=?||'@deleted.invalid',name='Anonymous',avatar_url=NULL,data=NULL WHERE id=?",
      crypto.randomUUID(),
      id,
    ),
    sql("DELETE FROM ck_review WHERE owner=?", id),
    sql("DELETE FROM _emdash_entry_locks WHERE user_id=?", id),
    sql("DELETE FROM ck_invite WHERE claimed=? OR (issuer=? AND claimed IS NULL)", id, id),
    sql(
      "DELETE FROM verification WHERE instr(lower(value),(SELECT lower(email) FROM user WHERE id=?))>0",
      id,
    ),
    sql(
      "UPDATE _emdash_comments SET author_user_id=NULL, author_name='Anonymous',author_email='',ip_hash=NULL,user_agent=NULL,moderation_metadata=NULL,body=CASE WHEN ?=1 THEN body ELSE '' END,status=CASE WHEN ?=1 THEN status ELSE 'trash' END WHERE author_user_id=?",
      +keepComments,
      +keepComments,
      id,
    ),
    sql(
      "UPDATE _emdash_bylines SET display_name='Anonymous',bio=NULL,website_url=NULL,avatar_media_id=NULL,user_id=NULL WHERE user_id=?",
      id,
    ),
    sql("DELETE FROM _emdash_editorial_comments WHERE author_id=?", id),
  ];
  for (const type of ["posts", "pages"]) {
    const table = "ec_" + type;
    const owned = "SELECT id FROM " + table + " WHERE author_id=?";
    const removed =
      owned + (keepPosts ? " AND (status!='published' OR deleted_at IS NOT NULL)" : "");
    for (const [t, field] of [
      ["_emdash_seo", "content_id"],
      ["_emdash_content_bylines", "content_id"],
      ["content_taxonomies", "entry_id"],
      ["_emdash_editorial_threads", "entry_id"],
      ["_emdash_fts_" + type, "id"],
    ]) {
      ops.push(sql("DELETE FROM " + t + " WHERE " + field + " IN (" + removed + ")", id));
    }
    ops.push(
      sql("UPDATE " + table + " SET draft_revision_id=NULL WHERE author_id=?", id),
      sql(
        "DELETE FROM revisions WHERE collection=? AND entry_id IN (" +
          owned +
          ") AND id NOT IN (SELECT live_revision_id FROM " +
          table +
          " WHERE live_revision_id IS NOT NULL)",
        type,
        id,
      ),
      sql("DELETE FROM " + table + " WHERE id IN (" + removed + ")", id),
      sql(
        "DELETE FROM revisions WHERE collection=? AND entry_id NOT IN (SELECT id FROM " +
          table +
          ") AND author_id=?",
        type,
        id,
      ),
      sql("UPDATE " + table + " SET author_id=NULL,primary_byline_id=NULL WHERE author_id=?", id),
    );
  }
  ops.push(
    sql("UPDATE revisions SET author_id=NULL,edited_by=NULL WHERE author_id=?", id),
    sql(
      "UPDATE media SET author_id=NULL WHERE author_id=? AND EXISTS(SELECT 1 FROM revisions r,json_tree(r.data) j WHERE j.key IN ('id','storageKey','_ref') AND j.atom IN(media.id,media.storage_key))",
      id,
    ),
    sql("INSERT OR IGNORE INTO ck_cleanup SELECT storage_key FROM media WHERE author_id=?", id),
    sql("DELETE FROM media WHERE author_id=?", id),
    sql("DELETE FROM user WHERE id=?", id),
  );
  await batch(...ops);
  return true;
}
