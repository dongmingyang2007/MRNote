/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { CSSProperties } from "react";

import { officeWordArtRecipe } from "@/lib/office-wordart-gallery";
import type { OfficeTextPaint } from "@/lib/office-text-paint";
import { applyRunFormat, mergeRuns, runsFromText, textFromRuns, type RunStyle, type TextRun } from "@/lib/presentation-runs";
import { runStyleCss, runTextPaintCss } from "@/lib/presentation/text-layout-css";

import { docFromText, textFromDoc, type BoardElement, type RichDoc } from "./model";
import { textEffectPaint, type TextBoxFormat, type TextBoxPatch } from "./text-format";

export type { TextRun, RunStyle };

/** A text box's runs: its own, or its words as one run (a box from before runs). */
export function runsOf(element: BoardElement): TextRun[] {
  const stored = element.data.runs;
  const words = textFromDoc(element.data.doc);
  if (Array.isArray(stored)) {
    const runs = mergeRuns(stored.filter((run): run is TextRun => Boolean(run) && typeof (run as TextRun).text === "string"));
    if (textFromRuns(runs) === words || !element.data.doc) return runs;
  }
  return words ? runsFromText(words) : [];
}

/** A run's look on the board (its size in the board's px). */
export function runCss(style: RunStyle | undefined): CSSProperties {
  if (!style) return {};
  return { ...runStyleCss(style, "design-px"), ...(runTextPaintCss(style) ?? {}) };
}

const PLAIN: OfficeTextPaint = { fill: "#1f2328", outline: "none", outlineWidthPt: 0 };

/** The ribbon's text box format as a run format (a function of each covered run's own style). */
export function runPatchOf(patch: TextBoxPatch): ((style: RunStyle | undefined) => Partial<RunStyle>) | null {
  const keys = Object.keys(patch);
  if (!keys.some((key) => ["font", "font_size", "bold", "italic", "underline", "wordart", "text_fill", "text_outline", "text_effect", "color"].includes(key))) return null;
  return (style) => {
    const out: Partial<RunStyle> = {};
    if ("font" in patch) out.fontFamily = patch.font ?? undefined;
    if (typeof patch.font_size === "number") out.fontSize = patch.font_size;
    if ("bold" in patch) out.bold = patch.bold === true;
    if ("italic" in patch) out.italic = patch.italic === true;
    if ("underline" in patch) out.underline = patch.underline === true;
    let paint: OfficeTextPaint | undefined = style?.textPaint as OfficeTextPaint | undefined;
    // a WordArt style replaces the words' fill, outline and effect (and is bold, as the gallery draws it)
    if ("wordart" in patch) {
      const recipe = patch.wordart?.style ? officeWordArtRecipe(patch.wordart.style) : null;
      paint = recipe ? { ...recipe.paint } : undefined;
      if (recipe) out.bold = true;
      out.color = undefined;
    }
    // (a style applied gives the words' own fill, outline and effect back to it: the patch's nulls are that, done)
    if ("wordart" in patch) {
      if (paint !== (style?.textPaint as OfficeTextPaint | undefined)) out.textPaint = paint;
      return out;
    }
    // Text Fill / the Font Color: the words' fill, over the style's
    const fill = "text_fill" in patch ? patch.text_fill : "color" in patch ? patch.color : undefined;
    if (fill !== undefined) {
      if (fill && fill !== "none") {
        const { fillGradient: _g, fillPattern: _p, fillOpacity: _o, ...rest } = paint ?? PLAIN;
        void _g;
        void _p;
        void _o;
        paint = paint ? { ...rest, fill } : undefined;
        out.color = fill;
      } else if (fill === "none") {
        paint = { ...(paint ?? PLAIN), fill: "none" };
      } else {
        out.color = undefined;
      }
    }
    if ("text_outline" in patch) {
      const color = patch.text_outline;
      paint = color && color !== "none"
        ? { ...(paint ?? { ...PLAIN, fill: style?.color ?? PLAIN.fill }), outline: color, outlineWidthPt: patch.text_outline_width ?? Math.max(paint?.outlineWidthPt ?? 0, 0.75) }
        : paint ? { ...paint, outline: "none", outlineWidthPt: 0 } : undefined;
    }
    if ("text_effect" in patch) {
      const effect = patch.text_effect ?? "none";
      paint = textEffectPaint(paint ?? { ...PLAIN, fill: style?.color ?? PLAIN.fill }, effect === null ? "none" : effect);
    }
    if (paint !== (style?.textPaint as OfficeTextPaint | undefined)) out.textPaint = paint;
    return out;
  };
}

/** The runs with a format on [start, end): the words selected, or (0, length) for the box selected whole. */
export function formatRuns(runs: readonly TextRun[], start: number, end: number, patch: TextBoxPatch): TextRun[] | null {
  const run = runPatchOf(patch);
  if (!run) return null;
  return applyRunFormat(runs, start, end, run);
}

/** The board patch for a box's runs: the runs and the doc's words with them. */
export function runsData(runs: readonly TextRun[]): { runs: TextRun[]; doc: RichDoc } {
  return { runs: [...runs], doc: docFromText(textFromRuns(runs)) };
}

/**
 * The format of the words selected while writing, as the ribbon reads it (PowerPoint's): one format a run the
 * selection covers -- the run's own over the box's -- or the caret's run (the one before it) when nothing is selected.
 * Where they differ the ribbon shows no value (a blank font box, a button not lit).
 */
export function runFormatsAt(runs: readonly TextRun[], start: number, end: number, box: TextBoxFormat): TextBoxFormat[] {
  const merged = mergeRuns(runs);
  const covered: TextRun[] = [];
  let cursor = 0;
  const caret = start === end;
  const at = caret ? Math.max(0, start - 1) : -1;
  for (const run of merged) {
    const from = cursor;
    const to = cursor + run.text.length;
    cursor = to;
    if (caret ? at >= from && at < to : to > start && from < end) covered.push(run);
  }
  if (!covered.length) return [box];
  return covered.map((run) => {
    const style = run.style;
    const paint = style?.textPaint as OfficeTextPaint | undefined;
    return {
      ...box,
      font: style?.fontFamily ?? box.font,
      sizePx: typeof style?.fontSize === "number" ? style.fontSize : box.sizePx,
      bold: style?.bold ?? box.bold,
      italic: style?.italic ?? box.italic,
      underline: style?.underline ?? box.underline,
      textFill: style?.color ?? (paint && typeof paint.fill === "string" ? paint.fill : null) ?? box.textFill,
      textOutline: paint ? (paint.outline === "none" ? "none" : paint.outline ?? null) : box.textOutline,
    };
  });
}
