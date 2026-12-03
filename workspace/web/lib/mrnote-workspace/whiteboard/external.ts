/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { reducedMotionNow } from "@/lib/reduce-motion";

import type { BoardOp } from "./model";
import type { BoardStore } from "./store";

// ---- undo ---------------------------------------------------------------------------------------
const stores = new Map<string, BoardStore>();

/** The board's layer gives its store while it is mounted (one per notebook on this page). */
export function attachBoardStore(notebookId: string, store: BoardStore): () => void {
  stores.set(notebookId, store);
  return () => {
    if (stores.get(notebookId) === store) stores.delete(notebookId);
  };
}

export interface ExternalUndoStep {
  /** What the step is called (the undo's tooltip, an activity line). */
  label: string;
  /** The ops that take the batch back (the server's inverse of it). */
  undo: BoardOp[];
  /** The ops that do it again. */
  redo: BoardOp[];
}

export function registerExternalUndo(notebookId: string, step: ExternalUndoStep): boolean {
  const store = stores.get(notebookId);
  if (!store || !step.undo.length) return false;
  store.recordExternal(step.redo, step.undo, step.label);
  return true;
}

// ---- incoming -----------------------------------------------------------------------------------
const WAIT_MS = 15_000;
const incoming = new Map<string, { delay: number; until: number }>();
const listeners = new Set<() => void>();
let version = 0;

export function animateIncoming(elementIds: readonly string[], options: { stagger?: number } = {}): void {
  if (reducedMotionNow() || elementIds.length === 0) return;
  const stagger = Math.max(0, Math.min(options.stagger ?? 40, 400));
  const until = Date.now() + WAIT_MS;
  elementIds.forEach((id, index) => incoming.set(id, { delay: Math.min(index * stagger, 4000), until }));
  version += 1;
  listeners.forEach((listener) => listener());
}

/** The delay (ms) an element waits before coming in, or null (it is drawn as it is). */
export function incomingDelay(id: string): number | null {
  const entry = incoming.get(id);
  if (!entry) return null;
  if (entry.until < Date.now()) {
    incoming.delete(id);
    return null;
  }
  return entry.delay;
}

/** It came in: drawn as it is from now on. */
export function settleIncoming(id: string): void {
  if (incoming.delete(id)) {
    version += 1;
    listeners.forEach((listener) => listener());
  }
}

export function subscribeIncoming(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function incomingVersion(): number {
  return version;
}

// ---- moves that glide (CONTRACTS 18.5d; AI-2's arrange) ------------------------------------------------------------
// `animateMoves(ids, { ms })`: when a remote patch moves or resizes one of these elements within the next while, the
// board glides it there (its transform, frame by frame; nothing laid out again) and its lines and pins with it; a new
// move mid-way goes on from where it is; with reduced motion it simply jumps.
const MOVE_WAIT_MS = 15_000;
const gliding = new Map<string, { ms: number; until: number }>();

export function animateMoves(elementIds: readonly string[], options: { ms?: number } = {}): void {
  if (reducedMotionNow() || elementIds.length === 0) return;
  const ms = Math.max(60, Math.min(options.ms ?? 320, 2000));
  const until = Date.now() + MOVE_WAIT_MS;
  for (const id of elementIds) gliding.set(id, { ms, until });
}

/** How long a remote move of this element glides (ms), or null (it jumps). */
export function moveGlide(id: string): number | null {
  const entry = gliding.get(id);
  if (!entry) return null;
  if (entry.until < Date.now() || reducedMotionNow()) {
    gliding.delete(id);
    return null;
  }
  return entry.ms;
}
