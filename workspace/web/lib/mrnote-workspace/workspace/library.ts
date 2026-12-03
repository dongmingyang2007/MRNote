/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState, useSyncExternalStore } from "react";

import { apiGet, apiPatch } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { NOTEBOOK_PAGES_CHANGED_EVENT } from "@/lib/notebook-events";
import type { SharedPerson } from "@/lib/mrnote-workspace/workspace/sidebar-sharing";

export const LIBRARY_TABS = ["recents", "favorites", "shared", "private", "meetings", "agents", "windows"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

export const LIBRARY_KINDS = [
  "document", "spreadsheet", "database", "presentation", "pdf", "code", "handwriting", "whiteboard", "window", "meeting",
] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** The columns besides the name, in the table's order; the display settings choose which show. */
export const LIBRARY_COLUMNS = ["creator", "source", "edited", "visited", "created"] as const;
export type LibraryColumn = (typeof LIBRARY_COLUMNS)[number];
export type LibrarySortKey = "title" | "creator" | "edited" | "visited" | "created";
export interface LibrarySort { readonly key: LibrarySortKey; readonly dir: "asc" | "desc" }

export type EditedWithin = "any" | "week" | "month" | "year";

export interface LibrarySource {
  readonly kind: "page" | "database" | "private" | "workspace";
  readonly id?: string;
  readonly title?: string;
  readonly page_type?: string;
  readonly page_variant?: string | null;
}

export interface LibraryItem {
  readonly id: string;
  readonly title: string;
  readonly page_type: string;
  readonly page_variant?: string | null;
  readonly kind: LibraryKind;
  readonly icon?: string | null;
  readonly parent_page_id?: string | null;
  readonly child_count: number;
  readonly created_by: string | null;
  readonly created_at: string | null;
  readonly last_edited_at: string | null;
  readonly last_visited_at: string | null;
  readonly source: LibrarySource;
}

export interface LibraryAnswer {
  readonly items: LibraryItem[];
  readonly people: Record<string, SharedPerson>;
  readonly next_cursor: string | null;
  readonly sort: LibrarySortKey;
  readonly dir: "asc" | "desc";
}

export interface LibraryQuery {
  readonly notebookId: string;
  readonly tab: Exclude<LibraryTab, "agents"> | "all";
  readonly q?: string;
  readonly sort?: LibrarySort | null;
  readonly kinds?: readonly LibraryKind[];
  readonly creator?: string | null;
  readonly edited?: EditedWithin;
  readonly parentId?: string | null;
  readonly cursor?: string | null;
  readonly limit?: number;
  readonly signal?: AbortSignal;
}

export function libraryUrl(query: LibraryQuery): string {
  const params = new URLSearchParams({ notebook_id: query.notebookId, tab: query.tab });
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.sort) {
    params.set("sort", query.sort.key);
    params.set("dir", query.sort.dir);
  }
  for (const kind of query.kinds ?? []) params.append("kind", kind);
  if (query.creator) params.set("creator", query.creator);
  if (query.edited && query.edited !== "any") params.set("edited_within", query.edited);
  if (query.parentId) params.set("parent_id", query.parentId);
  if (query.cursor) params.set("cursor", query.cursor);
  if (query.limit) params.set("limit", String(query.limit));
  return `/api/v1/mrnote-workspace/library?${params.toString()}`;
}

export async function fetchLibrary(query: LibraryQuery): Promise<LibraryAnswer> {
  const answer = await apiGet<Partial<LibraryAnswer>>(libraryUrl(query), query.signal ? { signal: query.signal } : undefined);
  return {
    items: Array.isArray(answer?.items) ? answer.items : [],
    people: answer?.people ?? {},
    next_cursor: answer?.next_cursor ?? null,
    sort: (answer?.sort as LibrarySortKey) ?? "edited",
    dir: answer?.dir === "asc" ? "asc" : "desc",
  };
}

/** Names of people who may read the 工作区 (the Agents tab's makers). */
export async function fetchLibraryPeople(notebookId: string, ids: readonly string[]): Promise<Record<string, SharedPerson>> {
  if (!ids.length) return {};
  const params = new URLSearchParams({ notebook_id: notebookId });
  for (const id of ids) params.append("ids", id);
  const answer = await apiGet<{ people?: Record<string, SharedPerson> }>(`/api/v1/mrnote-workspace/library/people?${params.toString()}`);
  return answer?.people ?? {};
}

/** The sort a header gives: the column's natural way first (names A→Z, times newest first), the other way next. */
export function nextSort(current: LibrarySort | null, key: LibrarySortKey, shown: LibrarySort): LibrarySort {
  const natural: "asc" | "desc" = key === "title" || key === "creator" ? "asc" : "desc";
  const active = current ?? shown;
  if (active.key !== key) return { key, dir: natural };
  return { key, dir: active.dir === "asc" ? "desc" : "asc" };
}

// ---- "4 hours ago", "1 day ago", "15 Jul" (SPEC §3) ----------------------------------------------------------

export function libraryWhen(iso: string | null | undefined, locale: string, now: number = Date.now()): string {
  if (!iso) return "";
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const seconds = Math.round((now - at) / 1000);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (seconds < 60) return relative.format(0, "second");
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return relative.format(-Math.floor(seconds / 3600), "hour");
  if (seconds < 7 * 86_400) return relative.format(-Math.floor(seconds / 86_400), "day");
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" }).format(date);
}

// ---- the window's own choices: tab, columns, sort (the account's, this browser's copy first) -----------------

export interface LibraryPrefs {
  readonly tab: LibraryTab;
  readonly columns: readonly LibraryColumn[];
  readonly sort: LibrarySort | null;
}

export const DEFAULT_LIBRARY_PREFS: LibraryPrefs = Object.freeze({ tab: "recents" as LibraryTab, columns: ["creator", "source", "edited", "visited"] as LibraryColumn[], sort: null });
const STORAGE_KEY = "mrai.mrnote-workspace.library";
const EVENT = "mrai:mrnote-workspace:library-prefs";
const SORT_KEYS: readonly LibrarySortKey[] = ["title", "creator", "edited", "visited", "created"];

export function normalizeLibraryPrefs(value: unknown): LibraryPrefs {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const tab = (LIBRARY_TABS as readonly string[]).includes(String(record.tab)) ? (record.tab as LibraryTab) : DEFAULT_LIBRARY_PREFS.tab;
  const columns = Array.isArray(record.columns)
    ? LIBRARY_COLUMNS.filter((column) => (record.columns as unknown[]).includes(column))
    : DEFAULT_LIBRARY_PREFS.columns;
  const raw = record.sort as Record<string, unknown> | null | undefined;
  const sort = raw && SORT_KEYS.includes(raw.key as LibrarySortKey) && (raw.dir === "asc" || raw.dir === "desc")
    ? { key: raw.key as LibrarySortKey, dir: raw.dir as "asc" | "desc" }
    : null;
  return { tab, columns, sort };
}

let cached: { raw: string | null; value: LibraryPrefs } | null = null;
let memory: LibraryPrefs | null = null;
let serverAsked = false;

function readStored(): LibraryPrefs {
  if (typeof window === "undefined" || !MRNOTE_WORKSPACE_ENABLED) return DEFAULT_LIBRARY_PREFS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return memory ?? DEFAULT_LIBRARY_PREFS;
  }
  if (cached && cached.raw === raw) return cached.value;
  let value = memory ?? DEFAULT_LIBRARY_PREFS;
  if (raw) {
    try {
      value = normalizeLibraryPrefs(JSON.parse(raw));
    } catch {
      value = DEFAULT_LIBRARY_PREFS;
    }
  }
  cached = { raw, value };
  return value;
}

function store(next: LibraryPrefs): void {
  memory = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    cached = { raw: null, value: next };
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function writeLibraryPrefs(change: (current: LibraryPrefs) => LibraryPrefs): LibraryPrefs {
  if (typeof window === "undefined" || !MRNOTE_WORKSPACE_ENABLED) return DEFAULT_LIBRARY_PREFS;
  const next = normalizeLibraryPrefs(change(readStored()));
  store(next);
  void apiPatch("/api/v1/me/ui-preferences/library", { value: next }).catch(() => undefined);
  return next;
}

function subscribe(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (!serverAsked && MRNOTE_WORKSPACE_ENABLED) {
    serverAsked = true;
    void apiGet<{ value?: unknown }>("/api/v1/me/ui-preferences/library")
      .then((answer) => {
        if (!answer || answer.value == null) return;
        const remote = normalizeLibraryPrefs(answer.value);
        if (JSON.stringify(remote) !== JSON.stringify(readStored())) store(remote);
      })
      .catch(() => undefined);
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useLibraryPrefs(): LibraryPrefs {
  return useSyncExternalStore(subscribe, readStored, () => DEFAULT_LIBRARY_PREFS);
}

// ---- opening it; visits ------------------------------------------------------------------------------------

/** Asks the open Library window (if any) to show a tab: the sidebar's "View all" opens it on Recents. */
export const LIBRARY_SHOW_TAB_EVENT = "mrai:mrnote-workspace:library-show-tab";
/** A page the reader opened was recorded (Recents and "Last visited" read it again). */
export const LIBRARY_VISITED_EVENT = "mrai:mrnote-workspace:page-visited";

export function showLibraryTab(tab: LibraryTab): void {
  if (typeof window === "undefined") return;
  writeLibraryPrefs((current) => ({ ...current, tab }));
  window.dispatchEvent(new CustomEvent(LIBRARY_SHOW_TAB_EVENT, { detail: { tab } }));
}

/** Open the 工作区's Library (one per notebook: an open one comes forward), on `tab` when given. */
export function openLibraryWindow(
  openWindow: (payload: { type: "library"; title: string; meta: { notebookId: string } }) => unknown,
  notebookId: string,
  title: string,
  tab?: LibraryTab,
): void {
  if (!MRNOTE_WORKSPACE_ENABLED || !notebookId) return;
  if (tab) showLibraryTab(tab);
  openWindow({ type: "library", title, meta: { notebookId } });
}

/** The sidebar's Recents section: the ids of the pages the reader opened last in this 工作区, newest first; null until
 * read (read once `enabled`: after the first screen), read again when a page is opened or the pages change. */
export function useRecentPageIds(notebookId: string, limit: number, enabled: boolean): string[] | null {
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!enabled || !notebookId || !MRNOTE_WORKSPACE_ENABLED) return undefined;
    let live = true;
    let timer: number | null = null;
    const read = () =>
      void fetchLibrary({ notebookId, tab: "recents", limit })
        .then((answer) => live && setIds(answer.items.map((item) => item.id)))
        .catch(() => live && setIds((current) => current ?? []));
    const later = (event?: Event) => {
      const detail = (event as CustomEvent<{ notebookId?: string; pageId?: string }> | undefined)?.detail;
      if (event?.type === NOTEBOOK_PAGES_CHANGED_EVENT && (detail?.pageId || (detail?.notebookId && detail.notebookId !== notebookId))) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(read, 500);
    };
    read();
    window.addEventListener(LIBRARY_VISITED_EVENT, later);
    window.addEventListener(NOTEBOOK_PAGES_CHANGED_EVENT, later);
    return () => {
      live = false;
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener(LIBRARY_VISITED_EVENT, later);
      window.removeEventListener(NOTEBOOK_PAGES_CHANGED_EVENT, later);
    };
  }, [enabled, limit, notebookId]);
  return ids;
}
