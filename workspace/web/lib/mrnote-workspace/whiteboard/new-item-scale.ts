
export function newItemScale(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0 || zoom >= 0.999) return 1;
  return Math.min(10, 1 / zoom);
}
