import { defineMiddleware } from "astro:middleware";
export const onRequest = defineMiddleware(async ({ url }, next) => {
  const res = await next();
  if (!url.pathname.startsWith("/_astro/")) res.headers.set("cache-control", "private, no-store");
  return res;
});
