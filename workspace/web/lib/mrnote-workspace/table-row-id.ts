/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { normalizeTableRowIds, tableBodyRowCount } from "@/lib/spreadsheet/data-table";

export const ROW_ID_HEADER = "_mr_id";

interface TableLike {
  range: { r1: number; c1: number; r2: number; c2: number };
  headerRow?: boolean;
  columns?: readonly ({ name?: string } | null | undefined)[];
  rowIds?: unknown;
}

/** The sheet column of `table`'s identity column, or -1 when it has none. */
export function tableRowIdColumn(table: TableLike): number {
  const at = (table.columns ?? []).findIndex((column) => column?.name === ROW_ID_HEADER);
  return at < 0 ? -1 : table.range.c1 + at;
}

/** Whether the cell is one of an identity column: its header or a body row's id. */
export function isTableRowIdCell(tables: readonly TableLike[] | undefined, row: number, col: number): boolean {
  if (!tables || tables.length === 0) return false;
  for (const table of tables) {
    if (row < table.range.r1 || row > table.range.r2 || col < table.range.c1 || col > table.range.c2) continue;
    if (tableRowIdColumn(table) === col) return true;
  }
  return false;
}

/** Whether sheet columns `c1..c2` hold a table's identity column. */
export function columnsHoldTableRowIds(tables: readonly TableLike[] | undefined, c1: number, c2: number): boolean {
  if (!tables || tables.length === 0) return false;
  return tables.some((table) => { const col = tableRowIdColumn(table); return col >= c1 && col <= c2; });
}

/** Where the table keeps its rows' identities: its identity column, its `rowIds`, or nowhere yet. */
export function tableRowIdForm(table: TableLike): "column" | "rows" | null {
  if (tableRowIdColumn(table) >= 0) return "column";
  return normalizeTableRowIds(table.rowIds, tableBodyRowCount(table)) ? "rows" : null;
}

/** The table's `rowIds` aligned to its body rows, `null` where a row has none (all `null`: none at all). */
export function tableRowIdsAligned(table: TableLike): (string | null)[] {
  const count = tableBodyRowCount(table);
  return normalizeTableRowIds(table.rowIds, count) ?? Array.from({ length: count }, () => null);
}

/**
 * The table with body rows' identities set (`at` body row -> id, `null` takes one away), aligned to its body rows;
 * the key goes when no row has one (a table without identities stays byte-stable).
 */
export function tableWithRowIdsSet<T extends TableLike>(table: T, set: ReadonlyMap<number, string | null>): T {
  const ids = tableRowIdsAligned(table);
  for (const [at, id] of set) if (at >= 0 && at < ids.length) ids[at] = id;
  const kept = normalizeTableRowIds(ids, ids.length);
  const { rowIds: _held, ...rest } = table;
  return (kept ? { ...rest, rowIds: kept } : rest) as T;
}

/** The sheet with one of its tables (by id or name) given `set` (tableWithRowIdsSet). */
export function sheetWithTableRowIds<S extends { dataTables?: TableLike[] }>(sheet: S, tableId: string, set: ReadonlyMap<number, string | null>): S {
  if (set.size === 0) return sheet;
  return {
    ...sheet,
    dataTables: (sheet.dataTables ?? []).map((table) => {
      const named = table as TableLike & { id?: string; name?: string };
      return named.id === tableId || named.name === tableId ? tableWithRowIdsSet(table, set) : table;
    }),
  };
}
