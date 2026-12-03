/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useSyncExternalStore } from "react";

/** The names `spreadsheet.view.get` / `spreadsheet.view.set` speak (the command catalog, the embed API). */
export const SPREADSHEET_LAB_VIEWS = ["normal", "page_layout", "page_break_preview", "database"] as const;
export type SpreadsheetLabView = (typeof SPREADSHEET_LAB_VIEWS)[number];
export const SPREADSHEET_DEFAULT_LAB_VIEW: SpreadsheetLabView = "normal";

export function isSpreadsheetLabView(value: unknown): value is SpreadsheetLabView {
  return typeof value === "string" && (SPREADSHEET_LAB_VIEWS as readonly string[]).includes(value);
}

/** The window's own name of each of Excel's three views (`SpreadsheetViewMode`). */
export const SPREADSHEET_VIEW_MODE_OF_LAB_VIEW = { normal: "normal", page_layout: "pageLayout", page_break_preview: "pageBreakPreview" } as const;
export function labViewOfSpreadsheetViewMode(mode: string | null | undefined): Exclude<SpreadsheetLabView, "database"> {
  return mode === "pageLayout" ? "page_layout" : mode === "pageBreakPreview" ? "page_break_preview" : "normal";
}

/** What Database view found when it was asked for (CONTRACTS 12.1.1: the three cases). */
export type SheetDatabaseViewOutcome =
  /** A table's view is drawn. */
  | "shown"
  /** No table, the sheet has data: Excel's Create Table dialog is open; its OK makes the table and shows its view. */
  | "create_table"
  /** An empty sheet: the window says what a database needs and offers a sample table. */
  | "empty_sheet"
  /** The grid is shown (the view was left). */
  | "left"
  /** No window that can show it (the workbook is still opening, or it is drawn inside another page). */
  | "unavailable";

/** Asked of the window of `pageId`: enter (`on`) or leave Database view. The strip answers through `answer`. */
export const SHEET_DATABASE_VIEW_EVENT = "mr:sheet-database-view";
export interface SheetDatabaseViewDetail {
  pageId: string;
  on: boolean;
  /** The element the question came from (the status bar's button): a notice is placed by it. */
  anchor?: HTMLElement | null;
  answer?: (outcome: SheetDatabaseViewOutcome) => void;
}

const shown = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const never = () => false;

/** Whether the workbook window of `pageId` shows a table's view over its grid now. */
export function sheetDatabaseViewShown(pageId: string | null | undefined): boolean {
  return Boolean(pageId) && shown.has(pageId as string);
}

/** The strip tells what it draws (it alone writes this). */
export function reportSheetDatabaseView(pageId: string, on: boolean): void {
  if (shown.has(pageId) === on) return;
  if (on) shown.add(pageId); else shown.delete(pageId);
  listeners.forEach((listener) => listener());
}

/** Ask the window of `pageId` for Database view (or to leave it). Unanswered -- no such window -- is `unavailable`. */
export function askSheetDatabaseView(pageId: string | null | undefined, on: boolean, anchor?: HTMLElement | null): SheetDatabaseViewOutcome {
  if (!pageId || typeof window === "undefined") return "unavailable";
  if (!on && !shown.has(pageId)) return "left";
  let outcome: SheetDatabaseViewOutcome = "unavailable";
  const detail: SheetDatabaseViewDetail = { pageId, on, anchor: anchor ?? null, answer: (value) => { outcome = value; } };
  window.dispatchEvent(new CustomEvent(SHEET_DATABASE_VIEW_EVENT, { detail }));
  return outcome;
}

/** For the window's status bar and View tab: whether Database view is the one on. `null` (the lab off) is never. */
export function useSheetDatabaseView(pageId: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => sheetDatabaseViewShown(pageId), never);
}
