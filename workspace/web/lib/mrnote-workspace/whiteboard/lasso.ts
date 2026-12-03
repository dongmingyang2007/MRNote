/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export interface LassoPoint {
  readonly x: number;
  readonly y: number;
}

/** Whether the closed loop `loop` holds `point` (even-odd; a loop of fewer than three points holds nothing). */
export function lassoHolds(loop: readonly LassoPoint[], point: LassoPoint): boolean {
  if (loop.length < 3) return false;
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i += 1) {
    const a = loop[i]!;
    const b = loop[j]!;
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The things (id and box) whose middle the loop holds. */
export function lassoPicks(loop: readonly LassoPoint[], things: ReadonlyArray<{ id: string; box: { left: number; top: number; width: number; height: number } }>): string[] {
  return things.filter(({ box }) => lassoHolds(loop, { x: box.left + box.width / 2, y: box.top + box.height / 2 })).map(({ id }) => id);
}
