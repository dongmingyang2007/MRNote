

import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { localizedAppHref } from "@/lib/chat-memory";
import { dispatchNotebookPagesChanged } from "@/lib/notebook-events";
import { duplicatePage as duplicateOnServer } from "@/lib/notebook-sdk";
import { objectHref } from "@/lib/workspace-objects/references";
import { pageAddress } from "@/lib/workspace-objects/address";

export interface TrashItem {
  readonly page_id: string;
  readonly title: string;
  readonly page_type: string;
  readonly page_variant?: string | null;
  readonly parent_title: string | null;
  readonly pages: number;

  readonly purge_at?: string | null;
  readonly trashed_at: string | null;
  readonly trashed_by: string | null;
  readonly trashed_by_name?: string;
  readonly parent_page_id?: string | null;
  readonly can_restore: boolean;
}

export async function moveToTrash(notebookId: string, pageId: string): Promise<string[]> {
  const answer = await apiPost<{ trashed: string[] }>(`/api/v1/mrnote-workspace/trash/${encodeURIComponent(pageId)}`, {});
  dispatchNotebookPagesChanged(notebookId);
  return answer.trashed ?? [];
}

export async function restoreFromTrash(notebookId: string, pageId: string): Promise<void> {
  await apiPost(`/api/v1/mrnote-workspace/trash/${encodeURIComponent(pageId)}/restore`, {});
  dispatchNotebookPagesChanged(notebookId);
}

export async function listTrash(notebookId: string, query = ""): Promise<TrashItem[]> {
  const params = new URLSearchParams({ notebook_id: notebookId });
  if (query.trim()) params.set("q", query.trim());
  const answer = await apiGet<{ items: TrashItem[] }>(`/api/v1/mrnote-workspace/trash?${params.toString()}`);
  return Array.isArray(answer?.items) ? answer.items : [];
}

export async function previewTrashed(pageId: string, labels: { readonly noAccess: string; readonly deleted: string }): Promise<{ title: string; html: string }> {
  const params = new URLSearchParams({ no_access: labels.noAccess.slice(0, 60), deleted: labels.deleted.slice(0, 60) });
  return apiGet<{ title: string; html: string }>(`/api/v1/mrnote-workspace/trash/${encodeURIComponent(pageId)}/preview?${params.toString()}`);
}

/** Permanent deletion: the page and everything under it, gone. Only offered inside Trash, after a confirmation. */
export async function deleteForever(notebookId: string, pageId: string): Promise<void> {
  await apiDelete(`/api/v1/pages/${encodeURIComponent(pageId)}`);
  dispatchNotebookPagesChanged(notebookId);
}

export async function duplicatePage(notebookId: string, pageId: string): Promise<{ id: string; title: string; page_type?: string }> {
  const copy = await duplicateOnServer(pageId);
  dispatchNotebookPagesChanged(notebookId);
  return copy as unknown as { id: string; title: string; page_type?: string };
}

/*
 * sub-page takes its parent's access, a page made in Shared follows the notebook's members, one made in
 * Private is the maker's own (the server's rule, mrnote_workspace_workspace/page_defaults). */
export async function createPageInside(
  notebookId: string,
  parentId: string | null,
  section: "shared" | "private" = "private",
): Promise<{ id: string; title: string; page_type?: string }> {
  const page = await apiPost<{ id: string; title: string; page_type?: string }>(
    `/api/v1/notebooks/${encodeURIComponent(notebookId)}/pages`,
    parentId ? { title: "", page_type: "document", parent_page_id: parentId } : { title: "", page_type: "document", sidebar_section: section },
  );
  dispatchNotebookPagesChanged(notebookId);
  return page;
}

export async function copyPageLink(notebookId: string, pageId: string): Promise<boolean> {
  const href = objectHref(pageAddress(notebookId, pageId));
  try {
    await navigator.clipboard.writeText(href);
    return true;
  } catch {
    return false;
  }
}

export function openPageInNewTab(notebookId: string, pageId: string): void {
  const href = localizedAppHref(`/app/notebooks/${encodeURIComponent(notebookId)}?openPage=${encodeURIComponent(pageId)}`);
  window.open(href, "_blank", "noopener");
}


export interface SidebarUndo {
  readonly label: string;
  readonly undo: () => Promise<void> | void;
}

const undoStack: SidebarUndo[] = [];
const MAX_UNDO = 20;

export function pushSidebarUndo(step: SidebarUndo): void {
  undoStack.push(step);
  if (undoStack.length > MAX_UNDO) undoStack.shift();
}

/** Undo the sidebar's last move or trash; false when there is none. */
export async function undoSidebar(): Promise<boolean> {
  const step = undoStack.pop();
  if (!step) return false;
  await step.undo();
  return true;
}

export function sidebarUndoDepth(): number {
  return undoStack.length;
}
