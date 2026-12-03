/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useSyncExternalStore } from "react";

import { getDatabase, listDatabases } from "@/lib/databases/api";
import { parseObjectAddress, serializeObjectAddress } from "@/lib/workspace-objects/address";

export interface ViewFavorite {
  readonly address: string;
  readonly notebookId: string;
  readonly pageId: string;
  readonly viewId: string;
}

export function viewFavoriteAddress(notebookId: string, pageId: string, viewId: string): string {
  return serializeObjectAddress({ notebookId, pageId, anchor: { kind: "database.view", viewId } });
}

/** A favourite that is a view (else null: a page, or anything else). */
export function viewFavoriteOf(address: string): ViewFavorite | null {
  const parsed = parseObjectAddress(address);
  if (!parsed || parsed.anchor?.kind !== "database.view") return null;
  return { address, notebookId: parsed.notebookId, pageId: parsed.pageId, viewId: parsed.anchor.viewId };
}

// the views' names, read once per page (its databases' views)
const names = new Map<string, { name: string; type: string }>(); // `${pageId}:${viewId}` -> the view's name and layout
const asked = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function readPage(pageId: string): void {
  if (asked.has(pageId)) return;
  asked.add(pageId);
  void listDatabases({ page_id: pageId })
    .then((answer) => Promise.all((answer.databases ?? []).map((database) => getDatabase(database.id).catch(() => null))))
    .then((databases) => {
      for (const database of databases) {
        for (const view of database?.views ?? []) names.set(`${pageId}:${view.id}`, { name: view.name, type: view.view_type });
      }
      version += 1;
      listeners.forEach((listener) => listener());
    }, () => asked.delete(pageId));
}

/** Each favourite view's name and layout (undefined until read, or when the view is gone); an unnamed view (a table's
 * first) is called by its layout by the caller. */
export function useViewNames(favorites: readonly ViewFavorite[]): (favorite: ViewFavorite) => { name: string; type: string } | undefined {
  const pages = [...new Set(favorites.map((favorite) => favorite.pageId))].join(",");
  useEffect(() => {
    for (const pageId of pages ? pages.split(",") : []) readPage(pageId);
  }, [pages]);
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => version, () => 0);
  return (favorite) => names.get(`${favorite.pageId}:${favorite.viewId}`);
}
