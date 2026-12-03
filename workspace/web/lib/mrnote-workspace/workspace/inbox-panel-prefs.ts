/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { personalWorkspaceId } from "@/lib/api";

export const INBOX_WIDTH_MIN = 320;
export const INBOX_WIDTH_MAX = 560;
export const INBOX_WIDTH_DEFAULT = 380;
/** Below this window width the panel covers the sidebar instead of standing beside it. */
export const INBOX_NARROW_PX = 768;
/** The shared menu motion's curves, a little longer (office-menu-in / -out are 150 / 110 ms). */
export const INBOX_ENTER_MS = 200;
export const INBOX_EXIT_MS = 160;

function storageKey(name: string): string {
  return `mrai.mrnote-workspace.inbox.${name}.${personalWorkspaceId() ?? "anonymous"}`;
}

export function readInboxWidth(): number {
  try {
    const value = Number(window.localStorage.getItem(storageKey("width")));
    return Number.isFinite(value) && value >= INBOX_WIDTH_MIN && value <= INBOX_WIDTH_MAX ? value : INBOX_WIDTH_DEFAULT;
  } catch {
    return INBOX_WIDTH_DEFAULT;
  }
}

export function keepInboxWidth(width: number): void {
  keep("width", width === INBOX_WIDTH_DEFAULT ? null : String(width));
}

export function readInboxPinned(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(storageKey("pinned")) === "1";
  } catch {
    return false;
  }
}

export function keepInboxPinned(pinned: boolean): void {
  keep("pinned", pinned ? "1" : null);
}

function keep(name: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(storageKey(name));
    else window.localStorage.setItem(storageKey(name), value);
  } catch {
    // storage refused: it lasts this visit
  }
}



export function isInboxShortcut(event: KeyboardEvent): boolean {
  return event.code === "KeyU" && event.altKey && !event.shiftKey && (event.metaKey || event.ctrlKey);
}
