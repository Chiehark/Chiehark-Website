import { accountHome, isSite } from "../utils/origins";
import symbols from "../components/symbols.json";

// Only translate the default display labels. Never write them into the CMS schema.
const labels: Record<string, string> = {
  New: "新建",
  Upload: "上传",
  Pages: "页面",
  Page: "页面",
  Posts: "文章",
  Post: "文章",
  Categories: "分类",
  Category: "分类",
  Tags: "标签",
  Tag: "标签",
  Title: "标题",
  "Featured Image": "封面图片",
  Content: "正文",
  Excerpt: "摘要",
  "首页精选 · Featured": "首页精选",
  "主题 · Topic": "主题",
};
export function navLabel(label: string, lang = document.documentElement.lang) {
  if (!Object.hasOwn(labels, label)) return label;
  if (lang.startsWith("zh")) return labels[label];
  return label.split(" · ").at(-1);
}

const routes: Record<string, keyof typeof symbols> = {
  "/": "dashboard",
  "/calendar": "calendar_today",
  "/media": "perm_media",
  "/comments": "comment",
  "/menus": "menu_book",
  "/redirects": "alt_route",
  "/widgets": "widgets",
  "/sections": "view_quilt",
  "/bylines": "person_edit",
  "/content-types": "category",
  "/byline-schema": "manage_accounts",
  "/users": "group",
  "/plugins-manager": "extension",
  "/import/wordpress": "upload_file",
  "/settings": "settings",
};
export function navSymbol(item: {
  to: string;
  params?: { collection?: string; taxonomy?: string };
}) {
  if (item.params?.collection)
    return item.params.collection === "pages" ? symbols.description : symbols.article;
  if (item.params?.taxonomy)
    return item.params.taxonomy === "tag" ? symbols.sell : symbols.category;
  return Object.hasOwn(routes, item.to) ? symbols[routes[item.to]] : null;
}

// Start on route entry. A failed response still leaves the other dashboard cards usable.
export async function fetchTasks() {
  try {
    const res = await fetch("/api/tasks");
    if (res.ok)
      return (await res.json()) as {
        role: number;
        tasks: {
          id: string;
          title: string;
          submitted: number;
          version: number;
          attempts: number;
        }[];
      };
  } catch {
    // Report transport and decoding failures through the same in-panel error as HTTP failures.
  }
  return null;
}

export function accountLink(tab?: string) {
  const base = isSite(location.origin)
    ? accountHome(location.origin, document.documentElement.lang.startsWith("zh") ? "zh" : "en")
    : "/account";
  return tab ? base + "?tab=" + tab : base;
}
