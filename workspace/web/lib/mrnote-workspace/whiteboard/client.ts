/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiGet, apiPost } from "@/lib/api";

import type { BoardElement, BoardOp, BoardOpResult } from "./model";

const base = (notebookId: string) => `/api/v1/mrnote-workspace/canvas/${encodeURIComponent(notebookId)}`;

export interface BoardSummary {
  revision: number;
  count: number;
  editable: boolean;
}

export interface BoardDelta {
  revision: number;
  count: number;
  editable: boolean;
  elements: BoardElement[];
  deleted: string[];
}

export function fetchBoardSummary(notebookId: string): Promise<BoardSummary> {
  return apiGet<BoardSummary>(`${base(notebookId)}/summary`);
}

/** What changed after `since` (everything without it); null when nothing did. */
export async function fetchBoardElements(notebookId: string, since: number | null): Promise<BoardDelta | null> {
  const answer = await apiGet<Partial<BoardDelta>>(`${base(notebookId)}/elements${since === null ? "" : `?since=${since}`}`);
  return typeof answer.revision === "number" ? (answer as BoardDelta) : null;
}

export interface BoardWriteAnswer {
  revision: number;
  count: number;
  results: BoardOpResult[];
}

export function writeBoardOps(notebookId: string, ops: BoardOp[], mutationId: string): Promise<BoardWriteAnswer> {
  return apiPost<BoardWriteAnswer>(`${base(notebookId)}/ops`, { mutation_id: mutationId, ops });
}

// ---- pictures (CONTRACTS §16 C): notebook attachments on the notebook's hidden canvas page ----------------------

/** The page the canvas's pictures are uploaded to (made the first time; editors only). */
export async function canvasImageHost(notebookId: string): Promise<string> {
  const answer = await apiPost<{ page_id: string }>(`/api/v1/mrnote-workspace/canvas/${encodeURIComponent(notebookId)}/image-host`, {});
  return answer.page_id;
}

const pictureUrls = new Map<string, { url: string; until: number }>();

/** A picture's address to draw it (the attachment's signed URL, kept until shortly before it expires). */
export async function canvasImageUrl(attachmentId: string): Promise<string> {
  const kept = pictureUrls.get(attachmentId);
  if (kept && kept.until > Date.now()) return kept.url;
  const answer = await apiGet<{ url: string; expires_in_seconds?: number }>(`/api/v1/attachments/${encodeURIComponent(attachmentId)}/url`);
  const seconds = typeof answer.expires_in_seconds === "number" ? answer.expires_in_seconds : 300;
  pictureUrls.set(attachmentId, { url: answer.url, until: Date.now() + Math.max(30, seconds - 30) * 1000 });
  return answer.url;
}

export interface PageSummary {
  /** readable: its words and time; no_access: the status alone; gone: deleted, archived or not this notebook's. */
  status: "readable" | "no_access" | "gone";
  text?: string;
  updated_at?: string | null;
}

/** Sub-page cards' first words, many pages in one request (at most 200 a request). */
export async function fetchPageSummaries(notebookId: string, pageIds: readonly string[]): Promise<Record<string, PageSummary>> {
  const answer = await apiPost<{ summaries: Record<string, PageSummary> }>(`${base(notebookId)}/page-summaries`, { page_ids: pageIds.slice(0, 200) });
  return answer.summaries ?? {};
}
