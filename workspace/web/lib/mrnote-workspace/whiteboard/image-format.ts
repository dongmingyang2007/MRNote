/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { CSSProperties } from "react";

import type { OfficePictureStyleOutline } from "@/lib/office-picture-styles/native";

import type { BoardElement, XYWH } from "./model";

export interface PictureCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PictureFormat {
  style: string | null;
  crop: PictureCrop | null;
  border: { color: string; width: number; dash: "solid" | "dashed" | "dotted" } | null;
  effect: string;
  natural: { w: number; h: number } | null;
}

export function pictureFormat(element: BoardElement): PictureFormat {
  const d = element.data;
  const crop = d.crop as PictureCrop | undefined;
  const border = d.border as { color?: string; width?: number; dash?: string } | undefined;
  const natural = d.natural as { w?: number; h?: number } | undefined;
  return {
    style: typeof d.picture_style === "string" ? d.picture_style : null,
    crop: crop && [crop.x, crop.y, crop.w, crop.h].every((n) => typeof n === "number") ? crop : null,
    border: border && typeof border.color === "string" ? { color: border.color, width: typeof border.width === "number" ? border.width : 1, dash: border.dash === "dashed" || border.dash === "dotted" ? border.dash : "solid" } : null,
    effect: typeof d.effect === "string" ? d.effect : "none",
    natural: natural && typeof natural.w === "number" && typeof natural.h === "number" ? { w: natural.w, h: natural.h } : null,
  };
}

/** EMU per point: a Picture Border's weight is kept in points, the shared drawing takes EMU. */
const EMU_PER_PT = 12700;

/** The Picture Border as the shared drawing takes it (null: the style's own line). */
export function pictureOutline(format: PictureFormat): OfficePictureStyleOutline | null {
  if (!format.border) return null;
  if (format.border.color === "none" || format.border.width <= 0) return "none";
  return { widthEmu: Math.round(format.border.width * EMU_PER_PT), color: format.border.color, dash: format.border.dash };
}

/**
 * Crop > Aspect Ratio: the largest centred part of the picture in `ratio` (width / height), and the element's new box
 * (its width kept, its height the ratio's).
 */
export function cropToRatio(element: BoardElement, ratio: number): { crop: PictureCrop; xywh: XYWH } {
  const format = pictureFormat(element);
  const [x, y, w] = element.xywh;
  const natural = format.natural ?? { w: element.xywh[2], h: element.xywh[3] };
  const pictureRatio = natural.w / natural.h;
  const crop: PictureCrop =
    pictureRatio > ratio
      ? { x: (1 - ratio / pictureRatio) / 2, y: 0, w: ratio / pictureRatio, h: 1 }
      : { x: 0, y: (1 - pictureRatio / ratio) / 2, w: 1, h: pictureRatio / ratio };
  const round = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
  return { crop: { x: round(crop.x), y: round(crop.y), w: round(crop.w), h: round(crop.h) }, xywh: [x, y, w, Math.max(8, Math.round(w / ratio))] };
}

/** Reset the crop: the whole picture, in its own proportions at the element's width. */
export function uncropped(element: BoardElement): XYWH {
  const format = pictureFormat(element);
  const [x, y, w] = element.xywh;
  const natural = format.natural;
  return natural ? [x, y, w, Math.max(8, Math.round((w * natural.h) / natural.w))] : element.xywh;
}

/** One Picture Effect over the picture (a style's own effects are its drawing's). */
export function pictureEffectCss(format: PictureFormat): CSSProperties | undefined {
  switch (format.effect) {
    case "shadow":
      return { filter: "drop-shadow(3px 4px 4px rgb(0 0 0 / 0.35))" };
    case "glow":
      return { filter: "drop-shadow(0 0 6px rgb(68 114 196 / 0.75)) drop-shadow(0 0 10px rgb(68 114 196 / 0.5))" };
    case "soft_edge":
      return { maskImage: "radial-gradient(ellipse at center, #000 60%, transparent 100%)", WebkitMaskImage: "radial-gradient(ellipse at center, #000 60%, transparent 100%)" } as CSSProperties;
    case "reflection":
      return { WebkitBoxReflect: "below 2px linear-gradient(transparent 55%, rgb(0 0 0 / 0.3))" } as CSSProperties;
    case "bevel":
      return { filter: "drop-shadow(-1px -1px 0 rgb(255 255 255 / 0.8)) drop-shadow(2px 2px 1px rgb(0 0 0 / 0.35))" };
    default:
      return undefined;
  }
}
