import { modeForDate } from "./modes";
import { renderHtml } from "./html";
import { PixelRoom } from "./pixel-room";

interface Env {
  ASSETS: Fetcher;
  PIXEL_ROOM: DurableObjectNamespace;
}

export { PixelRoom };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/ads/")) {
      return env.ASSETS.fetch(request);
    }

    if (url.pathname === "/websocket") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected websocket upgrade", { status: 426 });
      }

      const id = env.PIXEL_ROOM.idFromName("global");
      const stub = env.PIXEL_ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response(renderHtml(modeForDate(new Date())), {
      headers: {
        "content-type": "text/html; charset=UTF-8",
        "cache-control": "public, max-age=0, s-maxage=300"
      }
    });
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const id = env.PIXEL_ROOM.idFromName("global");
    const stub = env.PIXEL_ROOM.get(id);
    const mode = modeForDate(new Date(controller.scheduledTime));
    await stub.fetch("https://pixel-room.internal/mode", {
      body: JSON.stringify({ modeId: mode.id }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
  }
};
