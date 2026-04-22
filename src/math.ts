export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeDelta(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }

  return clamp(Math.round(value), -8, 8);
}

export function normalizeCoordinate(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }

  return Math.round(value);
}

export function maxX(): number {
  return 960;
}

export function maxY(): number {
  return 540;
}

export function bounceVector(dx: number, dy: number, normalX: number, normalY: number): { x: number; y: number } {
  const direction = normalizeVector(dx, dy);
  const base = direction.x === 0 && direction.y === 0 ? { x: normalX, y: normalY } : direction;
  const dot = base.x * normalX + base.y * normalY;
  const reflected = {
    x: base.x - 2 * dot * normalX,
    y: base.y - 2 * dot * normalY
  };
  const angled = normalizeVector(reflected.x + normalY * 0.4, reflected.y - normalX * 0.4);
  return angled.x === 0 && angled.y === 0 ? { x: normalX, y: normalY } : angled;
}

function normalizeVector(x: number, y: number): { x: number; y: number } {
  const length = Math.hypot(x, y);

  if (!length) {
    return { x: 0, y: 0 };
  }

  return {
    x: x / length,
    y: y / length
  };
}

export const GRID_COLS = 3;
export const GRID_ROWS = 3;
export const ROOM_W = 640;
export const ROOM_H = 360;

export function roomBounds(col: number, row: number): { minX: number; maxX: number; minY: number; maxY: number } {
  return {
    minX: -960 + col * ROOM_W,
    maxX: -960 + (col + 1) * ROOM_W,
    minY: -540 + row * ROOM_H,
    maxY: -540 + (row + 1) * ROOM_H
  };
}
