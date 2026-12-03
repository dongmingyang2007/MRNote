/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { fitInkStrokeToShape, inkSamplesForFitting, type InkShapeFit } from "@/lib/office-ink-shape-fit";

import { inkBounds, inkElementStrokes } from "./ink-erase";
import type { BoardElement, BoardOp, XYWH } from "./model";

interface Stroke {
  points: { x: number; y: number; pressure?: number }[];
  tool?: string;
  color?: string;
  width?: number;
  opacity?: number;
  id?: string;
}

/** An ink element's strokes where they are drawn: in its box, wherever it was moved or resized to (ink-erase). */
export function inkStrokes(element: BoardElement): Stroke[] {
  return inkElementStrokes<Stroke & { width: number }>(element);
}

const PRESET_OF: Record<string, { type?: string; preset?: string }> = {
  rectangle: { type: "rect" },
  ellipse: { type: "ellipse" },
  diamond: { type: "diamond" },
  triangle: { type: "triangle" },
  "right-triangle": { preset: "rtTriangle" },
};

function boxOf(points: readonly { x: number; y: number }[], pad = 0): XYWH {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const left = Math.min(...xs) - pad;
  const top = Math.min(...ys) - pad;
  return [Math.floor(left), Math.floor(top), Math.ceil(Math.max(...xs) + pad - left) + 1, Math.ceil(Math.max(...ys) + pad - top) + 1];
}

/**
 * Ink to Shape on the selected ink: the ops that put the shapes (and lines) the strokes are and keep the rest as ink
 * (or take the ink away when nothing is left). Null: no stroke is a shape.
 */
export function inkToShapeOps(elements: readonly BoardElement[], newId: () => string, nextKey: () => string): BoardOp[] | null {
  const ops: BoardOp[] = [];
  let made = 0;
  for (const element of elements) {
    const strokes = inkStrokes(element);
    const kept: Stroke[] = [];
    for (const stroke of strokes) {
      const fit: InkShapeFit | null = stroke.points.length ? fitInkStrokeToShape(inkSamplesForFitting(stroke.points)) : null;
      const color = typeof stroke.color === "string" ? stroke.color : "#1f2328";
      const width = typeof stroke.width === "number" ? stroke.width : 2;
      if (fit && (fit.kind === "line" || fit.kind === "arrow")) {
        ops.push({
          op: "put",
          id: newId(),
          kind: "connector",
          xywh: boxOf([fit.start, fit.end]),
          z: nextKey(),
          data: { from: { point: [fit.start.x, fit.start.y] }, to: { point: [fit.end.x, fit.end.y] }, style: { route: "straight", color, width, start_arrow: "none", end_arrow: fit.kind === "arrow" ? "arrow" : "none" } },
          base_version: 0,
        });
        made += 1;
        continue;
      }
      const preset = fit && fit.kind !== "polygon" ? PRESET_OF[fit.kind] : undefined;
      if (fit && preset && "box" in fit) {
        const { left, top, width: w, height: h } = fit.box;
        ops.push({
          op: "put",
          id: newId(),
          kind: "shape",
          xywh: [Math.round(left), Math.round(top), Math.max(8, Math.round(w)), Math.max(8, Math.round(h))],
          z: nextKey(),
          data: { ...preset, fill: "transparent", stroke: { color, width }, ...("flipH" in fit && fit.flipH ? { flip_h: true } : {}) },
          base_version: 0,
        });
        made += 1;
        continue;
      }
      kept.push(stroke);
    }
    if (kept.length === strokes.length) continue;
    if (kept.length) {
      // (the box the strokes are kept in: their bounds, as the pen writes it)
      ops.push({ op: "patch", id: element.id, set: { xywh: inkBounds(kept.map((stroke) => ({ points: stroke.points, width: stroke.width ?? 2 }))), data: { strokes: kept } } });
    } else ops.push({ op: "delete", id: element.id });
  }
  return made ? ops : null;
}

/** The selected ink's strokes as the reader takes them (points only), and the box they fill. */
export function inkForReading(elements: readonly BoardElement[]): { strokes: { x: number; y: number }[][]; box: XYWH } | null {
  const strokes = elements.flatMap((element) => inkStrokes(element).map((stroke) => stroke.points.map(({ x, y }) => ({ x, y }))));
  const all = strokes.flat();
  return all.length ? { strokes, box: boxOf(all) } : null;
}

/** Ink read as words (a text box) or as math (an equation), put where the ink was, the ink taken away. */
export function inkReadOps(elements: readonly BoardElement[], mode: "text" | "math", value: string, box: XYWH, newId: () => string, nextKey: () => string): BoardOp[] {
  const [x, y, w, h] = box;
  // a line of handwriting about as tall as the box: the words a little smaller than it
  const size = Math.max(12, Math.min(120, Math.round(h * 0.7)));
  const put: BoardOp =
    mode === "math"
      ? { op: "put", id: newId(), kind: "equation", xywh: [x, y, Math.max(80, w), Math.max(32, h)], z: nextKey(), data: { latex: value, font_size: size }, base_version: 0 }
      : {
          op: "put",
          id: newId(),
          kind: "text",
          xywh: [x, y, Math.max(80, w), Math.max(32, Math.round(size * 1.5))],
          z: nextKey(),
          data: { doc: { type: "doc", content: value.split("\n").map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })) }, font_size: size },
          base_version: 0,
        };
  return [put, ...elements.map((element): BoardOp => ({ op: "delete", id: element.id }))];
}

/** Every stroke in a new colour, or a new width (Pens: the selected ink restyled). */
export function inkRestyled(element: BoardElement, change: { color?: string; width?: number }): Record<string, unknown> {
  return { strokes: inkStrokes(element).map((stroke) => ({ ...stroke, ...(change.color ? { color: change.color } : {}), ...(change.width ? { width: change.width } : {}) })) };
}
