import { fetchTasks } from "./navigation";
import { accountHome } from "../utils/origins";
import { request, remember } from "../utils/client";
import symbols from "../components/symbols.json";
import "./dashboard.css";
const zh = document.documentElement.lang.startsWith("zh");
const root = location.pathname.match(/^\/(?:zh|en)\/admin\//)?.[0] ?? "/_emdash/admin/";
const accountPath = accountHome(location.origin, zh ? "zh" : "en");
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
  initial: ReturnType<typeof fetchTasks> | undefined;
  connectedCallback() {
    this.load(this.initial).catch(
      () =>
        (this.textContent = t(
          "未能加载任务，请刷新页面。",
          "Could not load tasks. Refresh to retry.",
        )),
    );
  }
  async load(requested = fetchTasks()) {
    this.initial = undefined;
    const data = await requested;
    if (!data) throw Error();
    const { role, tasks } = data;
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
      members.href = accountPath + (accountPath.includes("?") ? "&" : "?") + "tab=members";
      header.appendChild(members);
    }
    this.appendChild(header);
    if (!tasks.length)
      this.appendChild(
        element(
          "p",
          t("没有待处理的发布或翻译任务。", "No publication or translation issues to review."),
        ),
      );
    for (const item of tasks) {
      const row = element("div");
      const link = element("a", item.title || t("未命名", "Untitled"), "article");
      link.href = root + "content/posts/" + encodeURIComponent(item.id);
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
    const lang = element("button", "", "language");
    lang.title = t("切换到英语", "Switch to Chinese");
    lang.setAttribute("aria-label", lang.title);
    lang.onclick = async () => {
      await request("preference", { lang: zh ? "en" : "zh" });
      const next = zh ? "en" : "zh";
      remember("lang", next);
      if (location.pathname.startsWith("/_emdash/")) location.reload();
      else
        location.assign(
          location.pathname.replace(/^\/(zh|en)\//, "/" + next + "/") +
            location.search +
            location.hash,
        );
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
      remember("theme", theme.value);
      location.reload();
    };
    const mode = element("label", "", "contrast");
    mode.title = t("外观", "Appearance");
    mode.appendChild(theme);
    this.replaceChildren(lang, mode);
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
      [root + "content/posts", t("文章", "Posts"), "article"],
      [root + "calendar", t("日历", "Calendar"), "calendar_today"],
      [root + "media", t("媒体", "Media"), "perm_media"],
      [accountPath, t("账号", "Account"), "account_circle"],
    ] as const) {
      const a = element("a", label, glyph);
      a.href = path;
      this.appendChild(a);
    }
  }
}
if (!customElements.get("chiehark-dock")) customElements.define("chiehark-dock", Dock);
class MetricIcon extends HTMLElement {
  connectedCallback() {
    const name = this.getAttribute("icon") as keyof typeof symbols;
    if (Object.hasOwn(symbols, name)) this.replaceChildren(element("span", "", name));
  }
}
if (!customElements.get("chiehark-symbol")) customElements.define("chiehark-symbol", MetricIcon);
