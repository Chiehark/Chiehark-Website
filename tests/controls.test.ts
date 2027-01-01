import { socialProfiles } from "../src/utils/social";
import { test, expect } from "vitest";
import * as fc from "fast-check";
import { verifyLogin } from "../src/server/turnstile";
import { crop } from "../src/utils/avatar";
import { account, blog, destination } from "../src/utils/origins";

test("only completed Siteverify login checks on the account host authorize email", async () => {
  const host = new URL(account).hostname;
  const good = { success: true, hostname: host, action: "login" };
  let sent = 0;
  const respond = async () => {
    sent++;
    return Response.json(good);
  };
  for (const token of [null, "", "a b", "x".repeat(2049)])
    expect(await verifyLogin(token, "test", respond)).toBe(false);
  expect(await verifyLogin("x", undefined, respond)).toBe(false);
  expect(sent).toBe(0);
  expect(await verifyLogin("x".repeat(2048), "test", respond)).toBe(true);
  for (const send of [
    async () => {
      throw Error();
    },
    async () => new Response(""),
    async () => Response.redirect("https://example.test/", 302),
    async () => Response.json(good, { status: 503 }),
    async () => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] }),
  ])
    expect(await verifyLogin("x", "test", send)).toBe(false);
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(true, false, 1, "true", null),
      fc.oneof(fc.constantFrom(host, "localhost", "chiehark.com", host + ".test"), fc.string()),
      fc.oneof(fc.constant("login"), fc.string()),
      async (success, hostname, action) => {
        const ok = await verifyLogin("proof", "test", async (url, init) => {
          expect(String(url)).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
          expect(init?.method).toBe("POST");
          expect(init?.redirect).toBe("manual");
          expect((init?.body as URLSearchParams).get("response")).toBe("proof");
          return Response.json({ success, hostname, action });
        });
        expect(ok).toBe(success === true && hostname === host && action === "login");
      },
    ),
    { seed: 4603 },
  );
});

test("every zoom step preserves a centered square within the decoded bitmap", async () => {
  const dim = fc.integer({ min: 1, max: 65536 });
  await fc.assert(
    fc.property(dim, dim, fc.integer({ min: 20, max: 60 }), (w, h, z) => {
      const [x, y, a, b] = crop(w, h, z / 20);
      expect(a).toBe(b);
      expect(a).toBeGreaterThan(0);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(2 * x + a).toBeCloseTo(w, 8);
      expect(2 * y + a).toBeCloseTo(h, 8);
    }),
    { seed: 337, numRuns: 500 },
  );
});

test("old addresses converge on a single locale without losing query data or redirecting API calls", async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom(account, blog),
      fc.constantFrom("en", "zh"),
      fc.constantFrom(
        "/account",
        "/account/invite",
        "/_emdash/admin",
        "/_emdash/admin/media",
        "/zh/articles",
        "/en/posts/letter/",
        "/api/auth/callback/github",
        "/api/avatar",
      ),
      fc.string(),
      (host, lang, path, value) => {
        const url = new URL(host + path);
        url.searchParams.set("q", value);
        url.searchParams.set("lang", lang);
        let end = url;
        for (let i = 0; i < 3; i++) {
          const to = destination(end);
          if (!to) break;
          end = new URL(to);
          expect([account, blog]).toContain(end.origin);
        }
        expect(destination(end)).toBeNull();
        expect(end.searchParams.get("q")).toBe(value);
        if (path.startsWith("/api")) expect(end.href).toBe(url.href);
        else {
          expect(end.origin).toBe(path.startsWith("/account") ? account : blog);
          expect(end.pathname.split("/")[1]).toBe(
            path.startsWith("/zh") ? "zh" : path.startsWith("/en") ? "en" : lang,
          );
        }
      },
    ),
    { seed: 301, numRuns: 300 },
  );
});

test("the footer resolves profile handles and never promotes external URLs or posts", async () => {
  expect(socialProfiles()).toEqual([]);
  expect(
    socialProfiles({
      twitter: " @author_7 ",
      github: "https://github.com/Author/?tab=stars",
      youtube: "https://www.youtube.com/@Author",
      instagram: "@Author",
      facebook: "Author",
      linkedin: "company/Author",
    }).map((p) => p.href),
  ).toEqual([
    "https://x.com/author_7",
    "https://github.com/Author",
    "https://facebook.com/Author",
    "https://instagram.com/Author",
    "https://youtube.com/@Author",
    "https://linkedin.com/company/Author",
  ]);
  for (const github of [
    "",
    "@",
    "a".repeat(101),
    "http://github.com/fake",
    "https://github.com.evil.test/x",
    "https://u:pw@github.com/x",
    "https://github.com:8443/a",
    "https://[",
    "https://github.com/user/repo",
    "/path",
    "javascript:alert(1)",
    "<img>",
  ])
    expect(socialProfiles({ github })).toEqual([]);
  await fc.assert(
    fc.property(fc.string(), fc.stringMatching(/^[a-z][a-z0-9_]{0,19}$/), (input, name) => {
      const href = "https://x.com/" + name;
      for (const twitter of [name, "@" + name, href, "https://twitter.com/" + name + "/"])
        expect(socialProfiles({ twitter })).toEqual([{ name: "X", href }]);
      const links = socialProfiles({ twitter: input, github: input, youtube: input });
      for (const link of links)
        expect(link.href).toMatch(
          /^https:\/\/(?:x\.com|github\.com|youtube\.com)\/(?:@|(?:channel|user|c)\/)?[\w-][.\w-]{0,99}$/,
        );
    }),
    { seed: 9118 },
  );
});
