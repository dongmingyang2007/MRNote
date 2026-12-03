/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { BoardOutline, BoardOutlineShape } from "@/lib/mrnote-workspace/whiteboard/events";
import type { BoardElement, XYWH } from "@/lib/mrnote-workspace/whiteboard/model";
import { isWire, roughEnds, wireOf } from "@/lib/mrnote-workspace/whiteboard/ppt/canvas-connectors";

/** A map of 288 px cannot show more than this many things apart: past it, the first ones (the board's back) are kept. */
export const BOARD_OUTLINE_MAX = 1500;

interface OutlineSource {
  order(): readonly string[];
  get(id: string): BoardElement | undefined;
}

const finiteBox = (xywh: XYWH | undefined): xywh is XYWH =>
  Array.isArray(xywh) && xywh.length === 4 && xywh.every((value) => Number.isFinite(value));

export function boardOutlineOf(store: OutlineSource): BoardOutline {
  const shapes: BoardOutlineShape[] = [];
  const wires: { x: number; y: number }[][] = [];
  for (const id of store.order()) {
    if (shapes.length + wires.length >= BOARD_OUTLINE_MAX) break;
    const element = store.get(id);
    if (!element || element.kind === "group") continue;
    if (isWire(element)) {
      const view = wireOf(element);
      if (!view) continue;
      const ends = roughEnds(view.data, (other) => store.get(other)?.xywh);
      if (ends.from.x === ends.to.x && ends.from.y === ends.to.y) continue;
      wires.push([ends.from, ends.to]);
      continue;
    }
    if (!finiteBox(element.xywh)) continue;
    const [x, y, width, height] = element.xywh;
    if (width <= 0 && height <= 0) continue;
    const fill = element.kind === "sticky" && typeof element.data.fill === "string" ? element.data.fill : undefined;
    shapes.push(fill ? { x, y, width, height, fill } : { x, y, width, height });
  }
  return { shapes, wires };
}

/** The box around all of it (none: nothing on the board). */
export function boardOutlineBounds(outline: BoardOutline | null): { x: number; y: number; width: number; height: number } | null {
  if (!outline) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const shape of outline.shapes) {
    left = Math.min(left, shape.x);
    top = Math.min(top, shape.y);
    right = Math.max(right, shape.x + Math.max(0, shape.width));
    bottom = Math.max(bottom, shape.y + Math.max(0, shape.height));
  }
  for (const wire of outline.wires) {
    for (const point of wire) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }
  return Number.isFinite(left) ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}
