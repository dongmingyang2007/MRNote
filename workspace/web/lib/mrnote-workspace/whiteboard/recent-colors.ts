/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useSyncExternalStore } from "react";

import { pushRecentColor } from "@/lib/office-color-palette";

const KEY = "mrai.mrnoteWorkspace.canvas.recentColors";
const listeners = new Set<() => void>();
let cache: readonly string[] | null = null;
const EMPTY: readonly string[] = [];

function read(): readonly string[] {
  if (cache) return cache;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(parsed) ? parsed.filter((each): each is string => typeof each === "string" && /^#[0-9a-f]{6}$/i.test(each)).slice(0, 10) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** A colour picked from a canvas palette: first in the list. */
export function rememberCanvasColor(color: string | null | undefined): void {
  if (!color || typeof window === "undefined") return;
  const next = pushRecentColor(read(), color);
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // (private mode: the list lives for this page)
  }
  for (const listener of listeners) listener();
}

export function useCanvasRecentColors(): readonly string[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (typeof window === "undefined" ? EMPTY : read()),
    () => EMPTY,
  );
}
