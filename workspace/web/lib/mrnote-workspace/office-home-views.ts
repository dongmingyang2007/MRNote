/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export const OFFICE_HOME_VIEWS = ["list", "tree", "table", "gallery", "board"] as const;
export type OfficeHomeView = (typeof OFFICE_HOME_VIEWS)[number];

/** The views drawn by the database view components (a view type of the collection's views page). */
export type OfficeHomeCollectionView = Extract<OfficeHomeView, "table" | "gallery" | "board">;

export function isOfficeHomeCollectionView(view: OfficeHomeView): view is OfficeHomeCollectionView {
  return view === "table" || view === "gallery" || view === "board";
}

const VIEW_KEY = (notebookId: string) => `mrai:mrnote-workspace:office-home-view:${notebookId}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readOfficeHomeView(notebookId: string): OfficeHomeView {
  try {
    const saved = storage()?.getItem(VIEW_KEY(notebookId));
    return (OFFICE_HOME_VIEWS as readonly string[]).includes(saved ?? "") ? (saved as OfficeHomeView) : "list";
  } catch {
    return "list";
  }
}

export function writeOfficeHomeView(notebookId: string, view: OfficeHomeView): void {
  try {
    if (view === "list") storage()?.removeItem(VIEW_KEY(notebookId));
    else storage()?.setItem(VIEW_KEY(notebookId), view);
  } catch {
    // a private window or blocked storage: the choice lasts this visit only
  }
}
