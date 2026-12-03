/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiPost } from "@/lib/api";

export interface TreePage {
  id: string;
  parent_page_id?: string | null;
  sort_order?: number;
  content_version?: number;
}

export interface TreeRow<T> {
  page: T;
  depth: number;
  /** How many pages of this list sit directly under it. */
  children: number;
}

/**
 * `pages` in tree order: each page followed by its children (in the list's
 * own order). A page whose parent is not in the list (in a folder, another
 * owner's group, not readable) is drawn at the top level, where it is in
 * the list. A parent loop (never written by the server) is drawn flat.
 */
export function treeOrder<T extends TreePage>(pages: readonly T[], closed: ReadonlySet<string> = new Set()): TreeRow<T>[] {
  const present = new Set(pages.map((page) => page.id));
  const under = new Map<string, T[]>();
  const top: T[] = [];
  for (const page of pages) {
    const parent = page.parent_page_id && page.parent_page_id !== page.id && present.has(page.parent_page_id) ? page.parent_page_id : null;
    if (parent === null) top.push(page);
    else under.set(parent, [...(under.get(parent) ?? []), page]);
  }
  const out: TreeRow<T>[] = [];
  const seen = new Set<string>();
  const visit = (page: T, depth: number) => {
    if (seen.has(page.id)) return;
    seen.add(page.id);
    const children = under.get(page.id) ?? [];
    out.push({ page, depth, children: children.length });
    if (!closed.has(page.id)) for (const child of children) visit(child, depth + 1);
    else for (const child of children) markSeen(child);
  };
  const markSeen = (page: T) => {
    if (seen.has(page.id)) return;
    seen.add(page.id);
    for (const child of under.get(page.id) ?? []) markSeen(child);
  };
  for (const page of top) visit(page, 0);
  // Pages only reachable through a loop.
  for (const page of pages) if (!seen.has(page.id)) visit(page, 0);
  return out;
}

export type DropPlace = "before" | "inside" | "after";

/** Where in a row's height the pointer is: the top and bottom quarters reorder, the middle nests. */
export function dropPlaceAt(offsetY: number, height: number): DropPlace {
  if (height <= 0) return "inside";
  const part = offsetY / height;
  return part < 0.25 ? "before" : part > 0.75 ? "after" : "inside";
}

function isUnder(pages: readonly TreePage[], id: string, ancestor: string): boolean {
  const byId = new Map(pages.map((page) => [page.id, page]));
  let at = byId.get(id);
  for (let hops = 0; at && hops < 256; hops += 1) {
    if (at.id === ancestor) return true;
    at = at.parent_page_id ? byId.get(at.parent_page_id) : undefined;
  }
  return false;
}

export interface PageMove {
  id: string;
  parent_page_id: string | null;
  sort_order: number;
}

export const MAX_REORDERED_SIBLINGS = 80;

/**
 * The moves that put `draggedId` before / inside / after `targetId`, or null
 * when that is not a move (onto itself, into its own subtree, too many
 * siblings to renumber). The dragged page's move is first; the rest renumber
 * the siblings whose place changed.
 */
export function planPageDrop(pages: readonly TreePage[], draggedId: string, targetId: string, place: DropPlace): PageMove[] | null {
  if (draggedId === targetId) return null;
  const dragged = pages.find((page) => page.id === draggedId);
  const target = pages.find((page) => page.id === targetId);
  if (!dragged || !target || isUnder(pages, targetId, draggedId)) return null;
  const parent = place === "inside" ? target.id : (target.parent_page_id ?? null);
  const siblings = pages.filter((page) => (page.parent_page_id ?? null) === parent && page.id !== draggedId);
  if (siblings.length > MAX_REORDERED_SIBLINGS) return null;
  const at = place === "inside" ? siblings.length : siblings.findIndex((page) => page.id === targetId) + (place === "after" ? 1 : 0);
  const order = [...siblings.slice(0, at), dragged, ...siblings.slice(at)];
  const moves: PageMove[] = [];
  order.forEach((page, index) => {
    const sort = (index + 1) * 10;
    const changes = page.id === draggedId ? (dragged.parent_page_id ?? null) !== parent || (dragged.sort_order ?? 0) !== sort : (page.sort_order ?? 0) !== sort;
    if (changes) moves.push({ id: page.id, parent_page_id: page.id === draggedId ? parent : (page.parent_page_id ?? null), sort_order: sort });
  });
  moves.sort((a, b) => Number(b.id === draggedId) - Number(a.id === draggedId));
  return moves.length ? moves : null;
}

/** Carry the moves out (the page's own move route: its subtree goes with it). */
export async function applyPageMoves(pages: readonly TreePage[], moves: readonly PageMove[]): Promise<boolean> {
  const versions = new Map(pages.map((page) => [page.id, page.content_version ?? 1]));
  for (const move of moves) {
    try {
      const moved = await apiPost<{ id: string; content_version?: number }>(`/api/v1/pages/${move.id}/move`, {
        parent_page_id: move.parent_page_id,
        sort_order: move.sort_order,
        base_content_version: versions.get(move.id) ?? 1,
      });
      if (typeof moved?.content_version === "number") versions.set(move.id, moved.content_version);
    } catch {
      return false;
    }
  }
  return true;
}

/** The drag type a page row carries inside the sidebar (the object reference types travel beside it). */
export const PAGE_TREE_DRAG_MIME = "application/x-mroffice-page-row";
