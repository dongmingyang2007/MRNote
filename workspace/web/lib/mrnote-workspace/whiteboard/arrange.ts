/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { alignBlocks, distributeBlocks, type AlignEdge } from "@/lib/presentation-align";

import type { BoardElement, BoardOp } from "./model";
import { keyBetween } from "./z-key";

export type ZOrderAction = "bringForward" | "bringToFront" | "sendBackward" | "sendToBack";
export type AlignAction = "left" | "center" | "right" | "top" | "middle" | "bottom" | "distributeHorizontal" | "distributeVertical";
export type RotateAction = "rotateRight90" | "rotateLeft90" | "flipHorizontal" | "flipVertical";

interface Board {
  order(): readonly string[];
  get(id: string): BoardElement | undefined;
}

/**
 * The selection's z moves. Each selected element keeps its place among the others selected. Things inside a group
 * (selected without it: a SmartArt's shape picked) move only among that group's members, as PowerPoint's Selection Pane
 * moves an object in a group (Microsoft Support, "Use the Selection pane to manage objects").
 */
export function zOrderOps(board: Board, ids: readonly string[], action: ZOrderAction): BoardOp[] {
  const all = board.order();
  const chosen = new Set(ids.filter((id) => board.get(id)));
  if (!chosen.size) return [];
  const groups = new Set([...chosen].map((id) => board.get(id)?.group_id ?? null));
  const group = groups.size === 1 ? [...groups][0]! : null;
  const inGroup = group !== null && !chosen.has(group);
  // the order moved in: the group's members, or the whole board
  const order = inGroup ? all.filter((id) => board.get(id)?.group_id === group) : all;
  const keyOf = (id: string | undefined) => (id ? board.get(id)?.z ?? null : null);
  // the key just past `id` on the board, outside the selection (a bound that keeps a group's members inside it)
  const boardNeighbour = (id: string | undefined, step: 1 | -1) => {
    if (!inGroup || !id) return null;
    for (let at = all.indexOf(id) + step; at >= 0 && at < all.length; at += step) if (!chosen.has(all[at]!)) return keyOf(all[at]);
    return null;
  };
  const ops: BoardOp[] = [];
  if (action === "bringToFront" || action === "sendToBack") {
    const mine = order.filter((id) => chosen.has(id));
    const rest = order.filter((id) => !chosen.has(id));
    let low = action === "bringToFront" ? keyOf(rest[rest.length - 1]) ?? keyOf(order[order.length - 1]) : boardNeighbour(rest[0], -1);
    const high = action === "bringToFront" ? boardNeighbour(rest[rest.length - 1], 1) : keyOf(rest[0]);
    if (action === "bringToFront" && rest.length === 0) return [];
    if (action === "sendToBack" && rest.length === 0) return [];
    for (const id of mine) {
      const z = keyBetween(low, high);
      low = z;
      ops.push({ op: "patch", id, set: { z } });
    }
    return ops;
  }
  // one layer: past the next element up (or down) that is not selected; keys as this batch has moved them
  const keys = new Map(order.map((id) => [id, board.get(id)?.z ?? ""]));
  const working = [...order];
  const forward = action === "bringForward";
  for (const id of forward ? [...order].reverse() : [...order]) {
    if (!chosen.has(id)) continue;
    const at = working.indexOf(id);
    let next = forward ? at + 1 : at - 1;
    while (next >= 0 && next < working.length && chosen.has(working[next] as string)) next += forward ? 1 : -1;
    if (next < 0 || next >= working.length) continue;
    const pastId = working[next] as string;
    const beyond = working[forward ? next + 1 : next - 1];
    const past = keys.get(pastId) ?? null;
    const far = beyond ? keys.get(beyond) ?? null : null;
    const z = forward ? keyBetween(past, far) : keyBetween(far, past);
    keys.set(id, z);
    working.splice(at, 1);
    working.splice(working.indexOf(pastId) + (forward ? 1 : 0), 0, id);
    ops.push({ op: "patch", id, set: { z } });
  }
  return ops;
}

/** Whether an Align / Distribute action applies to this many objects (two to align, three to distribute). */
export function alignApplies(action: AlignAction, count: number): boolean {
  return action === "distributeHorizontal" || action === "distributeVertical" ? count >= 3 : count >= 2;
}

/** The deck's align edge for each of the ribbon's Align commands (lib/presentation-align). */
const DECK_EDGE: Record<Exclude<AlignAction, "distributeHorizontal" | "distributeVertical">, AlignEdge> = {
  left: "left",
  center: "hcenter",
  right: "right",
  top: "top",
  middle: "vcenter",
  bottom: "bottom",
};

/**
 * Align or distribute the selected elements with each other (their boxes; groups' members move with their group) --
 * by the deck's own rules (lib/presentation-align: `alignBlocks`, `distributeBlocks`), PowerPoint's Align Selected
 * Objects: aligned to the outermost edge or the middle of them all; distributed evenly between the outermost two,
 * which stay, in the order of their middles (Microsoft Support, "Align and arrange objects on a slide").
 */
export function alignOps(board: Board, ids: readonly string[], action: AlignAction): BoardOp[] {
  const items = ids.map((id) => board.get(id)).filter((element): element is BoardElement => Boolean(element));
  if (!alignApplies(action, items.length)) return [];
  const geometry = items.map((element) => ({ left: element.xywh[0], top: element.xywh[1], width: element.xywh[2], height: element.xywh[3] }));
  const laid =
    action === "distributeHorizontal" || action === "distributeVertical"
      ? distributeBlocks(geometry, action === "distributeHorizontal" ? "horizontal" : "vertical")
      : alignBlocks(geometry, DECK_EDGE[action]);
  const moved = new Map<string, [number, number]>();
  items.forEach((element, index) => moved.set(element.id, [laid[index]!.left, laid[index]!.top]));
  const ops: BoardOp[] = [];
  for (const [id, [nx, ny]] of moved) {
    const element = board.get(id) as BoardElement;
    const dx = Math.round(nx - element.xywh[0]);
    const dy = Math.round(ny - element.xywh[1]);
    if (!dx && !dy) continue;
    ops.push({ op: "patch", id, set: { xywh: [element.xywh[0] + dx, element.xywh[1] + dy, element.xywh[2], element.xywh[3]] } });
    // a group's members go with it
    if (element.kind === "group") {
      for (const member of board.order()) {
        const each = board.get(member);
        if (each?.group_id === id) ops.push({ op: "patch", id: member, set: { xywh: [each.xywh[0] + dx, each.xywh[1] + dy, each.xywh[2], each.xywh[3]] } });
      }
    }
  }
  return ops;
}

/** Rotate a quarter turn or flip: rotation in degrees on data (the board's turn), a flip as data.flip_h / flip_v. */
export function rotateOps(board: Board, ids: readonly string[], action: RotateAction): BoardOp[] {
  const ops: BoardOp[] = [];
  for (const id of ids) {
    const element = board.get(id);
    if (!element) continue;
    if (action === "rotateRight90" || action === "rotateLeft90") {
      const now = typeof element.data.rotation === "number" ? element.data.rotation : 0;
      let next = (now + (action === "rotateRight90" ? 90 : -90)) % 360;
      if (next > 180) next -= 360;
      if (next <= -180) next += 360;
      ops.push({ op: "patch", id, set: { data: { rotation: next === 0 ? null : next } } });
    } else {
      const key = action === "flipHorizontal" ? "flip_h" : "flip_v";
      ops.push({ op: "patch", id, set: { data: { [key]: element.data[key] === true ? null : true } } });
    }
  }
  return ops;
}
