// Only the two exact production origins share a login. Local previews stay host-only.
export const blog = "https://chiehark.com";
export const account = "https://account.chiehark.com";
export const isSite = (origin: string) => origin === blog || origin === account;
export const cookieScope = (origin: string) =>
  isSite(origin) ? "; Domain=chiehark.com; Secure" : "";
export function allowedOrigin(origin: string, base?: string) {
  return base === account ? isSite(origin) : origin === base;
}
export function accountHome(origin: string, lang: string) {
  return isSite(origin) ? account + "/" + lang + "/" : "/account?lang=" + lang;
}
export function destination(url: URL, preferred = "zh"): string | null {
  const { origin, pathname: path, search } = url;
  if (!isSite(origin)) return null;
  const params = new URLSearchParams(search);
  const lang = (params.get("lang") || preferred) === "en" ? "en" : "zh";
  const query = params.has("lang")
    ? search
        .slice(1)
        .split("&")
        .filter((pair) => !new URLSearchParams(pair).has("lang"))
        .join("&")
        .replace(/^(.+)/, "?$1")
    : search;
  if (/^\/account(?:\/invite)?\/?$/.test(path) || (origin === account && path === "/"))
    return account + "/" + lang + (path.includes("invite") ? "/invite/" : "/") + query;
  if (origin === account && /^\/(?:zh|en)\/(?:posts|articles|admin)(?:\/|$)/.test(path))
    return blog + path + search;
  if (origin === account && /^\/(?:rss\.xml|sitemap\.xml)$/.test(path)) return blog + path + search;
  if (/^\/_emdash\/admin(?:\/|$)/.test(path))
    return blog + "/" + lang + path.slice(8).replace(/^\/admin$/, "/admin/") + query;
  if (/^\/(?:zh|en)(?:\/(?:invite|articles|admin))?$/.test(path))
    return origin + path + "/" + search;
  return null;
}
