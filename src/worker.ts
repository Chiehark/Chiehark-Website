import { maintain } from "./server/translation";
import { EmDashWorker } from "@emdash-cms/cloudflare/worker";
import { viewer } from "./server/auth";
import { sql, deny } from "./server/db";
export { EmDashRoom, EmDashRoomSite, PluginBridge } from "@emdash-cms/cloudflare/worker";
export default class Website extends EmDashWorker {
  override async scheduled(controller: ScheduledController) {
    await super.scheduled(controller);
    await maintain();
  }
  override async fetch(request: Request) {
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
