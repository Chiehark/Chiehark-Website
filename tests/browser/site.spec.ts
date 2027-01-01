import * as fc from "fast-check";
import { encode } from "fast-png";
import { test, expect, type BrowserContext } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { call, get, login, member, origin, lastMail } from "../local.mjs";

async function signIn(context: BrowserContext, cookie: string) {
  const i = cookie.indexOf("=");
  await context.addCookies([
    { url: origin, name: cookie.slice(0, i), value: cookie.slice(i + 1), httpOnly: true },
  ]);
}

test("featured only once, filters survive language switch, theme survives reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/zh/");
  await expect(page.locator("h1")).toHaveText("写给读者的第一封信");
  await expect(page.locator('a[href="/zh/posts/letter/"]')).toHaveCount(1);
  await expect(page.locator(".post")).toHaveCount(3);
  await page.getByRole("button", { name: "外观" }).click();
  await page.getByRole("button", { name: "深色" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator('nav a[href*="articles"]').click();
  await page.getByRole("searchbox").fill("花");
  await page.getByRole("combobox", { name: "主题" }).selectOption("生活");
  await page.getByRole("combobox", { name: "日期" }).selectOption("2026-12");
  await page.getByRole("button", { name: "搜索" }).click();
  await expect(page.locator("h3")).toHaveText("十二月，花开在窗台上");
  await page.getByLabel("Switch to English").click();
  await expect(page.getByRole("searchbox")).toHaveValue("花");
  await expect(page.locator("[name=date]")).toHaveValue("2026-12");
  await page.getByText("Reset filters").click();
  await page.locator('a[href="/en/posts/sea/"]').click();
  await expect(page.locator(".prose")).toContainText("The express takes forty minutes");
  expect(errors).toEqual([]);
});

test("mobile navigation, reduced motion, contrast and keyboard access", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  for (const url of ["/en/", "/zh/articles", "/en/posts/letter", "/account"]) {
    await page.goto(url);
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip")).toBeFocused();
    await expect(page.getByRole("banner").locator(".skip")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    expect(await page.locator("main").evaluate((el) => getComputedStyle(el).animationName)).toBe(
      "none",
    );
    await expect(page.locator("[data-language]")).toHaveCSS("transition-duration", "0s");
    await page.locator("[popovertarget=appearance]").click();
    await expect(page.locator("#appearance")).toHaveCSS("opacity", "1");
    await expect(page.locator("#appearance")).toHaveCSS("transition-duration", "0s");
    await page.keyboard.press("Escape");
    await expect(page.locator("#appearance")).toBeHidden();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("same session on Account, Blog and EmDash, sign out revokes it", async ({ context, page }) => {
  await signIn(context, await login("admin@example.test"));
  await page.goto("/account?lang=zh");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("个人信息");
  await page.goto("/account?tab=privacy&lang=zh");
  const button = page.locator("[data-op=export] button");
  for (const close of ["keyboard", "cancel"]) {
    await button.click();
    const modal = page.getByRole("dialog", { name: "再次验证身份" });
    await expect(modal).toBeVisible();
    const code = lastMail("admin@example.test").split("\n")[1];
    expect(code?.length).toBe(16);
    const cancelled = page.waitForResponse(
      (r) => r.url().endsWith("/api/me") && r.request().postDataJSON()?.op === "cancelConfirmation",
      { timeout: 3000 },
    );
    if (close === "keyboard") await page.keyboard.press("Escape");
    else await modal.getByText("取消").click();
    expect((await cancelled).status()).toBe(200);
    await expect(button).toBeFocused();
    await expect(button).toBeEnabled();
    expect(
      (
        await page.request.post("/api/me", { headers: { origin }, data: { op: "export", code } })
      ).status(),
    ).toBe(403);
  }
  await page.goto("/zh/posts/letter");
  await expect(page.locator("#save")).toBeVisible();
  const update = await page.request.post("/api/me", {
    headers: { origin },
    data: { op: "preference", lang: "zh", theme: "dark" },
  });
  expect(update.ok()).toBeTruthy();
  await context.addCookies(
    ["lang", "emdash-locale", "theme"].map((name) => ({
      url: origin,
      name,
      value: name === "theme" ? "light" : "en",
    })),
  );
  await page.evaluate(() => localStorage.setItem("emdash-theme", "light"));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/_emdash/admin/");
  await expect(page.locator("chiehark-tasks")).toContainText("成员与邀请");
  const root = page.locator("html");
  const theme = page.locator("chiehark-preferences select");
  await expect(root).toHaveAttribute("data-mode", "dark");
  const compose = page.locator('main a[href$="/content/posts/new"]');
  const checkToolbar = async () => {
    await expect(page.locator("chiehark-dock a")).toHaveCount(4);
    await expect(page.locator("chiehark-dock")).toBeHidden();
    await expect(compose).toBeVisible();
    const colors = await compose.evaluate((el) => {
      const css = getComputedStyle(el);
      return [css.color, css.backgroundColor, css.fontFamily];
    });
    expect(colors[0]).not.toEqual(colors[1]);
    const dark = (await root.getAttribute("data-mode")) === "dark";
    expect(colors.slice(0, 2)).toEqual(
      dark ? ["rgb(71, 24, 45)", "rgb(255, 177, 207)"] : ["rgb(255, 255, 255)", "rgb(145, 51, 91)"],
    );
    const glyph = page.locator("chiehark-tasks h2 svg");
    await expect(glyph).toBeVisible();
    expect(
      await glyph.evaluate(
        (el) => el.clientWidth - 2 * parseFloat(getComputedStyle(el).paddingLeft),
      ),
    ).toBe(20);
    await expect(compose).toHaveCSS("font-size", "14px");
    expect(colors[2]).toContain("Google Sans");
  };
  await checkToolbar();
  await expect(theme).toHaveValue("dark");
  await theme.selectOption("system");
  await expect(root).toHaveAttribute("data-mode", "light");
  await checkToolbar();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-mode", "dark");
  await page.reload();
  await expect(theme).toHaveValue("system");
  await expect(root).toHaveAttribute("data-mode", "dark");
  await expect(page.locator("main")).toContainText("最近活动");
  const posts = page.locator('aside a[href$="/content/posts"]');
  await expect(posts).toHaveText("文章");
  await expect(posts.locator("svg[data-material-symbol]")).toBeVisible();
  await expect(page.locator('main a[href$="/content/pages/new"]')).toHaveText("页面");
  await page.locator("chiehark-preferences button").click();
  await expect(page.locator("chiehark-tasks")).toContainText("Members & invitations");
  await expect(posts).toHaveText("Posts");
  for (const width of [320, 390, 767, 768, 960, 961, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await expect(page.locator("chiehark-dock")).toBeVisible({ visible: width < 768 });
    for (const icon of await page
      .locator("chiehark-preferences svg,.ck-board > :first-child svg")
      .all()) {
      await expect(icon).toHaveCSS("width", "20px");
      await expect(icon).toHaveCSS("height", "20px");
    }
    await expect
      .poll(
        () =>
          page
            .locator("header")
            .first()
            .evaluate((el) => el.scrollWidth - el.clientWidth),
        { message: "Dashboard header at " + width },
      )
      .toBeLessThanOrEqual(0);
  }
  await page.locator("chiehark-preferences button").click();
  await expect(page.locator("chiehark-tasks")).toContainText("成员与邀请");
  await posts.click();
  const status = page.getByRole("combobox", { name: "按状态筛选" });
  await expect(status).toBeVisible();
  const tabs = page.getByRole("tablist").first();
  for (const width of [
    320,
    390,
    600,
    768,
    ...(await fc.sample(fc.integer({ min: 320, max: 1440 }), { seed: 5302, numRuns: 5 })),
    1440,
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(() =>
        page
          .locator("main")
          .first()
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      )
      .toBeLessThanOrEqual(0);
    for (const control of [status, tabs, page.getByRole("searchbox").first().locator("..")]) {
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
  }
  await status.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
  await expect(page.getByRole("listbox").getByRole("option").first()).toHaveCSS(
    "font-size",
    "14px",
  );
  await page.keyboard.press("Escape");
  await expect(status).toBeFocused();
  const board = await (await page.request.get("/_emdash/api/dashboard")).json();
  await page.locator('aside a[href$="/users"]').click();
  await expect(page).toHaveURL("/account?tab=members");
  await expect(page.locator("[data-op=invite]")).toBeVisible();
  await expect(page.locator("[data-op=member]")).toHaveCount(board.data.userCount);
  await page.goto("/_emdash/admin/settings/security");
  await expect(page).toHaveURL("/account?tab=security");
  await expect(page.locator("[data-add-key]")).toBeVisible();
  await page.goto("/zh/");
  await page.getByRole("button", { name: "账号菜单" }).click();
  await page.locator("[data-logout]").click();
  await expect(page.getByRole("link", { name: "登录" })).toBeVisible();
  expect((await page.request.get("/_emdash/api/dashboard")).status()).toBe(401);
});

test("virtual authenticator enrolls after verified email and signs in using a passkey after sign-out", async ({
  context,
  page,
}) => {
  const control = await context.newCDPSession(page);
  await control.send("WebAuthn.enable");
  await control.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await signIn(context, await login("admin@example.test"));
  await page.goto("/account?lang=zh&tab=security");
  const registered = page.waitForResponse((r) => r.url().endsWith("/passkey/verify-registration"), {
    timeout: 14000,
  });
  await page.locator("[data-add-key]").click();
  expect((await registered).status()).toBe(200);
  await page.waitForLoadState("domcontentloaded");
  await page.goto("/zh/");
  await page.getByRole("button", { name: "账号菜单" }).click();
  await page.locator("[data-logout]").click();
  await expect(page.getByRole("link", { name: "登录" })).toBeVisible();
  await page.goto("/account?lang=zh");
  await page.locator("[data-sign-key]").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("个人信息", { timeout: 12000 });
  await control.send("WebAuthn.disable");
});

test("controls stay in place across responsive widths and language switches retain unsubmitted text", async ({
  page,
}) => {
  for (const lang of ["en", "zh"]) {
    for (const path of [
      "/" + lang + "/",
      "/" + lang + "/articles",
      "/" + lang + "/posts/letter",
      "/account?lang=" + lang,
    ]) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const widths = await fc.sample(fc.integer({ min: 320, max: 440 }), { seed: 771, numRuns: 6 });
      for (const width of [320, 390, 768, 1024, 1440, ...widths]) {
        await page.setViewportSize({ width, height: 860 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          path,
        ).toBeLessThanOrEqual(width);
        await expect(page.locator(".top")).toHaveCSS("height", "64px");
        await expect(page.getByRole("banner").locator(".skip")).toHaveAccessibleName(
          /^(跳到正文|Skip to content)$/,
        );
        await expect(page.locator(".brand")).toHaveAccessibleName(/Chiehark (Blog|Account)/);
        const motion = await page
          .locator("main")
          .evaluate((el) =>
            el
              .getAnimations()
              .flatMap((a) =>
                (a.effect as KeyframeEffect).getKeyframes().map((frame) => frame.transform),
              ),
          );
        expect(motion.filter(Boolean), path + " interactive container must not slide").toEqual([]);
      }
    }
  }
  for (const lang of ["zh", "en"]) {
    await page.goto("/" + lang + "/articles/");
    for (const size of [16, 20, 24]) {
      await page.locator("html").evaluate((e, n) => (e.style.fontSize = n + "px"), size);
      for (const width of [320, 390, 820]) {
        await page.setViewportSize({ width, height: 820 });
        await expect(page.locator(".top")).toHaveCSS("height", "64px");
        const controls = page.locator(".search button,.search select,.signin, .site-foot small");
        for (const c of await controls.all())
          await expect(c).toHaveCSS("font-size", size * 0.875 + "px");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        await page.locator("[popovertarget=appearance]").click();
        const menu = page.locator("#appearance");
        await expect(menu).toBeVisible();
        await expect
          .poll(() => menu.evaluate((e) => e.getBoundingClientRect().left))
          .toBeGreaterThanOrEqual(0);
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
      }
    }
  }
  for (const [url, selector, value] of [
    ["/zh/articles", "#q", "花 🪻 <>&"],
    ["/account?lang=zh", "#magic input", "local-test@example.test"],
  ]) {
    await page.goto(url);
    await page.locator(selector).fill(value);
    await page.locator("[data-language]").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator(selector)).toHaveValue(value);
    expect(page.url()).not.toContain(encodeURIComponent(value));
  }
});

test("each feed contains only the four live articles with working localized links", async ({
  page,
}) => {
  for (const lang of ["zh", "en"]) {
    const response = await page.request.get("/rss.xml?lang=" + lang);
    expect(response.status()).toBe(200);
    const data = await page.evaluate(
      (xml) => {
        const document = new DOMParser().parseFromString(xml, "application/xml");
        return {
          language: document.querySelector("language")?.textContent,
          links: Array.from(document.querySelectorAll("item link"), (el) => el.textContent),
        };
      },
      await response.text(),
    );
    expect(data.language).toBe(lang);
    expect(data.links.sort()).toEqual(
      ["garden", "letter", "night", "sea"].map(
        (slug) => origin + "/" + lang + "/posts/" + slug + "/",
      ),
    );
    for (const url of data.links) expect((await page.request.get(url!)).status()).toBe(200);
  }
});

test("native writer saves a private draft, submits a version and withdraws it from the editor queue", async ({
  browser,
  context,
  page,
}) => {
  const admin = await login("admin@example.test");
  await signIn(context, await member(admin, 20, "writer@example.test"));
  const editor = await browser.newPage({ baseURL: origin });
  await signIn(editor.context(), await member(admin, 40, "editor@example.test"));
  const slug = "review-" + crypto.randomUUID(),
    title = "编辑器试稿 " + slug.slice(-8);
  const board = "/_emdash/admin/",
    api = "/_emdash/api/content/posts";
  await page.goto(board + "content/posts/new?locale=zh");
  await expect(page.getByText("新建文章", { exact: true })).toBeVisible();
  await expect(page.getByText(/修改后需要重新送审/)).toBeVisible();
  await page.locator("#field-title").fill(title);
  await page.locator('[contenteditable="true"]').first().fill("这篇文章尚未公开。");
  await page.getByPlaceholder("my-post-slug").fill(slug);
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === api,
  );
  await page.getByRole("button", { name: "保存草稿" }).click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { id, version } = (await res.json()).data.item;
  const task = (p: typeof page) => p.locator("chiehark-tasks > div").filter({ hasText: title });
  const leaveEditor = async (p: typeof page) => {
    const locked = () => !!get("SELECT 1 FROM _emdash_entry_locks WHERE entry_id=?", id);
    await expect.poll(locked).toBe(true);
    await p.locator('aside a[href$="/admin/"], aside a[href$="/admin"]').first().click();
    await expect.poll(locked).toBe(false);
  };
  try {
    await expect(page).toHaveURL(new RegExp("/content/posts/" + id));
    await expect(page.locator("#field-title")).toHaveValue(title);
    await leaveEditor(page);
    await expect(task(page)).toContainText("v" + version);
    await editor.goto(board);
    await expect(editor.locator("main")).toContainText("最近活动");
    expect(
      (await (await editor.request.get("/api/tasks")).json()).tasks.some(
        (t: { id: string }) => t.id === id,
      ),
    ).toBe(false);
    await task(page).getByRole("button", { name: "提交审核" }).click();
    await expect(task(page)).toContainText("撤回送审");
    await editor.reload();
    await expect(task(editor)).toContainText("v" + version);
    await task(editor).getByRole("link").click();
    await expect(editor.locator("#field-title")).toHaveValue(title);
    await expect(editor.locator('[contenteditable="true"]').first()).toContainText(
      "这篇文章尚未公开。",
    );
    await leaveEditor(editor);
    expect((await call("", "/zh/posts/" + slug)).status).toBe(404);
    await task(page).getByRole("button", { name: "撤回送审" }).click();
    await expect(task(page)).toContainText("提交审核");
    const rejected = await call(admin, api + "/" + id + "/publish", {});
    expect(rejected.status).toBe(409);
    expect(rejected.json.error.code).toBe("RESUBMIT");
  } finally {
    await editor.close();
    expect((await call(admin, api + "/" + id, undefined, "DELETE")).status).toBe(200);
  }
});

test("portrait preview, zoom, nickname-only edits and deletion stay in sync with the native dashboard", async ({
  page,
  context,
}) => {
  await signIn(context, await login("admin@example.test"));
  await page.goto("/account?lang=zh");
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 810 });
    const nav = page.locator(".account-grid nav");
    expect(await nav.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await expect(nav.locator("a")).toHaveCount(4);
    for (const icon of await nav.locator("svg").all())
      await expect(icon).toHaveCSS("width", "20px");
  }
  await page.locator("#change-photo").click();
  const dialog = page.locator("#portrait");
  const file = dialog.locator("[type=file]");
  const upload = async (buffer: Buffer) =>
    file.setInputFiles({ buffer, name: "avatar.png", mimeType: "image/png" });
  await upload(Buffer.from("invalid"));
  await expect(dialog.locator("[role=status]")).not.toBeEmpty();
  await expect(dialog.locator("[data-save]")).toBeDisabled();
  const data = new Uint8Array(32 * 16 * 4).fill(255);
  await upload(Buffer.from(encode({ width: 32, height: 16, channels: 4, depth: 8, data })));
  await expect(dialog.locator("canvas")).toBeVisible();
  await dialog.locator("[type=range]").press("ArrowRight");
  await expect(dialog.locator("[type=range]")).toHaveValue("1.05");
  await dialog.locator("[data-save]").click();
  const photo = page.locator(".profile-row img");
  await expect(photo).toHaveAttribute("src", /^\/api\/avatar\?id=/);
  const path = await photo.getAttribute("src");
  const form = page.locator("[data-op=profile]");
  await form.locator("summary").click();
  const saved = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await form.locator("button").click();
  await saved;
  await expect(photo).toHaveAttribute("src", path!);
  await page.goto("/_emdash/admin/");
  await expect(page.locator("header button img")).toHaveAttribute("src", path!);
  await page.locator("header button:has(img)").click();
  await page.getByRole("link", { name: "Chiehark Account", exact: true }).click();
  await page.locator("#change-photo").click();
  await dialog.locator("[data-remove]").click();
  await expect(photo).toHaveCount(0);
  expect((await page.request.get(path!)).status()).toBe(404);
});

test("localized EmDash starts one request per card before the manifest, and recovers from unavailable tasks", async ({
  page,
  context,
}) => {
  await signIn(context, await login("admin@example.test"));
  const counts = { tasks: 0, dashboard: 0 };
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/tasks") counts.tasks++;
    if (path === "/_emdash/api/dashboard") counts.dashboard++;
  });
  // Use a locale-prefixed browser path with the local shell. Production Worker routing is exercised in domains.mjs.
  await page.route("**/en/admin/**", async (route) => {
    const u = new URL(route.request().url());
    u.pathname = u.pathname.replace("/en/admin/", "/_emdash/admin/");
    u.searchParams.set("lang", "en");
    await route.fulfill({ response: await route.fetch({ url: u.href }) });
  });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/_emdash/api/manifest*", async (route) => {
    await gate;
    await route.continue();
  });
  const manifest = page.waitForRequest("**/_emdash/api/manifest*");
  await page.goto("/en/admin/", { waitUntil: "commit" });
  try {
    await manifest;
    await expect.poll(() => counts).toEqual({ tasks: 1, dashboard: 1 });
  } finally {
    release();
  }
  const task = page.locator("chiehark-tasks");
  await expect(task).toContainText("Members & invitations");
  const post = page.locator('aside a[href$="/content/posts"]');
  await expect(post).toHaveAttribute("href", "/en/admin/content/posts");
  await expect(page.locator('[data-testid="dashboard-metric"]').first()).toBeVisible();
  expect(counts).toEqual({ tasks: 1, dashboard: 1 });
  await post.click();
  await expect(page).toHaveURL(/\/en\/admin\/content\/posts/);
  await page.route("**/api/tasks", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goBack();
  await expect(task).toContainText("Could not load tasks");
  await expect(page.locator('[data-testid="dashboard-metric"]').first()).toBeVisible();
  await page.reload();
  await expect(task).toContainText("Members & invitations");
  expect(counts.tasks).toBe(3);
});
