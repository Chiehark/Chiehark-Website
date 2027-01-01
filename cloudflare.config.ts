import { bindings, defineConfig, exports, triggers } from "cf/config";

const live = process.env.CK_LIVE === "1";
export default defineConfig({
  worker: {
    name: "chiehark-website",
    ...(live
      ? { domains: ["chiehark.com", "account.chiehark.com"], workersDev: false, previewUrls: false }
      : {}),
    compatibilityDate: "2026-02-24",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/worker.ts",
    // Site imports and exports need Workers Paid; Free's 10 ms CPU limit is unsuitable for media hashing.
    // For larger transfers, optionally set a higher CPU limit and redeploy after changing the plan or setting.
    // limits: {
    // 	cpuMs: 300000,
    // },
    triggers: [
      triggers.scheduled({
        schedule: "* * * * *",
      }),
    ],
    env: {
      BETTER_AUTH_URL: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
      CK_SETUP_KEY: bindings.secret(),
      ...(live ? { TURNSTILE_SECRET: bindings.secret() } : {}),
      EMDASH_ENCRYPTION_KEY: bindings.secret(),
      ...(live || process.env.CK_MAIL === "1"
        ? { EMAIL: bindings.sendEmail(), EMAIL_FROM: bindings.secret() }
        : { LOCAL_MAILBOX: bindings.secret() }),
      ...(process.env.CK_GOOGLE === "1"
        ? { GOOGLE_CLIENT_ID: bindings.secret(), GOOGLE_CLIENT_SECRET: bindings.secret() }
        : {}),
      ...(process.env.CK_GITHUB === "1"
        ? { GITHUB_CLIENT_ID: bindings.secret(), GITHUB_CLIENT_SECRET: bindings.secret() }
        : {}),
      ...(live || process.env.CK_TRANSLATE === "1" ? { AI: bindings.ai() } : {}),
      DB: bindings.d1({
        name: "chiehark-website",
      }),
      MEDIA: bindings.r2({
        name: "chiehark-media",
      }),
      EMDASH_ROOMS: bindings.durableObject({
        worker: "chiehark-website",
        exportName: "EmDashRoom",
      }),
      // Sandboxed plugins require Worker Loader, available on Workers paid plans. Uncomment to enable:
      // LOADER: bindings.workerLoader(),
    },
    exports: {
      EmDashRoom: exports.durableObject({
        storage: "sqlite",
      }),
    },
  },
});
