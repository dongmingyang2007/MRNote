/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { PresentationBlock } from "@/components/console/editor/native-document/documentCommands";

import { newElementId, type BoardElement, type BoardOp, type XYWH } from "../model";
import { elementBlock } from "./block-element";

export const CANVAS_SLIDE_ID = "canvas";

/** The deck's unit: EMU per CSS px. */
export const EMU_PER_PX = 9525;

/** The part of the canvas the slide is (world px). */
export interface CanvasView {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const WHOLE: CanvasView = { x: 0, y: 0, width: 1280, height: 720 };

export interface CanvasSlide {
  readonly id: string;
  readonly blocks: readonly PresentationBlock[];
  readonly [key: string]: unknown;
}

interface BoardRead {
  get(id: string): BoardElement | undefined;
  order(): readonly string[];
}

type GeometryKey = "left" | "top" | "width" | "height";

/** A block element's block, placed at its element's box on the slide `view` is (EMU from the view's top left). */
export function placedBlock(element: BoardElement, view: CanvasView = WHOLE): PresentationBlock | null {
  const block = elementBlock(element);
  if (!block) return null;
  const [x, y, w, h] = element.xywh;
  return { ...block, left: Math.round((x - view.x) * EMU_PER_PX), top: Math.round((y - view.y) * EMU_PER_PX), width: Math.round(w * EMU_PER_PX), height: Math.round(h * EMU_PER_PX) } as unknown as PresentationBlock;
}

/** The board as one slide, the part `view` is: its block elements, in the board's order. */
export function canvasSlide(board: BoardRead, view: CanvasView = WHOLE): CanvasSlide {
  const blocks: PresentationBlock[] = [];
  for (const id of board.order()) {
    const element = board.get(id);
    if (element?.kind !== "block") continue;
    const placed = placedBlock(element, view);
    if (placed) blocks.push(placed);
  }
  return { id: CANVAS_SLIDE_ID, blocks, widthEmu: Math.round(view.width * EMU_PER_PX), heightEmu: Math.round(view.height * EMU_PER_PX), view };
}

function boxOf(block: PresentationBlock, fallback: XYWH | null, view: CanvasView): XYWH {
  const record = block as unknown as Record<string, unknown>;
  const read = (key: GeometryKey) => (typeof record[key] === "number" && Number.isFinite(record[key]) ? (record[key] as number) / EMU_PER_PX : null);
  const [x, y, w, h] = fallback ?? [view.x + view.width / 2 - 100, view.y + view.height / 2 - 40, 200, 80];
  const left = read("left");
  const top = read("top");
  return [Math.round(left === null ? x : left + view.x), Math.round(top === null ? y : top + view.y), Math.max(1, Math.round(read("width") ?? w)), Math.max(1, Math.round(read("height") ?? h))];
}

/** A block as an element keeps it: no geometry of its own, its id the element's. */
function storedBlock(block: PresentationBlock): Record<string, unknown> {
  const { left: _l, top: _t, width: _w, height: _h, rotation: _r, ...rest } = block as unknown as Record<string, unknown>;
  void _l;
  void _t;
  void _w;
  void _h;
  void _r;
  return rest;
}

/**
 * The ops a committed slide means for the board: added blocks put (on top of the order, `topKey()` each), changed
 * blocks patched, removed blocks deleted. Blocks of the slide that are no element's block are new.
 */
export function slideCommitOps(board: BoardRead, before: CanvasSlide, after: CanvasSlide, topKey: () => string, view: CanvasView = WHOLE): BoardOp[] {
  const ops: BoardOp[] = [];
  const was = new Map(before.blocks.map((block) => [block.id, block] as const));
  const kept = new Set<string>();
  for (const block of after.blocks) {
    const id = typeof block.id === "string" && block.id ? block.id : newElementId();
    kept.add(id);
    const element = board.get(id);
    const prior = was.get(id);
    if (!element || element.kind !== "block") {
      ops.push({ op: "put", id, kind: "block", xywh: boxOf(block, null, view), z: topKey(), data: { block: { ...storedBlock(block), id } }, base_version: 0 });
      continue;
    }
    if (prior === block) continue;
    const box = boxOf(block, element.xywh, view);
    const set: { xywh?: XYWH; data?: Record<string, unknown> } = {};
    if (box.some((value, index) => value !== element.xywh[index])) set.xywh = box;
    const nextBlock = { ...storedBlock(block), id };
    if (JSON.stringify(nextBlock) !== JSON.stringify({ ...((element.data.block as Record<string, unknown>) ?? {}), id })) set.data = { block: nextBlock };
    if (set.xywh || set.data) ops.push({ op: "patch", id, set });
  }
  for (const id of was.keys()) if (!kept.has(id) && board.get(id)) ops.push({ op: "delete", id });
  return ops;
}
