import { z } from "zod";
export const roles = {
  10: ["成员", "Member"],
  20: ["投稿者", "Contributor"],
  30: ["作者", "Author"],
  40: ["编辑", "Editor"],
  50: ["管理员", "Administrator"],
} as const;
export function roleName(n: number, zh: boolean) {
  return roles[n as keyof typeof roles]?.[zh ? 0 : 1];
}
const id = z.string().min(1).max(100);
const email = z.email().max(254).toLowerCase();
const role = z.coerce.number().refine((n) => Object.hasOwn(roles, n));
const lang = z.enum(["zh", "en"]);
const form = <T extends string, S extends z.ZodRawShape>(op: T, shape: S) =>
  z.object({ op: z.literal(op), ...shape });
export const action = z.discriminatedUnion("op", [
  form("preference", {
    lang: lang.optional(),
    theme: z.enum(["system", "dark", "light"]).optional(),
  }),
  form("profile", {
    name: z.string().trim().min(1).max(50),
    image: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).optional(),
  }),
  form("save", { article: id, saved: z.boolean() }),
  form("comment", { article: id, body: z.string().trim().min(1).max(3000), parent: id.nullable() }),
  form("remove", { id }),
  form("translate", { id, lang }),
  form("retry", { id }),
  form("review", { id, version: z.number().int().min(1) }),
  form("withdraw", { id }),
  form("invite", { email, role }),
  form("cancelInvite", { email }),
  form("cancelConfirmation", { challenge: z.string().regex(/^[a-f0-9]{64}$/) }),
  form("member", { id, role, disabled: z.boolean() }),
  form("revoke", { id }),
  form("passkey", { id }),
  form("unlink", { id }),
  form("link", { provider: z.enum(["google", "github"]) }),
  form("email", { email }),
  form("export", {}),
  form("impact", {}),
  form("delete", { keepPosts: z.boolean(), keepComments: z.boolean(), snapshot: id }),
]);
export type Action = z.infer<typeof action>;
export function permitted(a: Action, role: number) {
  if (["invite", "cancelInvite", "member", "retry"].includes(a.op)) return role === 50;
  if (["review", "withdraw"].includes(a.op)) return role === 20;
  return role >= 10;
}
export function sensitive(a: Action) {
  return (
    ["member", "unlink", "link", "passkey", "email", "delete", "export"].includes(a.op) ||
    (a.op === "invite" && a.role === 50)
  );
}
