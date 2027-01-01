import { accountHome } from "./origins";
import { request, toast } from "./client";
const zh = document.documentElement.lang !== "en";
const t = (cn: string, en: string) => (zh ? cn : en);
const login = document.querySelector<HTMLElement>(".login");
const callbackURL = login?.dataset.return || "/account";
const status = login?.querySelector<HTMLElement>(".status");
function feedback(e: unknown) {
  const message = (e as Error)?.message || t("操作失败，请重试。", "Please try again.");
  if (status) status.textContent = message;
  else toast(message);
}
async function client() {
  const [{ createAuthClient }, { passkeyClient }] = await Promise.all([
    import("better-auth/client"),
    import("@better-auth/passkey/client"),
  ]);
  return createAuthClient({ plugins: [passkeyClient()] });
}
const magic = document.querySelector<HTMLFormElement>("#magic");
if (magic)
  magic.onsubmit = async (e) => {
    e.preventDefault();
    const button = magic.querySelector("button")!;
    const widget = magic.querySelector<HTMLElement>(".cf-turnstile");
    const form = new FormData(magic);
    const proof = String(form.get("cf-turnstile-response") || "");
    if (widget && !proof) {
      status!.textContent = t("请等待安全验证完成后再试。", "Wait for verification and try again.");
      return;
    }
    button.disabled = true;
    try {
      const email = String(form.get("email")).trim();
      const r = await fetch("/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(proof ? { "cf-turnstile-response": proof } : {}),
        },
        body: JSON.stringify({ email, callbackURL }),
      });
      if (r.status === 403 && widget)
        throw Error(t("安全验证已失效，请重试。", "Verification expired. Please try again."));
      if (!r.ok)
        throw Error(t("暂时无法发信，请稍后再试。", "Unable to send email. Try again later."));
      status!.textContent = t(
        "如果该邮箱已受邀，你会收到一封登录邮件。",
        "If this email has been invited, a sign-in link is on its way.",
      );
    } catch (err) {
      feedback(err);
    } finally {
      if (widget)
        (window as Window & { turnstile?: { reset: (el: HTMLElement) => void } }).turnstile?.reset(
          widget,
        );
      button.disabled = false;
    }
  };
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-provider],[data-sign-key],[data-add-key]",
)) {
  button.onclick = async () => {
    button.disabled = true;
    try {
      const auth = await client();
      if (button.dataset.provider) {
        const result = await auth.signIn.social({
          provider: button.dataset.provider as "google" | "github",
          callbackURL,
        });
        if (result.error) throw Error(result.error.message);
      } else {
        const add = button.hasAttribute("data-add-key");
        const result = add
          ? await auth.passkey.addPasskey({ name: t("通行密钥", "Passkey") })
          : await auth.signIn.passkey();
        if (result.error)
          throw Error(t("通行密钥操作未完成。", "Passkey request was not completed."));
        if (add) location.reload();
        else location.assign(callbackURL);
      }
    } catch (err) {
      feedback(err);
    } finally {
      button.disabled = false;
    }
  };
}
const dialog = document.querySelector<HTMLDialogElement>("#verify")!;
async function verify(second: boolean, destructive: boolean) {
  const form = dialog.querySelector("form")!;
  form.reset();
  dialog.returnValue = "";
  form.querySelector<HTMLInputElement>("[name=code]")!.autofocus = !destructive;
  form.querySelector<HTMLButtonElement>("[value=cancel]")!.autofocus = destructive;
  dialog.querySelector<HTMLElement>("#new-code")!.hidden = !second;
  form.querySelector<HTMLInputElement>("[name=newCode]")!.required = second;
  dialog.showModal();
  await new Promise((resolve) => dialog.addEventListener("close", resolve, { once: true }));
  const result = dialog.returnValue === "confirm" ? Object.fromEntries(new FormData(form)) : null;
  dialog.returnValue = "";
  form.reset();
  return result;
}
for (const form of document.querySelectorAll<HTMLFormElement>("form[data-op]")) {
  const op = form.dataset.op!;
  if (op === "delete") {
    const display = () => {
      form.querySelector("output")!.textContent = Array.from(
        form.querySelectorAll("select"),
        (select) =>
          select.closest("label")!.firstChild!.textContent + " · " + select.selectedOptions[0].text,
      ).join(" / ");
    };
    form.onchange = display;
    display();
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.ariaBusy === "true") return;
    const values: Record<string, unknown> = Object.fromEntries(new FormData(form));
    if (
      op === "profile" &&
      (!form.querySelector("details")?.open ||
        values.image === form.querySelector<HTMLInputElement>("[name=image]")?.defaultValue)
    )
      delete values.image;
    if (op === "member") values.disabled = !!values.disabled;
    if (op === "delete")
      for (const k of ["keepPosts", "keepComments"]) values[k] = values[k] === "yes";
    const submit = form.querySelector("button")!;
    form.ariaBusy = "true";
    submit.setAttribute("aria-disabled", "true");
    try {
      let data = await request(op, values);
      if (data.confirm) {
        // WebKit need not focus a pointer-activated button. Establish the
        // invoker before showModal so native dismissal can restore focus.
        submit.focus({ preventScroll: true });
        const proof = await verify(!!data.second, op === "delete");
        if (!proof) {
          await request("cancelConfirmation", { challenge: data.challenge });
          return;
        }
        data = await request(op, { ...values, ...proof });
      }
      if (op === "export") {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "chiehark-account.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } else if (op === "link" && data.url) location.assign(data.url);
      else if (op === "delete") location.assign("/");
      else if (op === "preference")
        location.assign(accountHome(location.origin, String(values.lang)));
      else location.reload();
    } catch (err) {
      feedback(err);
    } finally {
      submit.removeAttribute("aria-disabled");
      form.ariaBusy = "false";
    }
  };
}
