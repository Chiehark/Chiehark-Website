import { account, allowedOrigin, destination } from "./utils/origins";
import { maintain } from "./server/translation";
import { EmDashWorker } from "@emdash-cms/cloudflare/worker";
import { viewer } from "./server/auth";
import { sql, deny, settings } from "./server/db";
export { EmDashRoom, EmDashRoomSite, PluginBridge } from "@emdash-cms/cloudflare/worker";
export default class Website extends EmDashWorker {
  override async scheduled(controller: ScheduledController) {
    await super.scheduled(controller);
    await maintain();
  }
  override async fetch(request: Request) {
    if (settings.BETTER_AUTH_URL === account) {
      const url = new URL(request.url);
      if (!allowedOrigin(url.origin, account)) return deny(404);
      if (["GET", "HEAD"].includes(request.method)) {
        const target = destination(url);
        if (target) return Response.redirect(target, 302);
        if (url.origin === account && url.pathname === "/")
          request = new Request(account + "/account" + url.search, request);
      }
    }
    if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      const match = new URL(request.url).pathname.match(
        /^\/_emdash\/api\/content\/(posts|pages)\/([\w-]+)\/room\/?$/,
      );
      const user = await viewer(request);
      if (
        !user ||
        user.role < 20 ||
        !match ||
        !(await sql(
          "SELECT 1 FROM ec_" + match[1] + " WHERE id=? AND (author_id=? OR ?>=40)",
          match[2],
          user.id,
          user.role,
        ).first())
      )
        return deny();
    }
    return super.fetch(request);
  }
}
