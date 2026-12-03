/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export const ROW_MOTION_MAX = 30;
export const FIRST_APPEARANCE_STEP_MS = 12;
export const FIRST_APPEARANCE_MS = 200;

export interface RowLeaving<R> {
  readonly row: R;
  /** the id of the drawn row it follows (null: the list's start) */
  readonly after: string | null;
}

export interface RowMotion<R> {
  /** entering row id -> its delay in ms (0 for a row that unfolds; the step for a first appearance) */
  readonly entering: ReadonlyMap<string, number>;
  readonly leaving: readonly RowLeaving<R>[];
  /** "appear": the list's first filling (fade only, staggered); "change": an edit of a drawn list */
  readonly kind: "none" | "appear" | "change";
}

export const NO_ROW_MOTION: RowMotion<never> = Object.freeze({ entering: new Map(), leaving: [], kind: "none" });

export function rowMotion<R>(
  previous: readonly R[],
  next: readonly R[],
  idOf: (row: R) => string,
  { firstFill = false }: { readonly firstFill?: boolean } = {},
): RowMotion<R> {
  if (next.length === 0 && previous.length === 0) return NO_ROW_MOTION as RowMotion<R>;
  if (previous.length === 0) {
    if (!firstFill) return NO_ROW_MOTION as RowMotion<R>;
    const steps = Math.max(1, Math.floor(FIRST_APPEARANCE_MS / FIRST_APPEARANCE_STEP_MS));
    const entering = new Map<string, number>();
    next.slice(0, Math.min(ROW_MOTION_MAX, steps)).forEach((row, index) => entering.set(idOf(row), index * FIRST_APPEARANCE_STEP_MS));
    return { entering, leaving: [], kind: "appear" };
  }
  const before = new Set(previous.map(idOf));
  const after = new Set(next.map(idOf));
  let shared = 0;
  for (const id of after) if (before.has(id)) shared += 1;
  if (shared === 0) return NO_ROW_MOTION as RowMotion<R>;
  const entering = new Map<string, number>();
  for (const row of next) {
    const id = idOf(row);
    if (before.has(id)) continue;
    entering.set(id, 0);
    if (entering.size >= ROW_MOTION_MAX) break;
  }
  const leaving: RowLeaving<R>[] = [];
  let anchor: string | null = null;
  for (const row of previous) {
    const id = idOf(row);
    if (after.has(id)) {
      anchor = id;
      continue;
    }
    if (leaving.length < ROW_MOTION_MAX) leaving.push({ row, after: anchor });
  }
  if (entering.size === 0 && leaving.length === 0) return NO_ROW_MOTION as RowMotion<R>;
  return { entering, leaving, kind: "change" };
}

/**
 * The rows to draw for one window of the list: the window's rows with the leaving copies put back after
 * the row they followed (those that followed a row before the window, or the start when the window
 * does not begin the list, are not drawn).
 */
export function withLeaving<R>(
  shown: readonly R[],
  leaving: readonly RowLeaving<R>[],
  idOf: (row: R) => string,
  { atStart }: { readonly atStart: boolean },
): { readonly row: R; readonly leaving: boolean }[] {
  const out: { row: R; leaving: boolean }[] = [];
  if (leaving.length === 0) return shown.map((row) => ({ row, leaving: false }));
  const byAnchor = new Map<string | null, R[]>();
  for (const entry of leaving) {
    const list = byAnchor.get(entry.after) ?? [];
    list.push(entry.row);
    byAnchor.set(entry.after, list);
  }
  if (atStart) for (const row of byAnchor.get(null) ?? []) out.push({ row, leaving: true });
  for (const row of shown) {
    out.push({ row, leaving: false });
    for (const ghost of byAnchor.get(idOf(row)) ?? []) out.push({ row: ghost, leaving: true });
  }
  return out;
}
