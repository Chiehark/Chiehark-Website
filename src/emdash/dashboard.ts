import { cookieScope } from "../utils/origins";
import { request } from "../utils/client";
import symbols from "../components/symbols.json";
import "./dashboard.css";
const zh = document.documentElement.lang.startsWith("zh");
const t = (cn: string, en: string) => (zh ? cn : en);
function element<K extends keyof HTMLElementTagNameMap>(
  type: K,
  label: string = "",
  icon?: keyof typeof symbols,
) {
  const el = document.createElement(type);
  if (icon)
    el.innerHTML =
      '<svg aria-hidden="true" width="20" height="20" fill="currentColor" viewBox="0 -960 960 960">' +
      symbols[icon] +
      "</svg>";
  if (label) el.appendChild(document.createTextNode(label));
  return el;
}
class Tasks extends HTMLElement {
  connectedCallback() {
    this.load().catch(
      () =>
        (this.textContent = t(
          "未能加载任务，请刷新页面。",
          "Could not load tasks. Refresh to retry.",
        )),
    );
  }
  async load() {
    const r = await fetch("/api/tasks");
    if (!r.ok) throw Error();
    const { role, tasks } = (await r.json()) as {
      role: number;
      tasks: { id: string; title: string; submitted: number; version: number; attempts: number }[];
    };
    this.replaceChildren();
    this.dataset.role = String(role);
    if (!tasks.length && role !== 50) return;
    const header = element("div");
    header.appendChild(
      element(
        "h2",
        role === 50
          ? t("站点管理", "Site management")
          : role === 40
            ? t("等待审核", "Submitted for review")
            : t("我的草稿", "My drafts"),
        role === 50 ? "admin_panel_settings" : role === 40 ? "check_circle" : "edit",
      ),
    );
    if (role === 50) {
      const members = element("a", t("成员与邀请", "Members & invitations"), "group");
      members.href = "/account?tab=members";
      header.appendChild(members);
    }
    this.appendChild(header);
    if (!tasks.length)
      this.appendChild(
        element(
          "p",
          t("未发现逾期发布或翻译失败的文章。", "No overdue publications or failed translations."),
        ),
      );
    for (const item of tasks) {
      const row = element("div");
      const link = element("a", item.title || t("未命名", "Untitled"), "article");
      link.href = "/_emdash/admin/content/posts/" + encodeURIComponent(item.id);
      row.appendChild(link);
      if (item.version) row.appendChild(element("small", "v" + item.version));
      if (role === 20 || (role === 50 && item.attempts)) {
        const op = role === 50 ? "retry" : item.submitted ? "withdraw" : "review";
        const button = element(
          "button",
          role === 50
            ? t("重试翻译", "Retry translation")
            : item.submitted
              ? t("撤回送审", "Withdraw")
              : t("提交审核", "Submit for review"),
        );
        button.onclick = async () => {
          button.disabled = true;
          try {
            await request(op, { id: item.id, version: item.version });
            await this.load();
          } catch {
            button.textContent = t("提交失败，请刷新", "Refresh and retry");
          }
        };
        row.appendChild(button);
      }
      this.appendChild(row);
    }
  }
}
class Preferences extends HTMLElement {
  connectedCallback() {
    const account = element("a", "", "manage_accounts");
    account.title = t("账号中心", "Chiehark Account");
    account.setAttribute("aria-label", account.title);
    account.href = "/account";
    const lang = element("button", zh ? "EN" : "中", "language");
    lang.title = t("切换到英语", "Switch to Chinese");
    lang.onclick = async () => {
      await request("preference", { lang: zh ? "en" : "zh" });
      document.cookie =
        "emdash-locale=" +
        (zh ? "en" : "zh-CN") +
        "; Path=/; Max-Age=31536000; SameSite=Lax" +
        cookieScope(location.origin);
      document.cookie =
        "lang=" +
        (zh ? "en" : "zh") +
        "; Path=/; Max-Age=31536000; SameSite=Lax" +
        cookieScope(location.origin);
      location.reload();
    };
    const theme = element("select");
    theme.setAttribute("aria-label", t("外观", "Appearance"));
    for (const [value, label] of [
      ["system", t("跟随系统", "System")],
      ["light", t("浅色", "Light")],
      ["dark", t("深色", "Dark")],
    ]) {
      theme.add(new Option(label, value));
    }
    theme.value = document.documentElement.dataset.preference || "system";
    theme.onchange = async () => {
      await request("preference", { theme: theme.value });
      document.cookie =
        "theme=" +
        theme.value +
        "; Path=/; Max-Age=31536000; SameSite=Lax" +
        cookieScope(location.origin);
      location.reload();
    };
    const mode = element("label", "", "contrast");
    mode.title = t("外观", "Appearance");
    mode.appendChild(theme);
    this.replaceChildren(lang, mode, account);
  }
}
if (!customElements.get("chiehark-tasks")) customElements.define("chiehark-tasks", Tasks);
if (!customElements.get("chiehark-preferences"))
  customElements.define("chiehark-preferences", Preferences);

class Dock extends HTMLElement {
  connectedCallback() {
    this.setAttribute("aria-label", t("创作快捷导航", "Publishing shortcuts"));
    this.replaceChildren();
    for (const [path, label, glyph] of [
      ["/_emdash/admin/content/posts", t("文章", "Posts"), "article"],
      ["/_emdash/admin/calendar", t("日历", "Calendar"), "calendar_today"],
      ["/_emdash/admin/media", t("媒体", "Media"), "perm_media"],
      ["/account", t("账号", "Account"), "account_circle"],
    ] as const) {
      const a = element("a", label, glyph);
      a.href = path;
      this.appendChild(a);
    }
  }
}
class Brand extends HTMLElement {
  connectedCallback() {
    this.replaceChildren(element("span", t("创作中心", "Studio"), "space_dashboard"));
  }
}
if (!customElements.get("chiehark-brand")) customElements.define("chiehark-brand", Brand);
if (!customElements.get("chiehark-dock")) customElements.define("chiehark-dock", Dock);
class MetricIcon extends HTMLElement {
  connectedCallback() {
    const name = this.getAttribute("icon") as keyof typeof symbols;
    if (Object.hasOwn(symbols, name)) this.replaceChildren(element("span", "", name));
  }
}
if (!customElements.get("chiehark-symbol")) customElements.define("chiehark-symbol", MetricIcon);
