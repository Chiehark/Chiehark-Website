import { readFileSync, writeFileSync } from "node:fs";
function insert(file, match, replacement) {
  const code = readFileSync(file, "utf8");
  if (code.includes(replacement)) return;
  if (code.split(match).length !== 2) throw Error("Review native admin integration at " + match);
  writeFileSync(file, code.replace(match, replacement));
}
const app = "node_modules/@emdash-cms/admin/dist/App-CzCTTtxf.js";
const shell = "node_modules/emdash/src/astro/routes/admin.astro";
// Use the same identity and preference priority for the shell and React hydration.
insert(
  shell,
  "const resolvedLocale = resolveLocale(Astro.request);",
  `import { viewer } from "/src/server/auth.ts";
import { preferences } from "/src/utils/preferences.ts";
const saved = preferences(await viewer(Astro.request), Astro.cookies);
const resolvedLocale = saved.lang === "en" ? "en" : "zh-CN";`,
);
insert(shell, 'data-theme="classic">', 'data-theme="classic" data-preference={saved.theme}>');
insert(
  shell,
  'const storedPreference = localStorage.getItem("emdash-theme");',
  "const storedPreference = document.documentElement.dataset.preference;",
);
insert(
  app,
  "const stored = localStorage.getItem(STORAGE_KEY);",
  "const stored = document.documentElement.dataset.preference;",
);
// Client navigation inside EmDash doesn't go through the server's account redirects.
insert(
  app,
  "const usersRoute = createRoute({",
  'import { Navigate as AccountRedirect } from "@tanstack/react-router";\nconst usersRoute = createRoute({',
);
for (const [original, tab] of [
  [
    'path: "/users",\n\tcomponent: () => /* @__PURE__ */ jsx(RequireAdmin, { children: /* @__PURE__ */ jsx(UsersPage, {}) }),',
    "members",
  ],
  ['path: "/settings/security",\n\tcomponent: SecuritySettingsWrapper,', "security"],
])
  insert(
    app,
    original,
    original.split("\n")[0] +
      `\n\tcomponent: () => jsx(AccountRedirect, {href:"/account?tab=${tab}", replace:true, reloadDocument:true}),`,
  );
insert(app, "jsx(CoreUpdateBanner, {})", 'jsx("chiehark-tasks", {}), jsx(CoreUpdateBanner, {})');
insert(app, "jsx(ThemeToggle, {})", 'jsx("chiehark-preferences", {})');
insert(
  shell,
  "<title>{pageTitle}</title>",
  '<title>{pageTitle}</title>\n<script src="/src/emdash/dashboard.ts"></script>',
);
insert(
  shell,
  '{componentDataByCssVariable.has("--font-emdash") ? <Font cssVariable="--font-emdash" /> : null}',
  '<meta name="color-scheme" content="light dark" />',
);
// Localize only the presentation layer, preserving the schema and custom names.
insert(
  app,
  "function NavMenuLink({ item, isActive }) {",
  'import { navSymbol as ckNavSymbol, navLabel as ckLabel } from "../../../../src/emdash/navigation.ts";\nfunction NavMenuLink({ item, isActive }) {',
);
insert(
  app,
  "const Icon = item.icon;\n\tfunction IconComponent({ className }) {",
  `const Icon = item.icon;
  const glyph = ckNavSymbol(item);
  function IconComponent({ className }) {
    if (glyph) return jsx("svg", { className, "data-material-symbol":"", "aria-hidden":"true", viewBox:"0 -960 960 960",fill:"currentColor",dangerouslySetInnerHTML:{__html:glyph} });`,
);
insert(
  app,
  "label: config.label,\n\t\ticon: getCollectionNavIcon(name, config.icon)",
  "label: ckLabel(config.label),\n\t\ticon: getCollectionNavIcon(name, config.icon)",
);
insert(
  app,
  "label: tax.label,\n\t\t\ticon: getTaxonomyNavIcon(tax)",
  "label: ckLabel(tax.label),\n\t\t\ticon: getTaxonomyNavIcon(tax)",
);
insert(
  app,
  "const label = manifest.collections[col.slug]?.label ?? col.label;",
  "const label = ckLabel(manifest.collections[col.slug]?.label ?? col.label);",
);
insert(
  app,
  "items: stats?.recentItems ?? [],",
  "items: stats?.recentItems?.map(row=>({...row,collectionLabel:ckLabel(row.collectionLabel)})) ?? [],",
);
insert(
  app,
  "function QuickActions({ manifest }) {",
  `function QuickActions({ manifest }) {
  manifest={...manifest,collections:Object.fromEntries(Object.entries(manifest.collections).map(([k,v])=>[k,{...v,labelSingular:ckLabel(v.labelSingular??v.label)}]))};`,
);
for (const [prop, expr, end = ","] of [
  ["collectionLabel", "collectionConfig.label"],
  ["label", "field.label ?? slug"],
  ["label", "taxonomy.label", ",\n\t\t\tentryLocale: resolvedEntryLocale,"],
  ["singularLabel", "taxonomy.labelSingular || taxonomy.label", "\n"],
])
  insert(app, prop + ": " + expr + end, prop + ": ckLabel(" + expr + ")" + end);
insert(
  app,
  "const itemLabel = collectionLabel;",
  `collectionLabel = ckLabel(collectionLabel);
  const itemLabel = collectionLabel;
  fields = React$1.useMemo(() => Object.fromEntries(
    Object.entries(fields).map(([name,field])=>[name,{...field,label:ckLabel(field.label)}])
  ),[fields]);`,
);
insert(
  app,
  "const collectionListLabel = manifest?.collections[collection]?.label ?? collectionLabel;",
  "const collectionListLabel = ckLabel(manifest?.collections[collection]?.label ?? collectionLabel);",
);
insert(
  app,
  "function PublishingVersionRelationship({ publishingState,",
  "function PublishingVersionRelationship({ reviewRequired, publishingState,",
);
insert(
  app,
  "jsx(PublishingVersionRelationship, {",
  'jsx(PublishingVersionRelationship, { reviewRequired: collection==="posts" && currentUser?.role===20,',
);
insert(
  app,
  "description: isNew ? _t({",
  `description: reviewRequired ? (locale.startsWith("zh")
    ? "保存后，请在仪表板的「我的草稿」中提交审核。修改后需要重新送审。"
    : "After saving, submit this version for review in My drafts on the dashboard. Resubmit after editing.") : isNew ? _t({`,
);
// Keep the native cards, links and counts. Add stable hooks for their presentation.
insert(
  app,
  'className: "space-y-6",\n\t\tchildren: [\n\t\t\tmanifest.marketplace',
  'className: "space-y-6 ck-board",\n\t\tchildren: [\n\t\t\tmanifest.marketplace',
);
const widgetEnd =
  "jsx(PluginWidgetCards, { widgets: mainWidgets })\n\t\t\t\t\t})\n\t\t\t\t]\n\t\t\t})";
insert(app, widgetEnd, widgetEnd + ', jsx("chiehark-dock", {role:"navigation"})');
for (const [value, icon] of [
  ["totalDrafts", "edit_note"],
  ["totalScheduled", "schedule"],
  ["stats.mediaCount", "perm_media"],
  ["stats.userCount", "group"],
])
  insert(app, "value: " + value, 'ckIcon: "' + icon + '", value: ' + value);
insert(
  app,
  '"data-testid": "dashboard-metric",',
  '"data-testid": "dashboard-metric", "data-icon":metric.ckIcon,',
);
insert(
  app,
  "jsx(AdminBreadcrumbs, {})",
  'jsxs(Fragment, {children:[jsx("chiehark-brand",{}),jsx(AdminBreadcrumbs, {})]})',
);
insert(
  app,
  "children: metric.calendar ?",
  'children: [jsx("chiehark-symbol", {icon:metric.ckIcon}),metric.calendar ?',
);
insert(app, "}) : metric.label\n", "}) : metric.label]\n");
