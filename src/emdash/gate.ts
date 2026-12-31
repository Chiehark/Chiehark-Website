import { matchInternalMediaKey } from "emdash/media/image-endpoint";
import { defineMiddleware } from "astro:middleware";
import { auth, viewer, type Viewer } from "../server/auth";
import { sameSite, deny, setupAllowed, sql } from "../server/db";
import { ownerScope } from "./scope";

export async function ownsEntry(user: Viewer, collection: string, id: string) {
  if (collection !== "posts" && collection !== "pages") return false;
  return !!(await sql(
    "SELECT 1 FROM ec_" + collection + " WHERE id=? AND (author_id=? OR ?>=40)",
    id,
    user.id,
    user.role,
  ).first());
}
async function mediaVisible(key: string, user: Viewer | null) {
  return sql(
    `SELECT 1 FROM media m WHERE storage_key=? AND (
  ?>=40 OR (?>=20 AND author_id=?) OR EXISTS (
  SELECT 1 FROM (
    SELECT live_revision_id FROM ec_posts WHERE status='published' AND deleted_at IS NULL
    UNION ALL SELECT live_revision_id FROM ec_pages WHERE status='published' AND deleted_at IS NULL
  ) public JOIN revisions r ON r.id=public.live_revision_id, json_tree(r.data) j
  WHERE j.key IN ('id','_ref','storageKey') AND j.atom IN (m.id,m.storage_key)
  ))`,
    key,
    user?.role ?? 0,
    user?.role ?? 0,
    user?.id ?? null,
  ).first();
}

export const onRequest = defineMiddleware(async ({ request, url, redirect }, next) => {
  const raw = url.pathname;
  let p: string;
  try {
    p = decodeURIComponent(raw).replace(/\/+$/, "");
  } catch {
    return deny(400);
  }
  if (p.includes("%") || p.includes("\\") || p.includes("//") || /[\x00-\x1f]/.test(p))
    return deny(400);
  if (p === "/_image") {
    const key = matchInternalMediaKey(url.searchParams.get("href"));
    if (!key) return next();
    if (!(await mediaVisible(key, await viewer(request)))) return deny(404);
    const image = await next();
    image.headers.set("cache-control", "private, no-store");
    return image;
  }
  if (!p.startsWith("/_emdash")) return next();
  if (p === "/_emdash/api/setup" && setupAllowed(request)) return next();
  const api = p.replace(/^\/_emdash\/api\//, "");
  if (
    import.meta.env.DEV &&
    ["typegen", "dev/scheduled-tasks"].includes(api) &&
    request.method === "POST" &&
    url.hostname === "localhost" &&
    !request.headers.has("origin")
  )
    return next();
  if (
    /^(setup|dev|mcp|oauth|comments|auth\/)(\/|$)/.test(api) ||
    (api.startsWith("auth/") && !["auth/me", "auth/mode", "auth/logout"].includes(api))
  )
    return deny();
  if (request.headers.has("authorization") || p.includes("/admin/setup")) return deny();
  const user = await viewer(request);
  if (api.startsWith("media/file/")) {
    if (!(await mediaVisible(api.slice(11), user))) return deny(404);
  } else {
    if (!user || user.role < 20)
      return p.startsWith("/_emdash/admin")
        ? redirect("/account?next=dashboard")
        : deny(user ? 403 : 401);
    if (api === "auth/logout")
      return request.method === "POST" && sameSite(request)
        ? auth().api.signOut({ headers: request.headers, asResponse: true })
        : deny();
    if (p === "/_emdash/admin/users" || p === "/_emdash/admin/settings/security")
      return redirect("/account?tab=" + (p.endsWith("/users") ? "members" : "security"));
    if (
      /^admin\/(users|api-tokens|allowed-domains|oauth-clients|transfer)(\/|$)/.test(api) &&
      request.method !== "GET"
    )
      return deny();
    const publish = api.match(/^content\/posts\/([^/]+)\/(?:publish|schedule)$/);
    if (publish && request.method === "POST" && user.role >= 40) {
      const stale = await sql(
        "SELECT 1 FROM ec_posts p JOIN users u ON p.author_id=u.id WHERE (p.id=? OR p.slug=?) AND u.role=20 AND NOT EXISTS(SELECT 1 FROM ck_review r WHERE r.entry=p.id AND r.version=p.version AND r.revision IS p.draft_revision_id)",
        publish[1],
        publish[1],
      ).first();
      if (stale)
        return Response.json(
          {
            success: false,
            error: {
              code: "RESUBMIT",
              message: "稿件需要重新送审。Please resubmit this revision.",
            },
          },
          { status: 409 },
        );
    }
    if (user.role < 40) {
      const route = api.split("/");
      if (route[0] === "content") {
        if (!["posts", "pages"].includes(route[1])) return deny();
        if (
          route[2] &&
          !["trash", "authors"].includes(route[2]) &&
          !(await ownsEntry(user, route[1], route[2]))
        )
          return deny(404);
        if (["references", "translations"].includes(route[3])) return deny(404);
      } else if (
        route[0] === "media" &&
        route[1] &&
        !["folders", "providers", "upload-url"].includes(route[1])
      ) {
        if (
          !(await sql("SELECT 1 FROM media WHERE id=? AND author_id=?", route[1], user.id).first())
        )
          return deny(404);
      } else if (
        !p.startsWith("/_emdash/admin") &&
        !/^(media|auth|dashboard|calendar|manifest|settings|schema|taxonomies|menus|admin\/bylines|themes|health)(\/|$)/.test(
          api,
        )
      )
        return deny();
    }
  }
  const result =
    user && user.role >= 20 && user.role < 40 ? await ownerScope.run(user.id, next) : await next();
  result.headers.set("cache-control", "private, no-store");
  return result;
});
