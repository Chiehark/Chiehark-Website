import { rows, sql } from "./db";
export type Lang = "zh" | "en";
export const language = (value?: string | null): Lang => (value === "en" ? "en" : "zh");
export type Post = {
  id: string;
  article: string;
  slug: string;
  locale: Lang;
  title: string;
  topic: string;
  excerpt: string;
  content: string;
  featured: number;
  image: string | null;
  date: string;
  name: string | null;
  machine: number;
  otherSlug?: string;
};
export const live = "p.status='published' AND p.deleted_at IS NULL";
export const group = "coalesce(p.translation_group,p.id)";
export const available = "EXISTS (SELECT 1 FROM ec_posts p WHERE " + live + " AND " + group + "=?)";
// Rank only revision pointers. Carrying entire post bodies through both window
// functions makes the cost of pagination depend on the size of every article.
const published = (where = "") => `WITH visible AS (
 SELECT p.id,${group} article,p.slug,p.locale,p.published_at date,p.author_id,p.live_revision_id rev,
 row_number() OVER (PARTITION BY ${group} ORDER BY (p.locale=?1) DESC,p.published_at DESC,p.id) pos
 FROM ec_posts p JOIN revisions r ON r.id=p.live_revision_id
 WHERE ${live} ${where}
), versions AS (SELECT * FROM visible WHERE pos=1)`;
const query = published();
const joinText = `JOIN revisions r ON r.id=v.rev
 LEFT JOIN ck_translation t ON t.entry=v.id AND t.locale=?1 AND t.revision=v.rev`;
const data = "coalesce(t.result,r.data)";
const title = `json_extract(${data},'$.title')`;
const excerpt = `coalesce(json_extract(${data},'$.excerpt'),'')`;
const content = `coalesce(json_extract(${data},'$.content'),'[]')`;
const topicField = "coalesce(json_extract(r.data,'$.topic'),'')";
const featured = "coalesce(json_extract(r.data,'$.featured'),0)";
const order = "v.date DESC,v.id";
const cards = (page: string, extra = "", sort = order) => `
 SELECT v.id,v.article,v.slug,v.locale,v.date,u.name,t.result IS NOT NULL machine,
 ${title} title,${excerpt} excerpt,${topicField} topic,${content} content,
 ${featured} featured,json_extract(r.data,'$.featured_image') image${extra}
 FROM (${page}) v ${joinText}
 LEFT JOIN users u ON u.id=v.author_id AND u.disabled=0 ORDER BY ${sort}`;
export function list(lang: Lang, params = new URLSearchParams(), savedBy?: string) {
  const args: string[] = [lang],
    filters: string[] = [];
  const q = params.get("q")?.trim().slice(0, 120);
  const topic = params.get("topic")?.slice(0, 100),
    date = params.get("date")?.slice(0, 7);
  if (topic) {
    filters.push(
      "article IN (SELECT article FROM visible JOIN revisions r ON r.id=rev WHERE json_extract(r.data,'$.topic')=?)",
    );
    args.push(topic);
  }
  for (const name of ["category", "tag"]) {
    const term = params.get(name);
    if (!term) continue;
    filters.push(`article IN (SELECT v.article FROM visible v JOIN content_taxonomies c
      ON c.entry_id=v.id AND c.collection='posts' JOIN taxonomies t ON c.taxonomy_id=t.id
      WHERE t.name=? AND t.slug=?)`);
    args.push(name, term);
  }
  if (date) {
    filters.push("substr(date,1," + (date.length === 4 ? 4 : 7) + ")=?");
    args.push(date);
  }
  if (savedBy) {
    filters.push("article IN (SELECT article FROM ck_saved WHERE user_id=?)");
    args.push(savedBy);
  }
  if (q) {
    filters.push(
      `instr(lower(${title}||' '||${excerpt}||' '||coalesce((select group_concat(atom,' ') from json_tree(${content}) where key='text'),'')),lower(?))>0`,
    );
    args.push(q);
  }
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.get("page") || "1", 10) || 1));
  const results = `SELECT v.*,count(*) OVER() total FROM versions v ${q ? joinText : ""}
    ${filters.length ? "WHERE " + filters.join(" AND ") : ""}
    ORDER BY ${order} LIMIT 12 OFFSET ${(page - 1) * 12}`;
  return rows<Post & { total: number }>(query + cards(results, ",v.total"), ...args);
}
export const facets = (lang: Lang) =>
  rows<{ topic: string; month: string }>(
    query +
      ` SELECT DISTINCT ${topicField} topic,substr(date,1,7) month FROM versions v JOIN revisions r ON r.id=v.rev ORDER BY month DESC`,
    lang,
  );
export const home = (lang: Lang) => {
  const sort = "lead DESC," + order;
  return rows<Post>(
    query +
      cards(
        `SELECT v.*,v.id IS (SELECT v.id FROM versions v JOIN revisions r ON r.id=v.rev
       WHERE ${featured}=1 ORDER BY ${order} LIMIT 1) lead FROM versions v ORDER BY ${sort} LIMIT 7`,
        "",
        sort,
      ),
    lang,
  );
};
export const feed = (lang: Lang) =>
  rows<Pick<Post, "slug" | "title" | "excerpt" | "date" | "article">>(
    query +
      ` SELECT v.slug,${title} title,${excerpt} excerpt,v.date,v.article
    FROM (SELECT * FROM versions v ORDER BY ${order} LIMIT 20) v ${joinText} ORDER BY ${order}`,
    lang,
  );
export const article = (lang: Lang, slug: string) =>
  sql(
    published(`AND ${group}=(SELECT ${group} FROM ec_posts p WHERE p.slug=? AND ${live}
      AND p.live_revision_id IS NOT NULL ORDER BY (p.locale=?1) DESC,p.id LIMIT 1)`) +
      cards(
        "SELECT * FROM versions",
        ", (SELECT slug FROM visible WHERE locale<>?1 LIMIT 1) otherSlug",
      ),
    lang,
    slug,
  ).first<Post>();
export const link = (lang: Lang, post: Pick<Post, "slug">) =>
  "/" + lang + "/posts/" + encodeURIComponent(post.slug) + "/";
export function cover(post: Post) {
  const img = post.image && JSON.parse(post.image);
  if (img?.meta?.storageKey) return "/_emdash/api/media/file/" + img.meta.storageKey;
  if (img?.src && /^(https:\/\/|\/_emdash\/api\/media\/file\/)/.test(img.src)) return img.src;
  if (["garden", "letter", "night", "sea"].includes(post.slug)) return "/art/" + post.slug + ".svg";
  return "/art/" + ["garden", "night", "sea"][post.id.charCodeAt(post.id.length - 1) % 3] + ".svg";
}
export function meta(post: Post, lang: Lang) {
  const length = JSON.parse(post.content)
    .map((b: any) => b.children?.map((s: any) => s.text).join(""))
    .join(" ").length;
  const date = post.date
    ? new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(post.date))
    : "";
  const minutes = Math.max(1, Math.ceil(length / (lang === "zh" ? 360 : 1100)));
  return [date, lang === "zh" ? minutes + " 分钟阅读" : minutes + " min read"]
    .filter(Boolean)
    .join("  ·  ");
}
