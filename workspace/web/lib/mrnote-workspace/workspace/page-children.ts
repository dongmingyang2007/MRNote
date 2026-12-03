/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
type PageLike = { readonly id: string; readonly parent_page_id?: string | null; readonly title?: string | null; readonly page_type?: string | null; readonly updated_at?: string | null };

let counts: ReadonlyMap<string, number> = new Map();
/** The notebook's pages as the sidebar has them (the canvas's sub-page cards read their titles and tree here). */
let known: readonly PageLike[] = [];
const listeners = new Set<() => void>();

export function publishPageChildren(pages: readonly PageLike[]): void {
  const next = new Map<string, number>();
  for (const page of pages) {
    if (page.parent_page_id) next.set(page.parent_page_id, (next.get(page.parent_page_id) ?? 0) + 1);
  }
  const sameCounts = next.size === counts.size && [...next].every(([id, count]) => counts.get(id) === count);
  if (sameCounts && pages === known) return;
  counts = next;
  known = pages;
  for (const listener of listeners) listener();
}

/** The pages last published (id, parent, title, type), for the canvas's sub-page cards. */
export function publishedPages(): readonly PageLike[] {
  return known;
}

/** The page's direct children (0 when it has none or the tree is not known). */
export function childPageCount(pageId: string): number {
  return counts.get(pageId) ?? 0;
}

export function subscribePageChildren(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

 
export const SUBPAGES_EVENT = "mrai:mrnote-workspace:subpages";

export interface SubpagesEventDetail {
  readonly pageId: string;
  readonly action: "expand" | "collapse";
  /** ⌥ held: every level below, not only the direct children */
  readonly all: boolean;
}

export function requestSubpages(detail: SubpagesEventDetail): void {
  window.dispatchEvent(new CustomEvent<SubpagesEventDetail>(SUBPAGES_EVENT, { detail }));
}
