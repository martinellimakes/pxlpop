export type ModeConfig = {
  background: string;
  behavior: "advert-destruction";
  collisionDistance: number;
  glow: string;
  id: string;
  name: string;
  pixelSize: number;
  step: number;
  trailFollow: number;
};

export type AdState = {
  color: string;
  gridColumns: number;
  gridRows: number;
  height: number;
  id: string;
  imagePath: string;
  removed: string[];
  solid: string[];
  width: number;
  x: number;
  y: number;
};

// Slim version used in state broadcasts — solid omitted to reduce payload size.
// Solid is always a complete mask (every cell), so the client derives it from gridColumns/gridRows.
export type AdStateSlim = Omit<AdState, "solid">;

export type AdDelta = {
  id: string;
  removed: string[];
};

export type PlayerState = {
  color: string;
  id: string;
  lastDx: number;
  lastDy: number;
  x: number;
  y: number;
};

export type RoomStateMessage = {
  adDeltas?: AdDelta[];
  ads?: AdStateSlim[];
  mode: ModeConfig;
  players: PlayerState[];
  type: "state";
};

export type WelcomeMessage = {
  ads: AdState[];
  id: string;
  mode: ModeConfig;
  players: PlayerState[];
  type: "welcome";
};
