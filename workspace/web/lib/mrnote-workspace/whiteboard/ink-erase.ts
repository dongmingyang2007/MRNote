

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

const strokesOf = (element: BoardElement): BoardInkStroke[] => (Array.isArray(element.data.strokes) ? (element.data.strokes as BoardInkStroke[]) : []);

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
