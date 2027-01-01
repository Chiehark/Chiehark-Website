import { cookieScope } from "./origins";
export function remember(key: "theme" | "lang", value: string) {
  const scope = "; Path=/; SameSite=Lax; Max-Age=31536000" + cookieScope(location.origin);
  document.cookie = key + "=" + value + scope;
  if (key === "lang")
    document.cookie = "emdash-locale=" + (value === "zh" ? "zh-CN" : "en") + scope;
}
export async function request(op: string, body: object = {}) {
  const r = await fetch("/api/me", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, op }),
  });
  const data = (await r.json()) as { message?: string; [key: string]: any };
  if (!r.ok)
    throw Error(
      data.message ||
        (document.documentElement.lang === "en"
          ? "Please check your input and try again."
          : "请检查输入或重新登录。"),
    );
  return data;
}
let timer: number;
export function toast(message: string) {
  const el = document.getElementById("toast")!;
  el.textContent = message;
  clearTimeout(timer);
  timer = window.setTimeout(() => (el.textContent = ""), 4800);
}
