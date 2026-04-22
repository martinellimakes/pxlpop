import { clamp } from "./math";
import type { AdState, ModeConfig } from "./types";

export type AdRuntime = Omit<AdState, "solid" | "removed"> & {
  solid: Set<string>;
  removed: Set<string>;
};

export function toAdRuntime(ad: AdState): AdRuntime {
  return { ...ad, solid: new Set(ad.solid), removed: new Set(ad.removed) };
}

export type HitResult = {
  advert: AdRuntime;
  column: number;
  localX: number;
  localY: number;
  normalX: number;
  normalY: number;
  row: number;
};

export function traceAdvertHit(
  ads: AdRuntime[],
  mode: ModeConfig,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  dx: number,
  dy: number
): HitResult | null {
  const distance = Math.max(Math.abs(endX - startX), Math.abs(endY - startY));
  const steps = Math.max(1, Math.ceil(distance));

  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    const x = startX + (endX - startX) * progress;
    const y = startY + (endY - startY) * progress;
    const hit = findSolidAdvertCell(ads, mode, x, y, dx, dy);

    if (hit) {
      return hit;
    }
  }

  return null;
}

export function resolveImpactPosition(
  hit: HitResult,
  pixelSize: number,
  intendedX: number,
  intendedY: number
): { x: number; y: number } {
  const halfPixel = pixelSize / 2;
  const cellLeft = hit.advert.x + hit.localX;
  const cellTop = hit.advert.y + hit.localY;

  let surfaceX = intendedX;
  let surfaceY = intendedY;

  if (hit.normalX !== 0) {
    surfaceX = hit.normalX < 0 ? cellLeft - halfPixel : cellLeft + pixelSize + halfPixel;
  }

  if (hit.normalY !== 0) {
    surfaceY = hit.normalY < 0 ? cellTop - halfPixel : cellTop + pixelSize + halfPixel;
  }

  return { x: surfaceX, y: surfaceY };
}

function findSolidAdvertCell(
  ads: AdRuntime[],
  mode: ModeConfig,
  x: number,
  y: number,
  dx: number,
  dy: number
): HitResult | null {
  const cellSize = mode.pixelSize;
  const halfPixel = cellSize / 2;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const epsilon = 0.001;

  for (const advert of ads) {
    const cells = horizontal
      ? candidateCellsForHorizontalFace(advert, x, y, halfPixel, cellSize, dx, dy, epsilon)
      : candidateCellsForVerticalFace(advert, x, y, halfPixel, cellSize, dx, dy, epsilon);

    for (const cell of cells) {
      const key = cell.column + ":" + cell.row;

      if (!advert.solid.has(key) || advert.removed.has(key)) {
        continue;
      }

      const localX = cell.column * cellSize;
      const localY = cell.row * cellSize;
      const impact = impactNormal(dx, dy);

      return {
        advert,
        column: cell.column,
        localX,
        localY,
        normalX: impact.normalX,
        normalY: impact.normalY,
        row: cell.row
      };
    }
  }

  return null;
}

function candidateCellsForHorizontalFace(
  advert: AdRuntime,
  x: number,
  y: number,
  halfPixel: number,
  cellSize: number,
  dx: number,
  dy: number,
  epsilon: number
): Array<{ column: number; row: number }> {
  if (dx === 0) {
    return [];
  }

  const faceX = dx > 0 ? x + halfPixel - epsilon : x - halfPixel;
  const top = y - halfPixel;
  const bottom = y + halfPixel - epsilon;

  if (
    faceX < advert.x ||
    faceX >= advert.x + advert.width ||
    bottom < advert.y ||
    top >= advert.y + advert.height
  ) {
    return [];
  }

  const column = clamp(Math.floor((faceX - advert.x) / cellSize), 0, advert.gridColumns - 1);
  const startRow = clamp(Math.floor((top - advert.y) / cellSize), 0, advert.gridRows - 1);
  const endRow = clamp(Math.floor((bottom - advert.y) / cellSize), 0, advert.gridRows - 1);
  const cells: Array<{ column: number; row: number }> = [];

  for (let row = startRow; row <= endRow; row += 1) {
    cells.push({ column, row });
  }

  cells.sort((first, second) => secondaryAxisValue(first, dx, dy) - secondaryAxisValue(second, dx, dy));
  return cells;
}

function candidateCellsForVerticalFace(
  advert: AdRuntime,
  x: number,
  y: number,
  halfPixel: number,
  cellSize: number,
  dx: number,
  dy: number,
  epsilon: number
): Array<{ column: number; row: number }> {
  if (dy === 0) {
    return [];
  }

  const faceY = dy > 0 ? y + halfPixel - epsilon : y - halfPixel;
  const left = x - halfPixel;
  const right = x + halfPixel - epsilon;

  if (
    faceY < advert.y ||
    faceY >= advert.y + advert.height ||
    right < advert.x ||
    left >= advert.x + advert.width
  ) {
    return [];
  }

  const row = clamp(Math.floor((faceY - advert.y) / cellSize), 0, advert.gridRows - 1);
  const startColumn = clamp(Math.floor((left - advert.x) / cellSize), 0, advert.gridColumns - 1);
  const endColumn = clamp(Math.floor((right - advert.x) / cellSize), 0, advert.gridColumns - 1);
  const cells: Array<{ column: number; row: number }> = [];

  for (let column = startColumn; column <= endColumn; column += 1) {
    cells.push({ column, row });
  }

  cells.sort((first, second) => secondaryAxisValue(first, dx, dy) - secondaryAxisValue(second, dx, dy));
  return cells;
}

// Destroy all solid cells the player's bounding box sweeps through on a
// straight path. Used for mouse/pointer control where the pixel should follow
// the cursor exactly with no bounce.
export function destroyAlongPath(
  ads: AdRuntime[],
  mode: ModeConfig,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  onRemove?: (advert: AdRuntime, key: string) => void
): void {
  const distance = Math.max(Math.abs(endX - startX), Math.abs(endY - startY));
  const steps = Math.max(1, Math.ceil(distance));

  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    const x = startX + (endX - startX) * progress;
    const y = startY + (endY - startY) * progress;

    const cellSize = mode.pixelSize;
    const halfPixel = cellSize / 2;
    const playerLeft = x - halfPixel;
    const playerTop = y - halfPixel;
    const playerRight = x + halfPixel;
    const playerBottom = y + halfPixel;

    for (const advert of ads) {
      if (
        playerRight <= advert.x ||
        playerBottom <= advert.y ||
        playerLeft >= advert.x + advert.width ||
        playerTop >= advert.y + advert.height
      ) {
        continue;
      }

      const startColumn = clamp(Math.floor((playerLeft - advert.x) / cellSize), 0, advert.gridColumns - 1);
      const endColumn = clamp(Math.floor((playerRight - advert.x - 0.001) / cellSize), 0, advert.gridColumns - 1);
      const startRow = clamp(Math.floor((playerTop - advert.y) / cellSize), 0, advert.gridRows - 1);
      const endRow = clamp(Math.floor((playerBottom - advert.y - 0.001) / cellSize), 0, advert.gridRows - 1);

      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          const key = column + ":" + row;

          if (advert.solid.has(key) && !advert.removed.has(key)) {
            onRemove?.(advert, key);
            advert.removed.add(key);
          }
        }
      }
    }
  }
}

function impactNormal(dx: number, dy: number): { normalX: number; normalY: number } {
  if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) {
    return { normalX: dx > 0 ? -1 : 1, normalY: 0 };
  }

  if (dy !== 0) {
    return { normalX: 0, normalY: dy > 0 ? -1 : 1 };
  }

  return { normalX: 0, normalY: -1 };
}

function secondaryAxisValue(cell: { column: number; row: number }, dx: number, dy: number): number {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dy >= 0 ? cell.row : -cell.row;
  }

  return dx >= 0 ? cell.column : -cell.column;
}
