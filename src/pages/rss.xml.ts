import type { APIRoute } from "astro";
import { getSiteSettings } from "emdash";
import { feed, language, link } from "../server/posts";

const escape = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const GET: APIRoute = async ({ site, url }) => {
  const origin = site ?? url.origin;
  const lang = language(url.searchParams.get("lang"));
  const [settings, posts] = await Promise.all([getSiteSettings(), feed(lang)]);
  const self = new URL("/rss.xml?lang=" + lang, origin);
  const items = posts.map((post) => {
    const href = escape(new URL(link(lang, post), origin).href);
    return `<item>
      <title>${escape(post.title || "Untitled")}</title>
      <link>${href}</link>
      <guid isPermaLink="false">${escape(post.article)}-${lang}</guid>
      <pubDate>${new Date(post.date).toUTCString()}</pubDate>
      <description>${escape(post.excerpt)}</description>
    </item>`;
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(settings?.title ?? "Chiehark Blog")}</title>
    <description>${escape(settings?.tagline || "Chiehark Blog")}</description>
    <link>${new URL("/" + lang + "/", origin)}</link>
    <atom:link href="${self}" rel="self" type="application/rss+xml"/>
    <language>${lang}</language>
    ${items.join("\n")}
  </channel>
</rss>`,
    {
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
};
