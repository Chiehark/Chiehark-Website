import { existsSync } from "node:fs";
const logo = existsSync("public/brand/logo.png") ? "/brand/logo.png" : "/mark.svg";
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { d1, r2 } from "@emdash-cms/cloudflare";
import { defineConfig } from "astro/config";
import emdash from "emdash/astro";
import { Features } from "lightningcss";

export default defineConfig({
  i18n: { defaultLocale: "zh", locales: ["zh", "en"], routing: "manual" },
  output: "server",
  adapter: cloudflare(),
  image: {
    layout: "constrained",
    responsiveStyles: true,
  },
  vite: {
    define: {
      "import.meta.env.PUBLIC_CK_PRIVATE_LOGO": JSON.stringify(logo.endsWith(".png") ? "1" : "0"),
    },
    css: {
      lightningcss: { exclude: Features.LightDark },
    },
  },
  integrations: [
    {
      name: "chiehark",
      hooks: {
        "astro:config:setup"({ addMiddleware }) {
          addMiddleware({
            entrypoint: new URL("./src/emdash/gate.ts", import.meta.url),
            order: "pre",
          });
        },
      },
    },
    react(),
    emdash({
      admin: { logo, favicon: logo, siteName: "Chiehark Blog" },
      auth: {
        type: "chiehark",
        entrypoint: "/src/server/auth.ts",
        config: { autoProvision: false, syncRoles: false, syncName: false },
      },
      database: d1({ binding: "DB", session: "auto", coalesce: true }),
      storage: r2({ binding: "MEDIA" }),
    }),
  ],
  devToolbar: { enabled: false },
});
