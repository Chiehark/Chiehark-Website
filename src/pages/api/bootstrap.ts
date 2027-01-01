import type { APIRoute } from "astro";
import { account } from "../../utils/origins";
import { localMailbox, setupAllowed, batch, sql, deny, settings } from "../../server/db";
import { z } from "zod";
const files = import.meta.glob<string>("../../../migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const POST: APIRoute = async ({ request }) => {
  if (!setupAllowed(request)) return deny();
  const { email } = z.object({ email: z.email() }).parse(await request.json());
  const setup = await sql("SELECT value FROM options WHERE name='emdash:setup_complete'").first(
    "value",
  );
  if (String(setup) !== "true") return deny(409);
  await sql("CREATE TABLE IF NOT EXISTS ck_schema (name TEXT PRIMARY KEY)").run();
  const existed = !!(await sql(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='ck_invite'",
  ).first());
  const applied = [];
  for (const path of Object.keys(files).sort()) {
    const name = path.split("/").at(-1)!;
    if (await sql("SELECT 1 FROM ck_schema WHERE name=?", name).first()) continue;
    const commands = files[path]
      .trim()
      .split(/;\s*\n\s*\n/)
      .filter(Boolean)
      .map((q) => sql(q));
    if (name === "0001.sql") {
      if (existed) commands.length = 0;
      else {
        if (localMailbox())
          commands.push(sql("CREATE TABLE ck_mail (email TEXT,subject TEXT,body TEXT)"));
        commands.push(
          sql(
            "INSERT INTO ck_invite(email,role,expires,nonce) VALUES(lower(?),50,unixepoch()+604800,?)",
            email,
            crypto.randomUUID(),
          ),
        );
        if (settings.BETTER_AUTH_URL === account)
          commands.push(sql("UPDATE options SET value='false' WHERE name='site:staging'"));
        const dates = [
          ["letter", "08"],
          ["sea", "15"],
          ["night", "22"],
          ["garden", "28"],
        ];
        for (const [slug, d] of dates)
          commands.push(
            sql(
              "UPDATE ec_posts SET published_at=? WHERE slug=? AND status='published' AND author_id IS NULL",
              "2026-12-" + d + "T09:00:00Z",
              slug,
            ),
          );
      }
    }
    await batch(...commands, sql("INSERT INTO ck_schema VALUES (?)", name));
    applied.push(name);
  }
  return Response.json({
    state: "ready",
    administrator: existed ? "unchanged" : "invited",
    applied,
  });
};
