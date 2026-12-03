/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useSyncExternalStore } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

/** A connector's end (Office's line ends: validate.py ARROWS). */
export type BoardEdgeEnd = "none" | "arrow" | "triangle" | "triangle_hollow" | "dot" | "circle_hollow" | "diamond" | "diamond_hollow" | "bar" | "pin";

export interface BoardEdge {
  id: string;
  /** SVG path data in world coordinates. */
  path: string;
  color?: string;
  startArrow: boolean;
  endArrow: boolean;
  /** The ends' shapes (startArrow/endArrow say only whether there is one). */
  startEnd?: BoardEdgeEnd;
  endEnd?: BoardEdgeEnd;
  /** Line width (world units) and dash. */
  width?: number;
  dash?: "solid" | "dash" | "dot";
  /** Its words, at the middle of the line. */
  label?: string;
  labelAt?: { x: number; y: number };
  /** An elbow's middle segment: dragged across this axis (null: none to drag). */
  bendAxis?: "x" | "y" | null;
  /** Where its ends stand (world): a pin end is drawn there, over the things it is stuck in (BoardPins). */
  startAt?: { x: number; y: number };
  endAt?: { x: number; y: number };
   
  segments?: { index: number; at: { x: number; y: number }; axis: "x" | "y"; value: number }[];
  controls?: { at: { x: number; y: number }; value: { x: number; y: number } }[];
  route?: "straight" | "elbow" | "curve";
  selected: boolean;
  onPointerDown?(event: ReactPointerEvent): void;
  onDoubleClick?(event: ReactMouseEvent): void;
}

const EMPTY: readonly BoardEdge[] = Object.freeze([]);
let edges: readonly BoardEdge[] = EMPTY;
const listeners = new Set<() => void>();

export function publishBoardEdges(next: readonly BoardEdge[]): void {
  const value = next.length ? next : EMPTY;
  if (value === edges) return;
  edges = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The lines as last published (read by a gesture that starts on one). */
export function currentBoardEdges(): readonly BoardEdge[] {
  return edges;
}

export function useBoardEdges(): readonly BoardEdge[] {
  return useSyncExternalStore(subscribe, () => edges, () => EMPTY);
}
