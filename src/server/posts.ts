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
// Rank human versions first. Read only the revision EmDash marked live.
const published = (where = "") => `WITH visible AS (
 SELECT p.id,${group} article,p.slug,p.locale,p.published_at date,u.name,
 r.data source,t.result translation,
 row_number() OVER (PARTITION BY ${group} ORDER BY (p.locale=?1) DESC,p.published_at DESC,p.id) pos
 FROM ec_posts p JOIN revisions r ON r.id=p.live_revision_id
 LEFT JOIN users u ON u.id=p.author_id AND u.disabled=0
 LEFT JOIN ck_translation t ON t.entry=p.id AND t.locale=?1 AND t.revision=p.live_revision_id
 WHERE ${live} ${where}
), versions AS (
 SELECT *,coalesce(translation,source) data FROM visible WHERE pos=1
), articles AS (
 SELECT id,article,slug,locale,date,name,translation IS NOT NULL machine,
 json_extract(data,'$.title') title,coalesce(json_extract(data,'$.excerpt'),'') excerpt,
 coalesce(json_extract(source,'$.topic'),'') topic,coalesce(json_extract(data,'$.content'),'[]') content,
 coalesce(json_extract(source,'$.featured'),0) featured,json_extract(source,'$.featured_image') image FROM versions
)`;
const query = published();
export function list(lang: Lang, params = new URLSearchParams(), savedBy?: string) {
  const args: string[] = [lang],
    filters: string[] = [];
  const q = params.get("q")?.trim().slice(0, 120);
  const topic = params.get("topic")?.slice(0, 100),
    date = params.get("date")?.slice(0, 7);
  if (q) {
    filters.push(
      "instr(lower(title||' '||excerpt||' '||coalesce((select group_concat(atom,' ') from json_tree(content) where key='text'),'')),lower(?))>0",
    );
    args.push(q);
  }
  if (topic) {
    filters.push("article IN (SELECT article FROM visible WHERE json_extract(source,'$.topic')=?)");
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
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.get("page") || "1", 10) || 1));
  return rows<Post & { total: number }>(
    query +
      " SELECT *,count(*) OVER() total FROM articles" +
      (filters.length ? " WHERE " + filters.join(" AND ") : "") +
      " ORDER BY date DESC,id LIMIT 12 OFFSET " +
      (page - 1) * 12,
    ...args,
  );
}
export const facets = (lang: Lang) =>
  rows<{ topic: string; month: string }>(
    query + " SELECT DISTINCT topic,substr(date,1,7) month FROM articles ORDER BY month DESC",
    lang,
  );
export const home = (lang: Lang) =>
  rows<Post>(
    query +
      ` SELECT * FROM articles ORDER BY
    id IS (SELECT id FROM articles WHERE featured=1 ORDER BY date DESC,id LIMIT 1) DESC,
    date DESC,id LIMIT 7`,
    lang,
  );
export const feed = (lang: Lang) =>
  rows<Pick<Post, "slug" | "title" | "excerpt" | "date" | "article">>(
    query + " SELECT slug,title,excerpt,date,article FROM articles ORDER BY date DESC,id LIMIT 20",
    lang,
  );
export const article = (lang: Lang, slug: string) =>
  sql(
    published(`AND ${group}=(SELECT ${group} FROM ec_posts p WHERE p.slug=? AND ${live}
      AND p.live_revision_id IS NOT NULL ORDER BY (p.locale=?1) DESC,p.id LIMIT 1)`) +
      " SELECT *, (SELECT slug FROM visible WHERE locale<>?1 LIMIT 1) otherSlug FROM articles",
    lang,
    slug,
  ).first<Post>();
export const link = (lang: Lang, post: Pick<Post, "slug">) =>
  "/" + lang + "/posts/" + encodeURIComponent(post.slug);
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
