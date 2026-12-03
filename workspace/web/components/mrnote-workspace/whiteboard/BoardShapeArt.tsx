"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { newShapeData, type BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";
import { shapeEffectCss, shapeGradient } from "@/lib/mrnote-workspace/whiteboard/shape-format";
import type { ShapeKind } from "@/lib/presentation-shapes";
import { OfficeShapePreview } from "@/components/office-ribbon/OfficeShapeCatalogPanel";
import { officeShapePreviewBleedFrame } from "@/lib/office-shape-catalog";

import styles from "./whiteboard.module.css";

/** The shape a new one of `type` will be, at a screen size (`scale`: the canvas zoom, which its line is drawn at),
 *  for its preview. */
export function shapePreviewElement(type: string, width: number, height: number, scale = 1): BoardElement {
  const data = newShapeData(type);
  const stroke = data.stroke as { color: string; width: number };
  return { id: "preview", kind: "shape", xywh: [0, 0, width, height], z: "", group_id: null, version: 0, data: { ...data, stroke: { ...stroke, width: stroke.width * scale } } };
}

/** A shape element's art: its preset's, else its own path's. */
export function BoardShapeArt({ element }: { element: BoardElement }) {
  return typeof element.data.preset === "string" ? <PresetShapeArt element={element} /> : <ShapeArt element={element} />;
}

function shapePath(type: string, w: number, h: number): string {
  switch (type) {
    case "ellipse":
      return `M ${w / 2} 0 A ${w / 2} ${h / 2} 0 1 1 ${w / 2} ${h} A ${w / 2} ${h / 2} 0 1 1 ${w / 2} 0 Z`;
    case "diamond":
      return `M ${w / 2} 0 L ${w} ${h / 2} L ${w / 2} ${h} L 0 ${h / 2} Z`;
    case "triangle":
      return `M ${w / 2} 0 L ${w} ${h} L 0 ${h} Z`;
    case "round_rect": {
      const r = Math.min(w, h) * 0.16;
      return `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
    }
    default:
      return `M 0 0 H ${w} V ${h} H 0 Z`;
  }
}

/** An Office preset shape (the deck's full gallery), drawn by the shared preset geometry at the element's own box. */
/** The shared preview's own extent of a few presets in its 0..100 view box (a gallery tile keeps air above and below a
 * rectangle or an ellipse); the rest span 5..95 both ways, the catalog's bleed frame. */
const PRESET_EXTENT: Readonly<Record<string, readonly [number, number, number, number]>> = {
  rectangle: [5, 9, 95, 91],
  "rounded-rectangle": [5, 9, 95, 91],
  ellipse: [5, 10, 95, 90],
};

/** Where the preview's <svg> stands, as fractions of the element's box, so that the shape's geometry fills the box
 * edge to edge (the selection and its handles stand on the same edges as the drawing). */
function presetFillFrame(kind: string): { left: number; top: number; width: number; height: number } {
  const extent = PRESET_EXTENT[kind];
  if (!extent) return officeShapePreviewBleedFrame(kind);
  const [x0, y0, x1, y1] = extent;
  return { left: -x0 / (x1 - x0), top: -y0 / (y1 - y0), width: 100 / (x1 - x0), height: 100 / (y1 - y0) };
}

export function PresetShapeArt({ element }: { element: BoardElement }) {
  const [, , w, h] = element.xywh;
  const kind = String(element.data.preset) as ShapeKind;
  const stroke = (element.data.stroke ?? {}) as { color?: string; width?: number; dash?: string };
  const frame = presetFillFrame(kind);
  const gradient = shapeGradient(element);
  return (
    <span
      className={styles.shapeArt}
      aria-hidden="true"
      style={{ position: "absolute", left: `${frame.left * 100}%`, top: `${frame.top * 100}%`, width: `${frame.width * 100}%`, height: `${frame.height * 100}%`, ...shapeEffectCss(element) }}
    >
      <OfficeShapePreview
        kind={kind}
        boxWidthPx={w}
        boxHeightPx={h}
        adjustments={(element.data.adjust as Record<string, number> | undefined) ?? null}
        fill={typeof element.data.fill === "string" ? element.data.fill : "transparent"}
        stroke={stroke.color ?? "#3b5bdb"}
        strokeWidth={typeof stroke.width === "number" ? stroke.width : 2}
        strokeStyle={stroke.dash === "dash" ? "dashed" : stroke.dash === "dot" ? "dotted" : "solid"}
        {...(gradient ? { fillGradient: gradient } : {})}
      />
    </span>
  );
}

export function ShapeArt({ element }: { element: BoardElement }) {
  const [, , w, h] = element.xywh;
  const stroke = (element.data.stroke ?? {}) as { color?: string; width?: number; dash?: string };
  const width = typeof stroke.width === "number" ? stroke.width : 2;
  // the geometry is the element's box itself (the stroke centred on it, as Office draws a shape's line): the
  // selection box and the handles stand on the same edges
  // a Shape Style's gradient (its fill still the style's): a linear gradient along the style's angle
  const gradient = shapeGradient(element);
  const gradientId = `board-fill-${element.id}`;
  const turn = (((gradient?.angle ?? 90) - 90) * Math.PI) / 180;
  return (
    <svg className={styles.shapeArt} width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true" style={shapeEffectCss(element)}>
      {gradient ? (
        <defs>
          <linearGradient id={gradientId} x1={0.5 - Math.cos(turn) / 2} y1={0.5 - Math.sin(turn) / 2} x2={0.5 + Math.cos(turn) / 2} y2={0.5 + Math.sin(turn) / 2}>
            {gradient.stops.map((stop, index) => (
              <stop key={index} offset={stop.position > 1 ? stop.position / 100 : stop.position} stopColor={stop.color} stopOpacity={stop.alpha ?? 1} />
            ))}
          </linearGradient>
        </defs>
      ) : null}
      <path
        d={shapePath(String(element.data.type ?? "rect"), w, h)}
        fill={gradient ? `url(#${gradientId})` : typeof element.data.fill === "string" ? element.data.fill : "transparent"}
        stroke={stroke.color ?? "#3b5bdb"}
        strokeWidth={width}
        strokeDasharray={stroke.dash === "dash" ? `${width * 4} ${width * 3}` : stroke.dash === "dot" ? `${width} ${width * 2}` : undefined}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
