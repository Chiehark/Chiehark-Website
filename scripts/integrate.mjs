// Fail closed on upstream changes. EmDash's stock dev fallback bypasses external auth.
// Also do not create a second, independently valid Astro session.
import { readFileSync, writeFileSync } from "node:fs";
function adapt(file, from, to) {
  const p = "node_modules/emdash/dist/astro/" + file + ".mjs";
  const source = readFileSync(p, "utf8");
  if (source.includes(to)) return;
  if (source.split(from).length !== 2) throw Error("Review EmDash adapter for " + file);
  writeFileSync(p, source.replace(from, to));
}
adapt(
  "middleware/auth",
  'if (authMode.type === "external") {\n\t\tif (import.meta.env.DEV && devServer) {',
  'if (authMode.type === "external") {\n\t\tif (import.meta.env.DEV && devServer && authMode.entrypoint !== "/src/server/auth.ts") {',
);
adapt(
  "middleware/auth",
  "let user = await adapter.getUserByEmail(authResult.email);",
  "let user = await adapter.getUserById(authResult.subject);\n\t\tif (user?.email !== authResult.email || user?.role !== authResult.role) return new Response(null, {status:403});",
);
adapt(
  "middleware/auth",
  "locals.user = user;\n\t\tconst { session } = context;",
  "locals.user = user;\n\t\tconst session = undefined; // Chiehark uses only Better Auth",
);
adapt(
  "middleware",
  "if (scoped) markRequestScopedDb(scoped.db);",
  "if (scoped) { scoped.db = scoped.db.withPlugin(chieharkScope()); markRequestScopedDb(scoped.db); }",
);
adapt(
  "middleware",
  "function createRequestScopedDb$1(opts) {",
  'import { scope as chieharkScope } from "/src/emdash/scope.ts";\nfunction createRequestScopedDb$1(opts) {',
);
import "./icons.mjs";
for (const route of ["dashboard", "calendar"]) {
  const file = "routes/api/" + route;
  adapt(
    file,
    "const prerender = false;",
    'import {ownerPredicate} from "/src/emdash/scope.ts";\nconst prerender = false;',
  );
  adapt(file, "WHERE deleted_at IS NULL", "WHERE deleted_at IS NULL ${ownerPredicate()}");
}
// Scheduled rejections live in global options, outside the row-scoped content queries.
const board = "routes/api/dashboard";
adapt(
  board,
  "const userRepo = new UserRepository(db);",
  'const memberCount = async () => Number((await db.selectFrom("ck_members").select(eb=>eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);',
);
adapt(board, "includeUserCount ? userRepo.count()", "includeUserCount ? memberCount()");
adapt(
  board,
  "const POLICY_REJECTION_PREVIEW_LIMIT = 20;",
  'import {ownerScope} from "/src/emdash/scope.ts";\nconst POLICY_REJECTION_PREVIEW_LIMIT = 20;',
);
for (const method of ["countByPrefix", "getVersionedByPrefix"])
  adapt(
    board,
    "includeDrafts ? optionsRepo." + method,
    "includeDrafts && !ownerScope.getStore() ? optionsRepo." + method,
  );
import "./admin.mjs";
