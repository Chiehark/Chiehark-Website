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
    const lang = element("button", zh ? "EN" : "中");
    lang.title = t("切换到英语", "Switch to Chinese");
    lang.onclick = async () => {
      await request("preference", { lang: zh ? "en" : "zh" });
      document.cookie =
        "emdash-locale=" + (zh ? "en" : "zh-CN") + "; Path=/; Max-Age=31536000; SameSite=Lax";
      document.cookie = "lang=" + (zh ? "en" : "zh") + "; Path=/; Max-Age=31536000; SameSite=Lax";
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
    theme.value = localStorage.getItem("emdash-theme") || "system";
    theme.onchange = async () => {
      await request("preference", { theme: theme.value });
      localStorage.setItem("emdash-theme", theme.value);
      document.cookie = "theme=" + theme.value + "; Path=/; Max-Age=31536000; SameSite=Lax";
      location.reload();
    };
    this.replaceChildren(lang, theme, account);
  }
}
if (!customElements.get("chiehark-tasks")) customElements.define("chiehark-tasks", Tasks);
if (!customElements.get("chiehark-preferences"))
  customElements.define("chiehark-preferences", Preferences);
