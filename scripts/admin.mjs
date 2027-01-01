import { readFileSync, writeFileSync } from "node:fs";
function insert(file, match, replacement, previous) {
  const code = readFileSync(file, "utf8");
  if (code.includes(replacement)) return;
  if (previous && code.includes(previous)) match = previous;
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
const chosenLang = Astro.url.searchParams.get("lang") ?? saved.lang;
const resolvedLocale = chosenLang === "en" ? "en" : "zh-CN";`,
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
  'import { Navigate as AccountRedirect } from "@tanstack/react-router";\nimport {accountLink as ckAccount} from "../../../../src/emdash/navigation.ts";\nconst usersRoute = createRoute({',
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
      `\n\tcomponent: () => jsx(AccountRedirect, {href:ckAccount("${tab}"), replace:true, reloadDocument:true}),`,
    original.split("\n")[0] +
      `\n\tcomponent: () => jsx(AccountRedirect, {href:"/account?tab=${tab}", replace:true, reloadDocument:true}),`,
  );
// Only a real dashboard navigation may start these reads. Keep the original
// query key so the native statistics card joins the request already in flight.
insert(
  app,
  "component: DashboardPage,",
  `component: DashboardPage,
  preload: false,
  gcTime: 0,
  loader: ({context: {queryClient}}) => {
    queryClient.prefetchQuery({queryKey: ["dashboard-stats"], queryFn: fetchDashboardStats});
    return { tasks: ckTasks() };
  },`,
);
insert(
  app,
  "jsx(CoreUpdateBanner, {})",
  'jsx("chiehark-tasks", { initial: dashboardRoute.useLoaderData()?.tasks }), jsx(CoreUpdateBanner, {})',
  'jsx("chiehark-tasks", {}), jsx(CoreUpdateBanner, {})',
);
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
  'import { navSymbol as ckNavSymbol, navLabel as ckLabel, fetchTasks as ckTasks } from "../../../../src/emdash/navigation.ts";\nfunction NavMenuLink({ item, isActive }) {',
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
// Keep native breadcrumbs. Route account actions through the member menu.
const oldBrand = 'jsxs(Fragment, {children:[jsx("chiehark-brand",{}),jsx(AdminBreadcrumbs, {})]})';
if (readFileSync(app, "utf8").includes(oldBrand))
  insert(app, oldBrand, "jsx(AdminBreadcrumbs, { /* native */ })");
const glyph = (name) => 'jsx("chiehark-symbol", {icon:"' + name + '"})';
const pageAction = ",\n\t\t\t\tchildren: config.labelSingular ?? config.label";
insert(app, 'jsx(Plus, { "aria-hidden": "true" })' + pageAction, glyph("add") + pageAction);
const uploadMedia =
  'children: _t5({\n\t\t\t\t\tid: "xfvWkE",\n\t\t\t\t\tmessage: "Upload Media"\n\t\t\t\t})';
const uploadAction = ",\n\t\t\t\t" + uploadMedia;
insert(
  app,
  'jsx(Upload, { "aria-hidden": "true" })' + uploadAction,
  glyph("upload_file") + ',\n\t\t\t\tchildren: ckLabel("Upload")',
  glyph("upload_file") + uploadAction,
);
insert(
  app,
  'jsx(ArrowSquareOut, {\n\t\t\t\t\t\t\tclassName: "h-4 w-4 sm:me-1",\n\t\t\t\t\t\t\t"aria-hidden": "true"\n\t\t\t\t\t\t})',
  glyph("open_in_new"),
);
const avatar = "jsx(UserAvatar, {\n\t\t\t\t\t\t\t\t\tuser,\n\t\t\t\t\t\t\t\t\tsize: 20";
insert(app, avatar, avatar.replace("size: 20", "size: 34"));
insert(
  app,
  "[user ? /* @__PURE__ */ jsx(UserAvatar, {\n\t\t\t\t\t\t\t\t\tuser,",
  '[user && !user.avatarUrl ? jsx("span",{className:"ck-initial","aria-hidden":true,children:Array.from(displayName)[0]?.toUpperCase()}) : user ? /* @__PURE__ */ jsx(UserAvatar, {\n\t\t\t\t\t\t\t\t\tuser,',
);
const security =
  'jsxs(Link$1, {\n\t\t\t\t\t\t\t\t\t\tto: "/settings/security",\n\t\t\t\t\t\t\t\t\t\tonClick: () => setUserMenuOpen(false),';
insert(
  app,
  security,
  'jsxs("a", {href:ckAccount(),className:"flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-kumo-tint",children:[' +
    glyph("manage_accounts") +
    ', "Chiehark Account"]}),' +
    security,
);
insert(
  app,
  "children: metric.calendar ?",
  'children: [jsx("chiehark-symbol", {icon:metric.ckIcon}),metric.calendar ?',
);
insert(app, "}) : metric.label\n", "}) : metric.label]\n");

insert(
  app,
  'basepath: "/_emdash/admin",',
  'basepath: location.pathname.match(/^\\/(?:zh|en)\\/admin(?:\\/|$)/)?.[0].replace(/\\/$/,"") ?? "/_emdash/admin",',
);

// Keep the exact build accessible on hover and the site link named when compact.
const version =
  "formatAdminVersion(manifest.version, manifest.commit, manifest.admin?.footerLabel)";
insert(
  app,
  "children: " + version,
  "title: " +
    version +
    ", children: formatAdminVersion(manifest.version, null, manifest.admin?.footerLabel)",
);
const siteLabel =
  '"aria-label": _t({\n\t\t\t\t\t\t\tid: "4/SFQS",\n\t\t\t\t\t\t\tmessage: "View Site"\n\t\t\t\t\t\t})';
insert(app, siteLabel, siteLabel + ', title: _t({id:"4/SFQS",message:"View Site"})');

const addEntry =
  'icon: /* @__PURE__ */ jsx(Plus, {}),\n\t\t\t\t\tchildren: _t({\n\t\t\t\t\t\tid: "ApsD9J",\n\t\t\t\t\t\tmessage: "Add New"\n\t\t\t\t\t})';
insert(app, addEntry, "icon: " + glyph("add") + ', children: ckLabel("New")');
