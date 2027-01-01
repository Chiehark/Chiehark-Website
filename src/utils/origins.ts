// Only the two exact production origins share a login. Local previews stay host-only.
export const blog = "https://chiehark.com";
export const account = "https://account.chiehark.com";
export const isSite = (origin: string) => origin === blog || origin === account;
export const cookieScope = (origin: string) =>
  isSite(origin) ? "; Domain=chiehark.com; Secure" : "";
export function allowedOrigin(origin: string, base?: string) {
  return base === account ? isSite(origin) : origin === base;
}
export function destination(url: URL): string | null {
  const { origin, pathname: path, search } = url;
  if (origin === blog && /^\/account(?:\/|$)/.test(path))
    return account + (path === "/account" ? "/" : path) + search;
  if (origin === account) {
    if (path === "/account") return account + "/" + search;
    if (/^\/(?:zh|en|_emdash\/admin|rss\.xml|sitemap\.xml)(?:\/|$)/.test(path))
      return blog + path + search;
  }
  return null;
}
