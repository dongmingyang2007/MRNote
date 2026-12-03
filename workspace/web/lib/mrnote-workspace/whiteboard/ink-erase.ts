/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { documentInkEraserCut, documentInkPolylineBetween, type DocumentInkPoint } from "@/lib/document-ink";

import type { BoardElement, BoardOp, XYWH } from "./model";

export interface BoardInkStroke {
  readonly points: ReadonlyArray<{ x: number; y: number; pressure?: number }>;
  readonly tool: string;
  readonly color: string;
  readonly width: number;
  readonly opacity: number;
  readonly id?: string;
}

const strokesOf = (element: BoardElement): BoardInkStroke[] => inkElementStrokes<BoardInkStroke>(element);

/** The box round the strokes (their pen width's half and a pixel of air). */
export function inkBounds(strokes: ReadonlyArray<Pick<BoardInkStroke, "points" | "width">>): XYWH {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of strokes) {
    const pad = stroke.width / 2 + 1;
    for (const point of stroke.points) {
      left = Math.min(left, point.x - pad);
      top = Math.min(top, point.y - pad);
      right = Math.max(right, point.x + pad);
      bottom = Math.max(bottom, point.y + pad);
    }
  }
  if (!Number.isFinite(left)) return [0, 0, 1, 1];
  return [Math.floor(left), Math.floor(top), Math.ceil(right - left) + 1, Math.ceil(bottom - top) + 1];
}








export function placedInkStrokes<S extends Pick<BoardInkStroke, "points" | "width">>(strokes: readonly S[], box: XYWH): S[] {
  if (strokes.length === 0) return [...strokes];
  const [nx, ny, nw, nh] = inkBounds(strokes);
  const [x, y, w, h] = box;
  if (nx === x && ny === y && nw === w && nh === h) return [...strokes];
  const sx = nw > 0 && w > 0 ? w / nw : 1;
  const sy = nh > 0 && h > 0 ? h / nh : 1;
  return strokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map((point) => ({ ...point, x: x + (point.x - nx) * sx, y: y + (point.y - ny) * sy })),
  }));
}

/** An ink element's strokes in its box (`placedInkStrokes`). */
export function inkElementStrokes<S extends Pick<BoardInkStroke, "points" | "width"> = BoardInkStroke>(element: BoardElement): S[] {
  const stored = Array.isArray(element.data.strokes) ? (element.data.strokes as unknown as S[]) : [];
  // (a stroke as stored is read as it is: its place in the list is its id's for strokes written without one)
  const sound = stored.map((stroke) =>
    Array.isArray(stroke?.points) && typeof stroke.width === "number" ? stroke : ({ ...stroke, points: Array.isArray(stroke?.points) ? stroke.points : [], width: typeof stroke?.width === "number" ? stroke.width : 2 } as S),
  );
  return placedInkStrokes(sound, element.xywh);
}

/** Whether the segment a-b crosses or lies in the box (Liang-Barsky clipping). */
function segmentMeetsBox(a: { x: number; y: number }, b: { x: number; y: number }, left: number, top: number, right: number, bottom: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - left], [dx, right - a.x], [-dy, a.y - top], [dy, bottom - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}






export function inkTouchesArea(element: BoardElement, area: { x: number; y: number; width: number; height: number }, reach = 0): boolean {
  // (turned about its middle as the board draws it: Arrange > Rotate)
  const turn = typeof element.data.rotation === "number" ? (element.data.rotation * Math.PI) / 180 : 0;
  const [bx, by, bw, bh] = element.xywh;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const drawn = (p: { x: number; y: number }) => (turn ? { x: cx + (p.x - cx) * cos - (p.y - cy) * sin, y: cy + (p.x - cx) * sin + (p.y - cy) * cos } : p);
  for (const stroke of inkElementStrokes(element)) {
    const grow = reach + stroke.width / 2;
    const left = area.x - grow;
    const top = area.y - grow;
    const right = area.x + area.width + grow;
    const bottom = area.y + area.height + grow;
    const points = stroke.points;
    for (let i = 0; i < points.length; i += 1) {
      if (segmentMeetsBox(drawn(points[Math.max(0, i - 1)]!), drawn(points[i]!), left, top, right, bottom)) return true;
    }
  }
  return false;
}

/**
 * The ops that rub out the ink within `reach` of the eraser's `path` from these ink elements: each touched element
 * patched to the pieces left (fresh stroke ids from `newStrokeId`), or deleted when nothing is left; null when the
 * eraser touched no ink.
 */
export function cutBoardInk(
  elements: readonly BoardElement[],
  path: ReadonlyArray<{ x: number; y: number }>,
  reach: number,
  newStrokeId: (elementId: string) => string,
): BoardOp[] | null {
  if (path.length === 0) return null;
  const eraser: DocumentInkPoint[] = path.map((point) => ({ x: point.x, y: point.y }));
  const ops: BoardOp[] = [];
  for (const element of elements) {
    if (element.kind !== "ink") continue;
    const strokes = strokesOf(element);
    let touched = false;
    const kept: BoardInkStroke[] = [];
    for (const stroke of strokes) {
      const samples: DocumentInkPoint[] = stroke.points.map((point) => (point.pressure === undefined ? { x: point.x, y: point.y } : { x: point.x, y: point.y, p: point.pressure }));
      const pieces = documentInkEraserCut(samples, eraser, reach, stroke.width);
      if (!pieces) {
        kept.push(stroke);
        continue;
      }
      touched = true;
      for (const { from, to } of pieces) {
        const piece = documentInkPolylineBetween(samples, from, to);
        if (piece.length < 2) continue;
        kept.push({
          ...stroke,
          id: newStrokeId(element.id),
          points: piece.map((point) => (point.p === undefined ? { x: point.x, y: point.y } : { x: point.x, y: point.y, pressure: point.p })),
        });
      }
    }
    if (!touched) continue;
    ops.push(kept.length ? { op: "patch", id: element.id, set: { xywh: inkBounds(kept), data: { strokes: kept as unknown as Record<string, unknown>[] } } } : { op: "delete", id: element.id });
  }
  return ops.length ? ops : null;
}
