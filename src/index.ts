import { modeForDate } from "./modes";
import { renderHtml } from "./html";
import { PixelRoom } from "./pixel-room";
import { GRID_COLS, GRID_ROWS } from "./math";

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

      const roomParam = url.searchParams.get("room") ?? "";
      const match = /^room-(\d+)-(\d+)$/.exec(roomParam);
      let col = 1;
      let row = 1;

      if (match) {
        const parsedCol = parseInt(match[1], 10);
        const parsedRow = parseInt(match[2], 10);

        if (parsedCol >= 0 && parsedCol < GRID_COLS && parsedRow >= 0 && parsedRow < GRID_ROWS) {
          col = parsedCol;
          row = parsedRow;
        }
      }

      const doUrl = new URL(request.url);
      doUrl.searchParams.set("col", String(col));
      doUrl.searchParams.set("row", String(row));

      const id = env.PIXEL_ROOM.idFromName("room-" + col + "-" + row);
      const stub = env.PIXEL_ROOM.get(id);
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    return new Response(renderHtml(modeForDate(new Date())), {
      headers: {
        "content-type": "text/html; charset=UTF-8",
        "cache-control": "public, max-age=0, s-maxage=300"
      }
    });
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const mode = modeForDate(new Date(controller.scheduledTime));

    for (let col = 0; col < GRID_COLS; col += 1) {
      for (let row = 0; row < GRID_ROWS; row += 1) {
        const id = env.PIXEL_ROOM.idFromName("room-" + col + "-" + row);
        const stub = env.PIXEL_ROOM.get(id);
        await stub.fetch("https://pixel-room.internal/mode", {
          body: JSON.stringify({ modeId: mode.id }),
          headers: {
            "content-type": "application/json"
          },
          method: "POST"
        });
      }
    }
  }
};
