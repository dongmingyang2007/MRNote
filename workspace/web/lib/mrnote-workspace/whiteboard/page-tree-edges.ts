/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { BoardEdge } from "./board-edges";
import type { CanvasRect } from "@/lib/canvas-connections";

import { connectorGeometry } from "./geometry";

export const PAGE_LINE_COLOR = "#7f9cc7";
export const PAGE_LINE_WIDTH = 1.5;

export function pageTreeEdges(
  /** Each page on the canvas and its box (world units). */
  rects: ReadonlyMap<string, CanvasRect>,
  /** A page's parent in the notebook's tree. */
  parentOf: (pageId: string) => string | null | undefined,
): BoardEdge[] {
  const out: BoardEdge[] = [];
  for (const [id, child] of rects) {
    let parentId = parentOf(id) ?? null;
    const seen = new Set<string>([id]);
    for (let depth = 0; parentId && !rects.has(parentId) && depth < 64 && !seen.has(parentId); depth += 1) {
      seen.add(parentId);
      parentId = parentOf(parentId) ?? null;
    }
    const parent = parentId ? rects.get(parentId) : undefined;
    if (!parentId || !parent || parentId === id) continue;
    // a child beside its parent (the tree's columns) is joined side to side however far down it stands; else the
    // nearer sides
    const right = child.x >= parent.x + parent.width;
    const left = child.x + child.width <= parent.x;
    const geometry = connectorGeometry(parent, child, "curve", right ? { fromAnchor: "e", toAnchor: "w" } : left ? { fromAnchor: "w", toAnchor: "e" } : {});
    out.push({
      id: `tree-${id}`,
      path: geometry.path,
      color: PAGE_LINE_COLOR,
      width: PAGE_LINE_WIDTH,
      dash: "solid",
      startArrow: false,
      endArrow: true,
      startEnd: "none",
      endEnd: "arrow",
      startAt: geometry.from,
      endAt: geometry.to,
      selected: false,
      onPointerDown: () => undefined,
    });
  }
  return out;
}
