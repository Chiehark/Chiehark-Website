import type { APIRoute } from "astro";
import { encode } from "fast-png";
import { viewer } from "../../server/auth";
import { sql, batch, deny, sameSite } from "../../server/db";
import { avatarSize, avatarBytes } from "../../utils/avatar";

// Only generated, immutable identifiers are public. Never accept a user ID.
export const GET: APIRoute = async ({ url }) => {
  const key = url.searchParams.get("id");
  if (!key || !/^[a-f0-9-]{36}$/.test(key)) return deny(404);
  const data = await sql(
    "SELECT png FROM ck_avatar a JOIN users u ON u.id=a.user_id WHERE a.id=? AND u.disabled=0",
    key,
  ).first<ArrayBuffer | number[]>("png");
  return data
    ? new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": "image/png",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      })
    : deny(404);
};

export const PUT: APIRoute = async ({ request }) => {
  if (!sameSite(request)) return deny();
  const user = await viewer(request);
  if (!user) return deny(401);
  if (
    request.headers.get("content-type") !== "application/octet-stream" ||
    request.headers.get("content-length") !== String(avatarBytes)
  )
    return deny(400);
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.byteLength !== avatarBytes) return deny(400);
  const png = encode(
    { width: avatarSize, height: avatarSize, channels: 4, depth: 8, data },
    { zlib: { level: 1 } },
  );
  const key = crypto.randomUUID();
  const image = "/api/avatar?id=" + key;
  await batch(
    sql(
      "INSERT INTO ck_avatar(user_id,id,png) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,png=excluded.png",
      user.id,
      key,
      png,
    ),
    sql("UPDATE user SET image=?,updatedAt=datetime('now') WHERE id=?", image, user.id),
  );
  return Response.json({ image });
};
export const DELETE: APIRoute = async ({ request }) => {
  if (!sameSite(request)) return deny();
  const user = await viewer(request);
  if (!user) return deny(401);
  await sql("UPDATE user SET image=NULL,updatedAt=datetime('now') WHERE id=?", user.id).run();
  return new Response(null, { status: 204 });
};
