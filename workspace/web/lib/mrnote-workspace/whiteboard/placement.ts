

export interface PlacementPoint {
  readonly x: number;
  readonly y: number;
}

export interface PlacementBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** How far a press may wander and still be a click (screen px). */
export const PLACEMENT_SLOP = 4;

export function isPlacementDrag(start: PlacementPoint, now: PlacementPoint): boolean {
  return Math.abs(now.x - start.x) > PLACEMENT_SLOP || Math.abs(now.y - start.y) > PLACEMENT_SLOP;
}

/**
 * The box dragged out from `start` to `now`. `aspect` is the default box's width over its height, kept with
 * `proportional`; `fromCenter` makes `start` the box's middle.
 */
export function placementBox(
  start: PlacementPoint,
  now: PlacementPoint,
  options: { readonly proportional: boolean; readonly fromCenter: boolean; readonly aspect: number },
): PlacementBox {
  let dx = now.x - start.x;
  let dy = now.y - start.y;
  if (options.proportional && options.aspect > 0) {
    // the longer side leads (as the pointer pulls), the other follows the proportions
    const width = Math.max(Math.abs(dx), Math.abs(dy) * options.aspect);
    const height = width / options.aspect;
    dx = (dx < 0 ? -1 : 1) * width;
    dy = (dy < 0 ? -1 : 1) * height;
  }
  if (options.fromCenter) {
    return { left: start.x - Math.abs(dx), top: start.y - Math.abs(dy), width: Math.abs(dx) * 2, height: Math.abs(dy) * 2 };
  }
  return { left: Math.min(start.x, start.x + dx), top: Math.min(start.y, start.y + dy), width: Math.abs(dx), height: Math.abs(dy) };
}

export function freeSpot(
  box: readonly [number, number, number, number],
  taken: readonly { x: number; y: number; width: number; height: number }[],
  options: { gap?: number; step?: number; rings?: number } = {},
): [number, number, number, number] {
  const gap = options.gap ?? 24;
  const step = options.step ?? Math.max(40, Math.round(Math.min(box[2], box[3]) / 2));
  const rings = options.rings ?? 12;
  const [x0, y0, w, h] = box;
  const free = (x: number, y: number) =>
    taken.every((rect) => x + w + gap <= rect.x || x >= rect.x + rect.width + gap || y + h + gap <= rect.y || y >= rect.y + rect.height + gap);
  if (free(x0, y0)) return [x0, y0, w, h];
  for (let ring = 1; ring <= rings; ring += 1) {
    const spots: [number, number][] = [];
    for (let i = -ring; i <= ring; i += 1) {
      spots.push([i, -ring], [i, ring]);
      if (i !== -ring && i !== ring) spots.push([-ring, i], [ring, i]);
    }
    spots.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    for (const [i, j] of spots) {
      const x = x0 + i * step;
      const y = y0 + j * step;
      if (free(x, y)) return [x, y, w, h];
    }
  }
  return [x0, y0, w, h];
}
