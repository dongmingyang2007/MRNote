/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { CSSProperties } from "react";

import { OFFICE_THEME_PALETTES } from "@/lib/office-color-palette";
import { officeShapeStyleRecipes, type OfficeShapeStyleRecipe } from "@/lib/office-shape-style-catalog";
import type { OfficeShapeGradient } from "@/lib/office-shape-paint";

import type { BoardElement } from "./model";

export const SHAPE_EFFECTS = ["shadow", "glow", "reflection", "soft_edge", "bevel"] as const;
export type ShapeEffect = (typeof SHAPE_EFFECTS)[number];

/** The gallery's styles in the default Office theme (the canvas has no deck theme of its own). */
export const CANVAS_SHAPE_STYLES: readonly OfficeShapeStyleRecipe[] = officeShapeStyleRecipes(OFFICE_THEME_PALETTES[0].accents);

export interface ShapeFormat {
  fill: string | null;
  stroke: { color: string; width: number; dash: "solid" | "dash" | "dot" };
  style: string | null;
  effect: ShapeEffect | "none";
  textColor: string | null;
}

export interface ShapeStroke {
  color?: string;
  width?: number;
  dash?: "solid" | "dash" | "dot";
}

export type ShapePatch = Partial<{
  fill: string | null;
  stroke: ShapeStroke;
  style: string | null;
  effect: ShapeEffect | "none" | null;
  text_color: string | null;
  lock_aspect: true | null;
}>;

export function shapeFormat(element: BoardElement): ShapeFormat {
  const d = element.data;
  const stroke = (d.stroke ?? {}) as ShapeStroke;
  return {
    fill: typeof d.fill === "string" ? d.fill : null,
    stroke: { color: stroke.color ?? "#3b5bdb", width: typeof stroke.width === "number" ? stroke.width : 2, dash: stroke.dash === "dash" || stroke.dash === "dot" ? stroke.dash : "solid" },
    style: typeof d.style === "string" ? d.style : null,
    effect: (SHAPE_EFFECTS as readonly string[]).includes(String(d.effect)) ? (d.effect as ShapeEffect) : "none",
    textColor: typeof d.text_color === "string" ? d.text_color : null,
  };
}

/** px per point: a Shape Style's line is in points, the board's in px. */
const PX_PER_PT = 4 / 3;

/** A Shape Style applied: its fill, its line, its effect and its words' colour together. */
export function shapeStylePatch(recipe: OfficeShapeStyleRecipe, element: BoardElement): ShapePatch {
  const stroke = (element.data.stroke ?? {}) as ShapeStroke;
  return {
    style: recipe.id,
    fill: recipe.fill,
    stroke: { ...stroke, color: recipe.stroke, width: Math.round(recipe.strokeWidth * PX_PER_PT * 10) / 10 },
    text_color: recipe.textColor,
    effect: recipe.shadow || recipe.shapeShadow ? "shadow" : null,
  };
}

/** The gradient a shape draws: its style's own, while its fill is still the style's. */
export function shapeGradient(element: BoardElement): OfficeShapeGradient | undefined {
  const format = shapeFormat(element);
  if (!format.style) return undefined;
  const recipe = CANVAS_SHAPE_STYLES.find((each) => each.id === format.style);
  return recipe?.fillGradient && recipe.fill === format.fill ? recipe.fillGradient : undefined;
}

/** A shape's effect, drawn on its art (a shadow, a glow in its line's colour, soft edges, a reflection, a bevel's light). */
export function shapeEffectCss(element: BoardElement): CSSProperties | undefined {
  const format = shapeFormat(element);
  switch (format.effect) {
    case "shadow":
      return { filter: "drop-shadow(2px 3px 3px rgb(0 0 0 / 0.35))" };
    case "glow":
      return { filter: `drop-shadow(0 0 4px ${format.stroke.color}) drop-shadow(0 0 8px ${format.stroke.color})` };
    case "soft_edge":
      return { filter: "blur(1.2px)" };
    case "reflection":
      return { WebkitBoxReflect: "below 2px linear-gradient(transparent 55%, rgb(0 0 0 / 0.28))" } as CSSProperties;
    case "bevel":
      return { filter: "drop-shadow(-1px -1px 0 rgb(255 255 255 / 0.7)) drop-shadow(1px 1px 0 rgb(0 0 0 / 0.3))" };
    default:
      return undefined;
  }
}
