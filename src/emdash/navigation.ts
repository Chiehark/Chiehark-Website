import symbols from "../components/symbols.json";

// Only translate the default display labels. Never write them into the CMS schema.
const labels: Record<string, string> = {
  Pages: "页面",
  Page: "页面",
  Posts: "文章",
  Post: "文章",
  Categories: "分类",
  Tags: "标签",
};
export function navLabel(label: string) {
  return document.documentElement.lang.startsWith("zh") && Object.hasOwn(labels, label)
    ? labels[label]
    : label;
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
