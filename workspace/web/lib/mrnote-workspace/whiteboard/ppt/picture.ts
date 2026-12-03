/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * Pictures and icons on the canvas are the deck's (CANVAS-PPT-PORT P3). PURE.
 *
 * A picture is the deck's picture block (`type: "image"`: its crop as source fractions, Picture Style, Picture Border
 * in px with its line style, the shadow and Picture Effects), its bytes one of the notebook's attachments beside it
 * (`data.attachment`: the block's `src` is never stored, the canvas resolves it). An icon is PowerPoint's SVG graphic
 * (Insert > Icons: a picture block with `officeGraphicKind: "svg"` and its Graphics Fill), drawn from the icon
 * library's id beside it (`data.icon`). The canvas's own Picture Format ribbon and crop read a picture block as the
 * canvas picture it was (`pictureView`) and write back the deck's keys (`blockPictureData`), as a shape block does.
 */

import type { PresentationBlock } from "@/components/console/editor/native-document/documentCommands";
import { OFFICE_BEVEL_PRESETS, OFFICE_REFLECTION_VARIATIONS, officeBevelVariation, officeGlowVariation, officeSoftEdgeVariation } from "@/lib/office-picture-effects";

import type { BoardElement } from "../model";

/** px per pt: a canvas Picture Border is kept in points, the deck's in px. */
const PX_PER_PT = 4 / 3;
const DEFAULT_ICON_COLOR = "#1f2328";
/** The canvas's one Picture Effect, as the deck's own gallery value (the canvas glow is Accent 1, #4472c4). */
const EFFECTS = {
  glow: () => officeGlowVariation(5, "accent1", "#4472c4"),
  reflection: () => OFFICE_REFLECTION_VARIATIONS.find((each) => each.id === "halfTouching")!.value,
  softEdge: () => officeSoftEdgeVariation(10),
  bevel: () => officeBevelVariation(OFFICE_BEVEL_PRESETS[0]),
} as const;
const EFFECT_OF_KEY: Record<keyof typeof EFFECTS, string> = { glow: "glow", reflection: "reflection", softEdge: "soft_edge", bevel: "bevel" };
const KEY_OF_EFFECT: Record<string, keyof typeof EFFECTS> = { glow: "glow", reflection: "reflection", soft_edge: "softEdge", bevel: "bevel" };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const blockOf = (element: BoardElement) => record(element.data.block);

/** Whether a block element is an SVG graphic (an icon). */
export function isIconBlock(element: BoardElement | undefined): boolean {
  return Boolean(element) && element!.kind === "block" && blockOf(element!).type === "image" && blockOf(element!).officeGraphicKind === "svg";
}

/** Whether a block element is a picture (an attachment's bytes, formatted by Picture Format). */
export function isPictureBlock(element: BoardElement | undefined): boolean {
  return Boolean(element) && element!.kind === "block" && blockOf(element!).type === "image" && blockOf(element!).officeGraphicKind !== "svg";
}

/** The canvas picture's format (crop, style, border, effect, size) as the deck's picture block keys. */
function pictureKeys(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if ("picture_style" in data) out.pictureStylePreset = typeof data.picture_style === "string" ? data.picture_style : undefined;
  if ("crop" in data) {
    const crop = record(data.crop);
    out.cropRect = ["x", "y", "w", "h"].every((key) => typeof crop[key] === "number") ? { x: crop.x, y: crop.y, w: crop.w, h: crop.h } : undefined;
  }
  if ("border" in data) {
    const border = data.border === null ? null : record(data.border);
    if (!border || typeof border.color !== "string") Object.assign(out, { borderColor: undefined, borderWidth: undefined, borderStyle: undefined });
    else if (border.color === "none") Object.assign(out, { borderColor: undefined, borderWidth: 0, borderStyle: "none" });
    else
      Object.assign(out, {
        borderColor: border.color,
        borderWidth: Math.round((typeof border.width === "number" ? border.width : 1) * PX_PER_PT * 100) / 100,
        borderStyle: border.dash === "dashed" || border.dash === "dotted" ? border.dash : "solid",
      });
  }
  if ("effect" in data) {
    const effect = typeof data.effect === "string" ? data.effect : "none";
    out.shadow = effect === "shadow" ? true : undefined;
    const key = KEY_OF_EFFECT[effect];
    out.pictureEffects = key ? { [key]: EFFECTS[key]() } : undefined;
  }
  if ("natural" in data) {
    const natural = record(data.natural);
    out.pixelWidth = typeof natural.w === "number" ? natural.w : undefined;
    out.pixelHeight = typeof natural.h === "number" ? natural.h : undefined;
  }
  if ("alt" in data) out.alt = typeof data.alt === "string" ? data.alt : undefined;
  return out;
}

const defined = (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined));

/** The deck's picture block an older canvas picture becomes (its attachment stays beside it). */
export function pictureBlock(element: BoardElement): PresentationBlock {
  return defined({ id: element.id, type: "image", alt: "", ...pictureKeys(element.data) }) as unknown as PresentationBlock;
}

/** The deck's SVG graphic an older canvas icon becomes (its icon id stays beside it): its colour the Graphics Fill. */
export function iconBlock(element: BoardElement): PresentationBlock {
  const color = typeof element.data.color === "string" && /^#[0-9a-f]{6}$/iu.test(element.data.color) ? element.data.color.toLowerCase() : DEFAULT_ICON_COLOR;
  return { id: element.id, type: "image", officeGraphicKind: "svg", graphicFill: color, alt: "" } as unknown as PresentationBlock;
}

/** A picture block read as the canvas picture its ribbon and crop format (kind `image`, the canvas's keys). */
export function pictureView(element: BoardElement): BoardElement {
  const block = blockOf(element);
  const crop = record(block.cropRect);
  const effects = record(block.pictureEffects);
  const effectKey = (Object.keys(EFFECTS) as (keyof typeof EFFECTS)[]).find((key) => effects[key] && effects[key] !== "none");
  const width = typeof block.borderWidth === "number" ? block.borderWidth : null;
  const data: Record<string, unknown> = {
    ...element.data,
    attachment: element.data.attachment,
    ...(typeof block.pictureStylePreset === "string" ? { picture_style: block.pictureStylePreset } : {}),
    ...(["x", "y", "w", "h"].every((key) => typeof crop[key] === "number") ? { crop: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } } : {}),
    ...(block.borderStyle === "none" || width === 0
      ? { border: { color: "none", width: 0 } }
      : typeof block.borderColor === "string" && width !== null
        ? { border: { color: block.borderColor, width: Math.round((width / PX_PER_PT) * 100) / 100, dash: block.borderStyle === "dashed" || block.borderStyle === "dotted" ? block.borderStyle : "solid" } }
        : {}),
    effect: block.shadow === true ? "shadow" : effectKey ? EFFECT_OF_KEY[effectKey] : "none",
    ...(typeof block.pixelWidth === "number" && typeof block.pixelHeight === "number" ? { natural: { w: block.pixelWidth, h: block.pixelHeight } } : {}),
    ...(typeof block.alt === "string" && block.alt ? { alt: block.alt } : {}),
  };
  delete data.block;
  delete data.legacy;
  return { ...element, kind: "image", data };
}

/** A Picture Format patch (the canvas picture's keys) written into the picture block (the deck's keys). */
export function blockPictureData(element: BoardElement, patch: Record<string, unknown>): Record<string, unknown> {
  const block: Record<string, unknown> = { ...blockOf(element), id: element.id };
  const keys = pictureKeys(patch);
  for (const [key, value] of Object.entries(keys)) {
    if (value === undefined) delete block[key];
    else block[key] = value;
  }
  // (an effect replaces the one before it: the canvas has one Picture Effect)
  if ("effect" in patch && keys.shadow === undefined) delete block.shadow;
  const out: Record<string, unknown> = { block };
  // the element's own keys (its Alt Text, lock, ...) stay the element's
  for (const [key, value] of Object.entries(patch)) if (!["picture_style", "crop", "border", "effect", "natural", "alt"].includes(key)) out[key] = value;
  return out;
}

/** An icon block's Graphics Fill as the colour its drawing is made in. */
export function iconColor(element: BoardElement): string {
  const fill = blockOf(element).graphicFill;
  return typeof fill === "string" && /^#[0-9a-f]{6}$/iu.test(fill) ? fill.toLowerCase() : DEFAULT_ICON_COLOR;
}

/**
 * Graphics Format > Convert to Shape on an icon (PowerPoint's): the ops that replace it by its pieces -- each a freeform
 * shape in its place, drawn in its Graphics Fill / Outline, ungrouped as Office leaves them -- by the deck's own rule
 * (lib/presentation-office-graphic-shapes), standing where the icon stood among the board's things. `markup` is the
 * icon's SVG (the library's, made for it); null when it cannot be taken apart (turned, flipped, no pieces).
 */
export function iconAsShapesOps(
  element: BoardElement,
  markup: string,
  asShapes: (graphic: PresentationBlock, newId: () => string) => PresentationBlock[] | null,
  toSrc: (markup: string) => string,
  nextZ: string | null,
  newId: () => string,
  keyBetween: (low: string | null, high: string | null) => string,
): { ops: { op: string; [key: string]: unknown }[]; ids: string[] } | null {
  if (!isIconBlock(element)) return null;
  const [x, y, w, h] = element.xywh;
  const emu = 9525;
  const graphic = { ...blockOf(element), id: element.id, src: toSrc(markup), left: 0, top: 0, width: Math.round(w * emu), height: Math.round(h * emu), ...(typeof element.data.rotation === "number" && element.data.rotation ? { rotation: element.data.rotation } : {}), ...(element.data.flip_h === true ? { flipH: true } : {}), ...(element.data.flip_v === true ? { flipV: true } : {}) } as unknown as PresentationBlock;
  const shapes = asShapes(graphic, newId);
  if (!shapes?.length) return null;
  let key = element.z;
  const ops: { op: string; [key: string]: unknown }[] = [{ op: "delete", id: element.id }];
  const ids: string[] = [];
  for (const shape of shapes) {
    const record = shape as unknown as Record<string, number>;
    key = keyBetween(key, nextZ);
    const { left, top, width, height, ...stored } = record as unknown as Record<string, unknown>;
    void left;
    void top;
    void width;
    void height;
    ids.push(shape.id);
    ops.push({
      op: "put",
      id: shape.id,
      kind: "block",
      xywh: [Math.round(x + record.left / emu), Math.round(y + record.top / emu), Math.max(1, Math.round(record.width / emu)), Math.max(1, Math.round(record.height / emu))],
      z: key,
      group_id: element.group_id,
      data: { block: { ...stored, id: shape.id } },
      base_version: 0,
    });
  }
  return { ops, ids };
}
