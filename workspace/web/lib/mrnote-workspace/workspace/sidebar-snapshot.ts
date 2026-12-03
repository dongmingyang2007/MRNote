/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { personalWorkspaceId } from "@/lib/api";

/** One drawn row: k = h heading | p page | r row | m "more"; y / h where it stood and how tall; d its
 * left inset; l its words; t / v a page's type and variant; c the page in front; o open in a window;
 * a a row's trailing words (an event's time). */
export interface SidebarSnapshotRow {
  readonly k: "h" | "p" | "r" | "m";
  readonly y: number;
  readonly h: number;
  readonly d: number;
  readonly l: string;
  readonly t?: string;
  readonly v?: string;
  readonly c?: 1;
  readonly o?: 1;
  readonly a?: string;
  /** a page row's page id, and whether it has pages under it */
  readonly i?: string;
  readonly x?: 1;
}








export const SIDEBAR_SNAPSHOT_VERSION = 9;

export interface SidebarSnapshot {
  readonly ver: number;
  /** where the list starts below the sidebar's top (the search row and the mode bar above it) */
  readonly top: number;
  readonly search: string;
  readonly modes: readonly string[];
  readonly rows: readonly SidebarSnapshotRow[];
}

const PREFIX = "mrai.mrnote-workspace.sidebar.snap.";
let last: { key: string; raw: string | null; value: SidebarSnapshot | null } | null = null;

function keyOf(notebookId: string): string {
  return `${PREFIX}${personalWorkspaceId() ?? "anonymous"}.${notebookId}`;
}

export function readSidebarSnapshot(notebookId: string): SidebarSnapshot | null {
  if (typeof window === "undefined" || !notebookId) return null;
  const key = keyOf(notebookId);
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return null;
  }
  if (last && last.key === key && last.raw === raw) return last.value;
  let value: SidebarSnapshot | null = null;
  try {
    const parsed = raw ? (JSON.parse(raw) as SidebarSnapshot) : null;
    value = parsed && parsed.ver === SIDEBAR_SNAPSHOT_VERSION && Array.isArray(parsed.rows) && typeof parsed.top === "number" ? parsed : null;
  } catch {
    value = null;
  }
  last = { key, raw, value };
  return value;
}

export function keepSidebarSnapshot(notebookId: string, snapshot: SidebarSnapshot): void {
  try {
    window.localStorage.setItem(keyOf(notebookId), JSON.stringify(snapshot));
  } catch {
    // no room or no storage: the next first screen draws the frame
  }
}
