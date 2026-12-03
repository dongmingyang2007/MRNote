/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { CSSProperties } from "react";

import { officeWordArtRecipe } from "@/lib/office-wordart-gallery";
import { officeTextPaintCss, type OfficeTextPaint } from "@/lib/office-text-paint";

import type { BoardElement } from "./model";

/** The Text Effects a text box keeps (one at a time; none is their absence). The server's TEXT_EFFECTS. */
export const TEXT_EFFECTS = ["shadow", "reflection", "glow", "bevel"] as const;
export type TextEffect = (typeof TEXT_EFFECTS)[number];

export interface TextBoxFormat {
  font: string | null;
  /** The words' size, CSS px (the ribbon says points). */
  sizePx: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: "left" | "center" | "right";
  lineHeight: number | null;
  wordArt: string | null;
  /** The words' own fill: a colour, "none", or null (the style's, or the plain colour). */
  textFill: string | null;
  textOutline: string | null;
  textEffect: TextEffect | "none";
}

/** What a patch may set (null removes the key: the server's merge). */
export type TextBoxPatch = Partial<{
  font: string | null;
  font_size: number;
  bold: true | null;
  italic: true | null;
  underline: true | null;
  align: "left" | "center" | "right";
  line_height: number | null;
  wordart: { style: string } | null;
  text_fill: string | null;
  text_outline: string | null;
  text_outline_width: number | null;
  text_effect: TextEffect | "none" | null;
  color: string | null;
  lock_aspect: true | null;
}>;

const HEX = /^#[0-9a-f]{6}$/i;

export function textBoxFormat(element: BoardElement): TextBoxFormat {
  const d = element.data;
  const wordart = d.wordart as { style?: unknown } | undefined;
  const legacyFill = (wordart as { fill?: unknown } | undefined)?.fill;
  return {
    font: typeof d.font === "string" ? d.font : null,
    sizePx: typeof d.font_size === "number" ? d.font_size : wordart?.style ? 40 : 24,
    bold: d.bold === true,
    italic: d.italic === true,
    underline: d.underline === true,
    align: d.align === "center" || d.align === "right" ? d.align : "left",
    lineHeight: typeof d.line_height === "number" ? d.line_height : null,
    wordArt: typeof wordart?.style === "string" ? wordart.style : null,
    textFill: typeof d.text_fill === "string" ? d.text_fill : typeof legacyFill === "string" ? legacyFill : typeof d.color === "string" ? d.color : null,
    textOutline: typeof d.text_outline === "string" ? d.text_outline : null,
    textEffect: (TEXT_EFFECTS as readonly string[]).includes(String(d.text_effect)) ? (d.text_effect as TextEffect) : "none",
  };
}

/** A WordArt style applied: the style, and the words' own fill, outline and effect given back to it. */
export function wordArtStylePatch(style: string): TextBoxPatch {
  return { wordart: { style }, text_fill: null, text_outline: null, text_outline_width: null, text_effect: null, color: null };
}

/** The effect's look, Office's first preset of each (Text Effects > Shadow > Offset, Glow 8 pt, Half Reflection, Circle bevel). */
export function textEffectPaint(paint: OfficeTextPaint, effect: TextEffect | "none"): OfficeTextPaint {
  const { shadow: _s, reflection: _r, glow: _g, bevel: _b, innerShadow: _i, rotation3d: _d, stated: _st, ...plain } = paint;
  void _s;
  void _r;
  void _g;
  void _b;
  void _i;
  void _d;
  void _st;
  if (effect === "shadow") return { ...plain, shadow: { color: "#000000", blur: 4, offsetX: 2, offsetY: 2, opacity: 0.4 } };
  if (effect === "reflection") return { ...plain, reflection: { opacity: 0.5, blur: 0.5, distance: 0, size: 55 } };
  if (effect === "glow") return { ...plain, glow: { color: HEX.test(plain.fill) ? plain.fill : "#4472c4", radius: 8, opacity: 0.6 } };
  if (effect === "bevel") return { ...plain, bevel: { width: 6, height: 6, depth: 0 } };
  return plain;
}

/**
 * A text box's look: its WordArt style's paint with the words' own fill, outline and effect over it (or plain words
 * in their colour), and its font, weight, slant, underline and line spacing.
 */
export function textBoxPaint(element: BoardElement): CSSProperties | undefined {
  const d = element.data;
  const format = textBoxFormat(element);
  // the ribbon's and the dock's galleries are PowerPoint's twenty (`ppt-wordart-<n>`, the default Office theme); a box
  // styled from the earlier fifteen keeps its look (officeWordArtRecipe reads both). Looking in the fifteen alone
  
  const recipe = format.wordArt ? officeWordArtRecipe(format.wordArt) ?? undefined : undefined;
  const ownFill = typeof d.text_fill === "string" ? d.text_fill : null;
  const ownOutline = typeof d.text_outline === "string" ? d.text_outline : null;
  const custom = Boolean(recipe) || ownFill !== null || ownOutline !== null || format.textEffect !== "none" || d.text_effect === "none";
  let css: CSSProperties = {};
  if (custom) {
    let paint: OfficeTextPaint = recipe
      ? { ...recipe.paint }
      : { fill: format.textFill && HEX.test(format.textFill) ? format.textFill : "#1f2328", outline: "none", outlineWidthPt: 0 };
    const legacy = (d.wordart as { fill?: unknown } | undefined)?.fill;
    const fill = ownFill ?? (typeof legacy === "string" ? legacy : null);
    if (fill === "none" || (fill && HEX.test(fill))) {
      const { fillGradient: _g, fillPattern: _p, fillOpacity: _o, ...rest } = paint;
      void _g;
      void _p;
      void _o;
      paint = { ...rest, fill };
    }
    if (ownOutline === "none") paint = { ...paint, outline: "none", outlineWidthPt: 0 };
    else if (ownOutline && HEX.test(ownOutline)) {
      const width = typeof d.text_outline_width === "number" ? d.text_outline_width : Math.max(paint.outlineWidthPt, 0.75);
      paint = { ...paint, outline: ownOutline, outlineWidthPt: Math.min(12, Math.max(0.25, width)) };
    }
    // an effect of the words' own over the style's; "none" stated takes the style's away (Text Effects > No ...)
    if (format.textEffect !== "none" || d.text_effect === "none") paint = textEffectPaint(paint, format.textEffect);
    try {
      css = { ...officeTextPaintCss(paint), ...(recipe ? { fontWeight: 700, lineHeight: 1.15 } : {}) };
    } catch {
      css = { color: HEX.test(paint.fill) ? paint.fill : undefined };
    }
  } else if (typeof d.color === "string") {
    css = { color: d.color };
  }
  if (format.font) css.fontFamily = format.font;
  if (format.bold) css.fontWeight = 700;
  if (format.italic) css.fontStyle = "italic";
  if (format.underline) css.textDecorationLine = "underline";
  if (format.lineHeight) css.lineHeight = format.lineHeight;
  // (centre was the box's own class; right had nothing to draw it)
  if (format.align !== "left") css.textAlign = format.align;
  return Object.keys(css).length ? css : undefined;
}

const CJK_FAMILY = /PingFang|Hiragino|Noto (Sans|Serif) (CJK|SC|TC|HK|JP|KR)|Source Han|Microsoft YaHei|Microsoft JhengHei|SimSun|SimHei|NSimSun|KaiTi|FangSong|Heiti|Songti|STHeiti|STSong|Yu Gothic|Yu Mincho|Meiryo|MS Gothic|MS Mincho|Malgun|Apple SD Gothic|Nanum|微软|宋体|黑体|楷体|苹方/i;
const SYSTEM_FAMILY = /^(-apple-system|system-ui|BlinkMacSystemFont|ui-sans-serif)$/i;
const GENERIC_FAMILY = /^(sans-serif|serif|monospace|cursive|fantasy|emoji|math|fangsong|ui-serif|ui-monospace|ui-rounded|Apple Color Emoji|Segoe UI Emoji|Segoe UI Symbol|Noto Color Emoji)$/i;

/**
 * The faces a CSS family list draws with, as a ribbon names them (PowerPoint shows the theme's body font when none is
 * set): the first Latin face and the first CJK face of the list. A system font is "System UI".
 */
export function effectiveFaces(stack: string): { latin: string; cjk: string | null } {
  const families = stack.split(",").map((each) => each.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const cjk = families.find((each) => CJK_FAMILY.test(each)) ?? null;
  const first = families.find((each) => !CJK_FAMILY.test(each) && !GENERIC_FAMILY.test(each));
  const latin = !first ? families[0] ?? "" : SYSTEM_FAMILY.test(first) ? "System UI" : first;
  return { latin, cjk };
}
