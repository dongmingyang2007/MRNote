/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiGet } from "@/lib/api";
import { mountWorkspaceFor } from "@/lib/workspace-mounts";

/** The sidebar's own notice that its folders changed (NotebookFolders' NOTEBOOK_FOLDERS_CHANGED). */
export const FOLDERS_CHANGED_EVENT = "mrnote:notebook-folders-changed";

export interface CanvasFolder {
  id: string;
  parent_id: string | null;
  name: string;
  position?: number;
}

export interface FolderCatalogue {
  folders: CanvasFolder[];
  /** page id -> its folder (none: the notebook's root) */
  pageFolders: Record<string, string | null>;
}

/** The notebook's folders and where each page is filed (GET /notebooks/{id}/folders); empty when they cannot be read. */
export async function fetchFolderCatalogue(notebookId: string): Promise<FolderCatalogue> {
  const workspace = mountWorkspaceFor(notebookId);
  const answer = await apiGet<{ folders?: CanvasFolder[]; entries?: { page_id: string; folder_id: string | null }[] }>(
    `/api/v1/notebooks/${encodeURIComponent(notebookId)}/folders`,
    workspace ? { headers: { "X-Workspace-ID": workspace } } : undefined,
  );
  const folders = Array.isArray(answer?.folders) ? answer.folders.filter((folder) => folder && typeof folder.id === "string") : [];
  const pageFolders: Record<string, string | null> = {};
  for (const entry of Array.isArray(answer?.entries) ? answer.entries : []) if (entry && typeof entry.page_id === "string") pageFolders[entry.page_id] = entry.folder_id ?? null;
  return { folders, pageFolders };
}

/** The folder's own colour (soft, stable for its id): the frame is tinted with it in either theme. */
const HUES = ["#5b8def", "#3fa37a", "#d98a3d", "#9b6ad6", "#d4607a", "#3a9bb0", "#a8913a", "#6b7fd1"] as const;
export function folderHue(folderId: string): string {
  let hash = 0;
  for (let index = 0; index < folderId.length; index += 1) hash = (hash * 31 + folderId.charCodeAt(index)) >>> 0;
  return HUES[hash % HUES.length]!;
}

/** The folder card a folded folder frame is drawn as (world units). */
export const FOLDER_CARD_SIZE = { width: 280, height: 152 } as const;

// ---- this device's records ---------------------------------------------------------------------------------------

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode: for this visit
  }
}

const listeners = new Set<() => void>();
let version = 0;
function changed(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Any of this device's folder-frame records changed (a frame mapped, folded or opened, a tab card made or gone). */
export function subscribeFolderFrames(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function folderFramesVersion(): number {
  return version;
}

const mapKey = (notebookId: string) => `mrai.mrnote-workspace.canvas.folder-frames.${notebookId}`;
const collapsedKey = (notebookId: string) => `mrai.mrnote-workspace.canvas.folder-collapsed.${notebookId}`;
const tabCardsKey = (notebookId: string) => `mrai.mrnote-workspace.canvas.tab-cards.${notebookId}`;

/** folder id -> the board frame drawn for it */
export function folderFrameMap(notebookId: string): Record<string, string> {
  const map = readJson<Record<string, unknown>>(mapKey(notebookId), {});
  return Object.fromEntries(Object.entries(map).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

export function setFolderFrames(notebookId: string, changes: Record<string, string | null>): void {
  const map = folderFrameMap(notebookId);
  for (const [folderId, frameId] of Object.entries(changes)) {
    if (frameId) map[folderId] = frameId;
    else delete map[folderId];
  }
  writeJson(mapKey(notebookId), map);
  changed();
}

/** The frames folded into a folder card, each with the windows its folding minimized (opened again when it opens). */
export function collapsedFolderFrames(notebookId: string): ReadonlyMap<string, readonly string[]> {
  const record = readJson<unknown>(collapsedKey(notebookId), {});
  const out = new Map<string, string[]>();
  if (record && typeof record === "object" && !Array.isArray(record)) {
    for (const [frameId, windows] of Object.entries(record as Record<string, unknown>)) {
      out.set(frameId, Array.isArray(windows) ? windows.filter((id): id is string => typeof id === "string") : []);
    }
  }
  return out;
}

export function setFolderFrameCollapsed(notebookId: string, frameId: string, collapsed: readonly string[] | null): void {
  const record = Object.fromEntries(collapsedFolderFrames(notebookId));
  if (collapsed) record[frameId] = [...collapsed];
  else delete record[frameId];
  writeJson(collapsedKey(notebookId), record);
  changed();
}

/** The pages whose card the switch from the tabs made (a click opens the tab's window back). */
export function tabCardPages(notebookId: string): ReadonlySet<string> {
  const list = readJson<unknown>(tabCardsKey(notebookId), []);
  return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []);
}

export function setTabCardPages(notebookId: string, add: readonly string[], remove: readonly string[] = []): void {
  const set = new Set(tabCardPages(notebookId));
  add.forEach((id) => set.add(id));
  remove.forEach((id) => set.delete(id));
  writeJson(tabCardsKey(notebookId), [...set]);
  changed();
}

/**
 * The folder a frame is drawn for: this device's record, else a frame titled as a folder whose pages it holds (as a
 * frame another device made for it reads).
 */
export function folderOfFrame(
  frame: { id: string; title: string; members: readonly string[] },
  folders: readonly CanvasFolder[],
  pageFolders: Readonly<Record<string, string | null>>,
  map: Readonly<Record<string, string>>,
): CanvasFolder | null {
  const mapped = Object.entries(map).find(([, frameId]) => frameId === frame.id)?.[0];
  if (mapped) return folders.find((folder) => folder.id === mapped) ?? null;
  const named = folders.filter((folder) => folder.name === frame.title);
  return named.find((folder) => frame.members.some((pageId) => pageFolders[pageId] === folder.id)) ?? null;
}
