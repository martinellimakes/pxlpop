import type { AdState, ModeConfig } from "./types";

export const ADVERT_IMAGE_PATHS = [
  "/ads/1.png",
  "/ads/2.png",
  "/ads/3.png",
  "/ads/4.png",
  "/ads/5.png",
  "/ads/6.png",
  "/ads/7.png",
  "/ads/8.png",
  "/ads/9.png",
  "/ads/10.png",
  "/ads/11.png"
] as const;

export type AdvertImagePath = (typeof ADVERT_IMAGE_PATHS)[number];

const ADVERT_IMAGE_SIZES: Record<AdvertImagePath, { height: number; width: number }> = {
  "/ads/1.png": { height: 356, width: 549 },
  "/ads/2.png": { height: 341, width: 412 },
  "/ads/3.png": { height: 338, width: 510 },
  "/ads/4.png": { height: 283, width: 549 },
  "/ads/5.png": { height: 411, width: 267 },
  "/ads/6.png": { height: 347, width: 653 },
  "/ads/7.png": { height: 173, width: 548 },
  "/ads/8.png": { height: 141, width: 548 },
  "/ads/9.png": { height: 213, width: 264 },
  "/ads/10.png": { height: 277, width: 453 },
  "/ads/11.png": { height: 275, width: 180 }
};

const ADVERT_COLORS: Record<AdvertImagePath, string> = {
  "/ads/1.png": "rgba(255, 87, 87, 0.85)",
  "/ads/2.png": "rgba(87, 154, 255, 0.85)",
  "/ads/3.png": "rgba(87, 255, 154, 0.85)",
  "/ads/4.png": "rgba(255, 200, 87, 0.85)",
  "/ads/5.png": "rgba(200, 87, 255, 0.85)",
  "/ads/6.png": "rgba(87, 230, 255, 0.85)",
  "/ads/7.png": "rgba(255, 140, 87, 0.85)",
  "/ads/8.png": "rgba(140, 255, 87, 0.85)",
  "/ads/9.png": "rgba(255, 87, 200, 0.85)",
  "/ads/10.png": "rgba(87, 255, 230, 0.85)",
  "/ads/11.png": "rgba(230, 200, 87, 0.85)"
};

const MAX_CELLS = 72;

export const MODES: ModeConfig[] = [
  {
    background: "#080808",
    behavior: "advert-destruction",
    collisionDistance: 4,
    glow: "rgba(255, 231, 142, 0.14)",
    id: "advert-destruction",
    name: "Advert Destruction",
    pixelSize: 4,
    step: 8,
    trailFollow: 0.18
  }
];

export function createAdForImagePath(
  id: string,
  imagePath: AdvertImagePath,
  x: number,
  y: number,
  pixelSize: number
): AdState {
  const size = scaledAdvertSize(ADVERT_IMAGE_SIZES[imagePath], pixelSize, MAX_CELLS);

  return {
    color: ADVERT_COLORS[imagePath],
    gridColumns: size.columns,
    gridRows: size.rows,
    height: size.height,
    id,
    imagePath,
    removed: [],
    solid: buildSolidMask(size.columns, size.rows),
    width: size.width,
    x,
    y
  };
}

const AD_SLOTS: Array<{ id: string; dx: number; dy: number }> = [
  { id: "ad-left", dx: -270, dy: -100 },
  { id: "ad-right", dx: 20, dy: -60 }
];

export function createAdsForMode(mode: ModeConfig, imagePaths: [AdvertImagePath, AdvertImagePath], roomCenterX = 0, roomCenterY = 0): AdState[] {
  if (mode.behavior !== "advert-destruction") {
    return [];
  }

  return AD_SLOTS.map((slot, index) =>
    createAdForImagePath(slot.id, imagePaths[index], slot.dx + roomCenterX, slot.dy + roomCenterY, mode.pixelSize)
  );
}

function buildSolidMask(columns: number, rows: number): string[] {
  const solid: string[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      solid.push(column + ":" + row);
    }
  }

  return solid;
}

function scaledAdvertSize(
  imageSize: { height: number; width: number },
  playerPixelSize: number,
  maxCells: number
): { columns: number; height: number; rows: number; width: number } {
  const longestSide = Math.max(imageSize.width, imageSize.height);
  const scale = maxCells / longestSide;
  const widthInCells = Math.max(1, Math.round(imageSize.width * scale));
  const heightInCells = Math.max(1, Math.round(imageSize.height * scale));

  return {
    columns: widthInCells,
    height: heightInCells * playerPixelSize,
    rows: heightInCells,
    width: widthInCells * playerPixelSize
  };
}

export function modeForDate(date: Date): ModeConfig {
  const stamp = date.toISOString().slice(0, 10);
  let hash = 0;

  for (let index = 0; index < stamp.length; index += 1) {
    hash = (hash * 31 + stamp.charCodeAt(index)) >>> 0;
  }

  return MODES[hash % MODES.length];
}

export function modeById(modeId: string | undefined): ModeConfig | null {
  if (!modeId) {
    return null;
  }

  return MODES.find((mode) => mode.id === modeId) ?? null;
}
