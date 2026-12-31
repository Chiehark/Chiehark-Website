import { readFileSync, writeFileSync } from "node:fs";
function insert(file, match, replacement) {
  const code = readFileSync(file, "utf8");
  if (code.includes(replacement)) return;
  if (code.split(match).length !== 2) throw Error("Review native admin integration at " + match);
  writeFileSync(file, code.replace(match, replacement));
}
const app = "node_modules/@emdash-cms/admin/dist/App-CzCTTtxf.js";
const shell = "node_modules/emdash/src/astro/routes/admin.astro";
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
