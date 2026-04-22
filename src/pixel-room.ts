import { DurableObject } from "cloudflare:workers";
import { bounceVector, clamp, maxX, maxY, normalizeCoordinate, normalizeDelta } from "./math";
import { ADVERT_IMAGE_PATHS, type AdvertImagePath, createAdForImagePath, createAdsForMode, modeById, modeForDate } from "./modes";
import type { AdState, AdStateSlim, ModeConfig, PlayerState, RoomStateMessage, WelcomeMessage } from "./types";
import { type AdRuntime, destroyAlongPath, resolveImpactPosition, toAdRuntime, traceAdvertHit } from "./collision";

// How many recent paths to remember when picking replacements.
// With 11 ads and 2 slots, keeping 6 ensures we always have at least 3 candidates.
const HISTORY_SIZE = 6;
const REPLACEMENT_DELAY_MS = 1500;

type PendingReplacement = {
  id: string;
  imagePath: AdvertImagePath;
  replaceAt: number;
  x: number;
  y: number;
};

export class PixelRoom extends DurableObject {
  private ads: AdRuntime[];
  private players = new Map<WebSocket, PlayerState>();
  private currentMode: ModeConfig;
  private adHistory: AdvertImagePath[] = [];
  private pendingReplacements: PendingReplacement[] = [];

  constructor(ctx: DurableObjectState, _env: unknown) {
    super(ctx, _env);
    this.currentMode = modeForDate(new Date());
    this.ads = createAdsForMode(this.currentMode, this.pickInitialPaths()).map(toAdRuntime);
  }

  async fetch(request: Request): Promise<Response> {
    this.syncModeWithDate(new Date());
    const url = new URL(request.url);

    if (url.pathname === "/mode" && request.method === "POST") {
      const body = await request.json() as { modeId?: string };
      const mode = modeById(body.modeId) ?? modeForDate(new Date());
      this.currentMode = mode;
      this.pendingReplacements = [];
      this.ads = createAdsForMode(mode, this.pickInitialPaths()).map(toAdRuntime);
      this.broadcastState();
      return new Response(null, { status: 204 });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected websocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const player = this.createPlayer();

    server.accept();
    this.players.set(server, player);

    server.addEventListener("message", (event) => {
      this.handleMessage(server, event.data);
    });

    server.addEventListener("close", () => {
      this.removePlayer(server);
    });

    server.addEventListener("error", () => {
      this.removePlayer(server);
    });

    server.send(JSON.stringify({
      type: "welcome",
      id: player.id,
      ads: this.serializeAdsFull(),
      mode: this.currentMode,
      players: this.serializePlayers()
    } satisfies WelcomeMessage));
    this.broadcastState();

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  private handleMessage(socket: WebSocket, raw: string | ArrayBuffer): void {
    if (typeof raw !== "string") {
      return;
    }

    const player = this.players.get(socket);

    if (!player) {
      return;
    }

    let message: unknown;

    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }

    const msg = message as Record<string, unknown>;

    if (msg.type === "move") {
      const dx = normalizeDelta(msg.dx);
      const dy = normalizeDelta(msg.dy);
      this.applyPlayerMotion(player, player.x + dx, player.y + dy, dx, dy);
      this.checkAndReplaceEatenAds();
      this.broadcastState();
      return;
    }

    if (msg.type === "position") {
      const nextX = clamp(normalizeCoordinate(msg.x), -maxX(), maxX());
      const nextY = clamp(normalizeCoordinate(msg.y), -maxY(), maxY());
      this.applyPlayerPosition(player, nextX, nextY);
      this.checkAndReplaceEatenAds();
      this.broadcastState();
    }
  }

  private removePlayer(socket: WebSocket): void {
    if (this.players.delete(socket)) {
      this.broadcastState();
    }
  }

  private broadcastState(): void {
    this.processPendingReplacements();
    const payload = JSON.stringify({
      type: "state",
      ads: this.serializeAdsSlim(),
      mode: this.currentMode,
      players: this.serializePlayers()
    } satisfies RoomStateMessage);

    for (const socket of this.players.keys()) {
      try {
        socket.send(payload);
      } catch {
        this.removePlayer(socket);
      }
    }
  }

  private serializePlayers(): PlayerState[] {
    return Array.from(this.players.values());
  }

  private serializeAdsFull(): AdState[] {
    return this.ads.map((advert) => ({
      ...advert,
      removed: [...advert.removed],
      solid: [...advert.solid]
    }));
  }

  private serializeAdsSlim(): AdStateSlim[] {
    return this.ads.map(({ solid: _solid, ...advert }) => ({
      ...advert,
      removed: [...advert.removed]
    }));
  }

  private createPlayer(): PlayerState {
    return {
      color: randomColor(),
      id: crypto.randomUUID(),
      lastDx: 0,
      lastDy: 0,
      x: Math.round((Math.random() - 0.5) * 800),
      y: -400
    };
  }

  private syncModeWithDate(date: Date): void {
    const mode = modeForDate(date);

    if (mode.id !== this.currentMode.id) {
      this.currentMode = mode;
      this.pendingReplacements = [];
      this.ads = createAdsForMode(mode, this.pickInitialPaths()).map(toAdRuntime);
    }
  }

  private recordUsed(path: AdvertImagePath): void {
    this.adHistory.push(path);

    if (this.adHistory.length > HISTORY_SIZE) {
      this.adHistory.shift();
    }
  }

  private pickAdPath(): AdvertImagePath {
    const historySet = new Set(this.adHistory);
    const currentPaths = new Set(this.ads ? this.ads.map((ad) => ad.imagePath) : []);
    const candidates = (ADVERT_IMAGE_PATHS as readonly AdvertImagePath[]).filter(
      (path) => !historySet.has(path) && !currentPaths.has(path)
    );
    const pool = candidates.length > 0 ? candidates : (ADVERT_IMAGE_PATHS as readonly AdvertImagePath[]).filter(
      (path) => !currentPaths.has(path)
    );
    const picked = pool[Math.floor(Math.random() * pool.length)];
    this.recordUsed(picked);
    return picked;
  }

  private pickInitialPaths(): [AdvertImagePath, AdvertImagePath] {
    const first = this.pickAdPath();
    const second = this.pickAdPath();
    return [first, second];
  }

  // Mouse/pointer control: pixel follows cursor exactly, destroying cells in its
  // path. No bounce, no velocity — cursor always matches pixel position.
  private applyPlayerPosition(player: PlayerState, nextX: number, nextY: number): void {
    const clampedX = clamp(nextX, -maxX(), maxX());
    const clampedY = clamp(nextY, -maxY(), maxY());

    if (this.currentMode.behavior === "advert-destruction") {
      destroyAlongPath(this.ads, this.currentMode, player.x, player.y, clampedX, clampedY);
    }

    player.lastDx = 0;
    player.lastDy = 0;
    player.x = clampedX;
    player.y = clampedY;
  }

  private checkAndReplaceEatenAds(): void {
    const pendingIds = new Set(this.pendingReplacements.map((p) => p.id));

    for (let index = this.ads.length - 1; index >= 0; index -= 1) {
      const ad = this.ads[index];

      if (ad.removed.size < ad.solid.size || pendingIds.has(ad.id)) {
        continue;
      }

      this.recordUsed(ad.imagePath as AdvertImagePath);
      const nextPath = this.pickAdPath();
      const newX = clamp(ad.x + Math.round((Math.random() - 0.5) * 160), -800, 700);
      const newY = clamp(ad.y + Math.round((Math.random() - 0.5) * 100), -350, 350);

      this.pendingReplacements.push({
        id: ad.id,
        imagePath: nextPath,
        replaceAt: Date.now() + REPLACEMENT_DELAY_MS,
        x: newX,
        y: newY
      });

      this.ads.splice(index, 1);
    }
  }

  private processPendingReplacements(): void {
    const now = Date.now();

    for (let index = this.pendingReplacements.length - 1; index >= 0; index -= 1) {
      const pending = this.pendingReplacements[index];

      if (now < pending.replaceAt) {
        continue;
      }

      this.ads.push(toAdRuntime(createAdForImagePath(
        pending.id, pending.imagePath, pending.x, pending.y, this.currentMode.pixelSize
      )));
      this.pendingReplacements.splice(index, 1);
    }
  }

  private applyPlayerMotion(player: PlayerState, nextX: number, nextY: number, dx: number, dy: number): void {
    const clampedX = clamp(nextX, -maxX(), maxX());
    const clampedY = clamp(nextY, -maxY(), maxY());

    // Reflect velocity when clamped against a wall so the ball bounces.
    if (clampedX !== nextX) dx = -dx;
    if (clampedY !== nextY) dy = -dy;

    if (this.currentMode.behavior !== "advert-destruction") {
      player.lastDx = dx;
      player.lastDy = dy;
      player.x = clampedX;
      player.y = clampedY;
      return;
    }

    const hit = traceAdvertHit(this.ads, this.currentMode, player.x, player.y, clampedX, clampedY, dx, dy);

    if (!hit) {
      player.lastDx = dx;
      player.lastDy = dy;
      player.x = clampedX;
      player.y = clampedY;
      return;
    }

    hit.advert.removed.add(hit.column + ":" + hit.row);

    const bounced = bounceVector(dx, dy, hit.normalX, hit.normalY);
    player.lastDx = Math.round(bounced.x * this.currentMode.step);
    player.lastDy = Math.round(bounced.y * this.currentMode.step);

    const resolved = resolveImpactPosition(hit, this.currentMode.pixelSize, clampedX, clampedY);
    player.x = clamp(resolved.x, -maxX(), maxX());
    player.y = clamp(resolved.y, -maxY(), maxY());
  }
}

function randomColor(): string {
  const hue = Math.floor(Math.random() * 360);
  return "hsl(" + hue + " 100% 78%)";
}
