/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { markWindowsPlaced } from "@/lib/canvas-placed-windows";
import { boardBounds, fitCanvasToWorldRect, type WorldRect } from "@/lib/mrnote-workspace/whiteboard/events";

interface DeskWindowLike {
  readonly id: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly meta?: Readonly<Record<string, string>> | null;
}

const starterNotebooks = new Set<string>();
/** The starter windows' box in each starter notebook (what its first view shows, with the title over it). */
const starterBoxes = new Map<string, WorldRect>();
/** Room over the windows for the board's title, and round them (world units: lab_starter's title stands 140 above). */
const TITLE_ROOM = 160;
const SIDE_ROOM = 140;
const FITTED_KEY = "mrnote.onboarding.starter-canvas:";

/** The desk's first read on this device brought these windows (useNotebookDeskSync). */
export function noteStarterDesk(notebookId: string, windows: readonly DeskWindowLike[] | null | undefined): void {
  const placed = (windows ?? []).filter((windowState) => windowState.meta?.starter === "1");
  const starter = placed.map((windowState) => windowState.id);
  if (starter.length === 0) return;
  starterNotebooks.add(notebookId);
  markWindowsPlaced(notebookId, starter);
  const boxes = placed.filter((each) => [each.x, each.y, each.width, each.height].every((value) => typeof value === "number" && Number.isFinite(value)));
  if (boxes.length) {
    const left = Math.min(...boxes.map((each) => each.x!));
    const top = Math.min(...boxes.map((each) => each.y!));
    const right = Math.max(...boxes.map((each) => each.x! + each.width!));
    const bottom = Math.max(...boxes.map((each) => each.y! + each.height!));
    starterBoxes.set(notebookId, { x: left - SIDE_ROOM, y: top - TITLE_ROOM, width: right - left + SIDE_ROOM * 2, height: bottom - top + TITLE_ROOM + SIDE_ROOM / 2 });
  }
}

export function isStarterNotebook(notebookId: string): boolean {
  return starterNotebooks.has(notebookId);
}

function fittedHere(notebookId: string): boolean {
  try {
    return window.localStorage.getItem(FITTED_KEY + notebookId) === "1";
  } catch {
    return false;
  }
}

function noteFitted(notebookId: string): void {
  try {
    window.localStorage.setItem(FITTED_KEY + notebookId, "1");
  } catch {
    // private mode: fitted again on the next visit, which is harmless
  }
}

/** How long the canvas has to show its board and its windows before the view is fitted (the tabs' own move to the
 * tab in front comes first, 260 ms after the switch). */
const SETTLE_MS = 700;
const GIVE_UP_MS = 15_000;

/**
 * The canvas of `notebookId` is showing (WhiteboardEntry): on a starter notebook never fitted here, the view fits the
 * whole board once its elements are there. Returns the cleanup.
 */
export function fitStarterCanvasOnce(notebookId: string): () => void {
  if (typeof window === "undefined" || fittedHere(notebookId)) return () => undefined;
  const started = Date.now();
  let timer: number | null = null;
  const look = () => {
    timer = null;
    if (Date.now() - started > GIVE_UP_MS) return;
    const bounds = isStarterNotebook(notebookId) ? boardBounds() : null;
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      timer = window.setTimeout(look, 250);
      return;
    }
    timer = window.setTimeout(() => {
      timer = null;
      noteFitted(notebookId);
      const first = starterBoxes.get(notebookId);
      fitCanvasToWorldRect(first ?? bounds);
    }, SETTLE_MS);
  };
  timer = window.setTimeout(look, 250);
  return () => {
    if (timer !== null) window.clearTimeout(timer);
  };
}
