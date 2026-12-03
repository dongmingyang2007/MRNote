/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useMemo, useSyncExternalStore } from "react";

import { DOCUMENT_INK_THICKNESSES, type DocumentInkPreset, type DocumentInkTool } from "@/lib/document-ink";
import type { InkPenPatch } from "@/lib/office-ink-pen-dynamics";
import {
  officeInkPenById,
  officeInkPenProfileFromStorage,
  serializeOfficeInkPenProfile,
  withOfficeInkPen,
  withOfficeInkPenAdded,
  withOfficeInkPenRemoved,
  type OfficeInkPenProfile,
  type OfficeInkPenSpec,
} from "@/lib/office-ink-pens";

export const BOARD_INK_TOOLS: readonly DocumentInkTool[] = ["pen", "pencil", "highlighter"];

export const BOARD_DEFAULT_PENS: readonly DocumentInkPreset[] = [
  { id: "pen-black", tool: "pen", color: "#000000", widthPt: 1.4 },
  { id: "pen-red", tool: "pen", color: "#e12b2b", widthPt: 1.4 },
  { id: "pen-blue", tool: "pen", color: "#0070c0", widthPt: 1.4 },
  { id: "pencil-gray", tool: "pencil", color: "#8a8a8a", widthPt: 2.8 },
  { id: "highlighter-yellow", tool: "highlighter", color: "#ffff00", widthPt: 17 },
  { id: "highlighter-green", tool: "highlighter", color: "#00ff00", widthPt: 17 },
];

export const BOARD_PEN_SPEC: OfficeInkPenSpec = {
  defaults: BOARD_DEFAULT_PENS,
  widthsPt: [...new Set([...DOCUMENT_INK_THICKNESSES.map(({ pt }) => pt), ...BOARD_DEFAULT_PENS.map((pen) => pen.widthPt)])],
  tools: BOARD_INK_TOOLS,
};

export const BOARD_PEN_STORAGE_KEY = "mrai:mrnote-workspace:canvas:ink-pens:v1";

let profile: OfficeInkPenProfile | null = null;
const listeners = new Set<() => void>();

function read(): OfficeInkPenProfile {
  if (profile) return profile;
  try {
    profile = officeInkPenProfileFromStorage(typeof window === "undefined" ? null : window.localStorage.getItem(BOARD_PEN_STORAGE_KEY), BOARD_PEN_SPEC);
  } catch {
    profile = officeInkPenProfileFromStorage(null, BOARD_PEN_SPEC);
  }
  return profile;
}

function write(next: OfficeInkPenProfile): void {
  profile = next;
  try {
    window.localStorage.setItem(BOARD_PEN_STORAGE_KEY, serializeOfficeInkPenProfile(next, BOARD_PEN_SPEC));
  } catch {
    // a private window keeps the rack for this visit
  }
  listeners.forEach((listener) => listener());
}

export function boardPens(): OfficeInkPenProfile {
  return read();
}

export function subscribeBoardPens(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBoardPens(): OfficeInkPenProfile {
  return useSyncExternalStore(subscribeBoardPens, boardPens, boardPens);
}

/** The pen new ink is drawn with: the rack's pen of this id (the Draw ribbon's pick), or the rack's first. */
export function useBoardInkPen(id: string): { tool: "pen" | "pencil" | "highlighter"; color: string; widthPt: number } {
  const preset = officeInkPenById(useBoardPens(), id);
  return useMemo(() => ({ tool: preset.tool as "pen" | "pencil" | "highlighter", color: preset.color, widthPt: preset.widthPt }), [preset]);
}

/** The pen of this id, or the rack's first. */
export function boardPen(id: string): DocumentInkPreset {
  return officeInkPenById(read(), id);
}

export function updateBoardPen(id: string, patch: InkPenPatch): void {
  write(withOfficeInkPen(read(), id, patch, BOARD_PEN_SPEC));
}

/** Add Pen: the new pen's id. */
export function addBoardPen(tool: DocumentInkTool): string {
  const added = withOfficeInkPenAdded(read(), tool, BOARD_PEN_SPEC);
  write(added.profile);
  return added.id;
}

export function removeBoardPen(id: string): void {
  write(withOfficeInkPenRemoved(read(), id, BOARD_PEN_SPEC));
}

/** For tests: forget what was read. */
export function resetBoardPensForTest(): void {
  profile = null;
}
