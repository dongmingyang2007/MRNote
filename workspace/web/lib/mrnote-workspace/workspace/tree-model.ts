/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { treeOrder, type DropPlace, type PageMove, type TreePage } from "@/lib/workspace-objects/page-tree";





export const TREE_ROW_PX = 50;
export const TREE_ROW_START_PX = 14;
export const TREE_ROW_GAP_PX = 12;
export const TREE_INDENT_PX = 34;

export interface TreeRowModel<P> {
  readonly page: P;
  readonly depth: number;
  readonly children: number;
}

export interface StampedPage extends TreePage {
  readonly last_edited_at?: string;
  readonly updated_at?: string;
}

/** Where a drop lands given the pointer's height in the row and its distance from the row's left. */
export function treeDropTarget<P extends TreePage>(
  pages: readonly P[],
  row: TreeRowModel<P>,
  offsetY: number,
  height: number,
  offsetX: number,
): { targetId: string; place: DropPlace; depth: number } {
  const ratio = height > 0 ? offsetY / height : 0.5;
  const place: DropPlace = ratio < 0.25 ? "before" : ratio > 0.75 ? "after" : "inside";
  if (place !== "after") return { targetId: row.page.id, place, depth: place === "inside" ? row.depth + 1 : row.depth };
  
  const wanted = Math.max(0, Math.min(row.depth, Math.floor(offsetX / TREE_INDENT_PX)));
  let target: P = row.page;
  let depth = row.depth;
  const byId = new Map(pages.map((page) => [page.id, page]));
  while (depth > wanted) {
    const parent = target.parent_page_id ? byId.get(target.parent_page_id) : undefined;
    if (!parent) break;
    target = parent;
    depth -= 1;
  }
  return { targetId: target.id, place: "after", depth };
}

function pageStamp(page: StampedPage): number {
  const value = page.last_edited_at || page.updated_at;
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : 0;
}

/** A section's rows: the tree in its own order, or flat by last edit; `limit` counts top-level pages. */
export function sectionRows<P extends StampedPage>(
  pages: readonly P[],
  closed: ReadonlySet<string>,
  sort: "manual" | "edited",
  limit: number,
): { rows: TreeRowModel<P>[]; more: number } {
  if (sort === "edited") {
    const sorted = [...pages].sort((a, b) => pageStamp(b) - pageStamp(a));
    return { rows: sorted.slice(0, limit).map((page) => ({ page, depth: 0, children: 0 })), more: Math.max(0, sorted.length - limit) };
  }
  const all = treeOrder(pages, closed);
  let tops = 0;
  const rows: TreeRowModel<P>[] = [];
  let more = 0;
  for (const row of all) {
    if (row.depth === 0) tops += 1;
    if (tops > limit) {
      if (row.depth === 0) more += 1;
      continue;
    }
    rows.push({ page: row.page, depth: row.depth, children: row.children });
  }
  return { rows, more };
}

/** The moves that put the given pages back where they are now (a move's undo). */
export function inverseMoves(pages: readonly TreePage[], moves: readonly PageMove[]): PageMove[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  return moves
    .map((move) => byId.get(move.id))
    .filter((page): page is TreePage => Boolean(page))
    .map((page) => ({ id: page.id, parent_page_id: page.parent_page_id ?? null, sort_order: page.sort_order ?? 0 }));
}


 
export function subtreeIds(pages: readonly TreePage[], rootId: string): Set<string> {
  const under = new Map<string, string[]>();
  for (const page of pages) {
    if (!page.parent_page_id) continue;
    const list = under.get(page.parent_page_id) ?? [];
    list.push(page.id);
    under.set(page.parent_page_id, list);
  }
  const ids = new Set<string>([rootId]);
  const frontier = [rootId];
  while (frontier.length) {
    for (const child of under.get(frontier.pop()!) ?? []) {
      if (ids.has(child)) continue;
      ids.add(child);
      frontier.push(child);
    }
  }
  return ids;
}

/** The pages a list had and the next one has not (gone to Trash, deleted, or out of reach). An empty
 * next list says nothing: a list that failed or has not come in yet is not a list without pages. */
export function pagesGone(before: ReadonlySet<string>, now: readonly TreePage[]): Set<string> {
  if (!now.length) return new Set();
  const here = new Set(now.map((page) => page.id));
  return new Set([...before].filter((id) => !here.has(id)));
}
