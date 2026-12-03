/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiGet } from "@/lib/api";

import { serializeObjectAddress, type ObjectAddress, type ObjectEditorKind } from "./address";
import type { ObjectAdapter, ObjectCandidate, ObjectExportFallback, ObjectListing, ObjectSnapshot, ObjectValue, SnapshotCell } from "./adapters";
import { getObjectAdapter, registerObjectAdapter } from "./adapters";
import { cardSnapshot, hyperlinkFallback } from "./page-adapter";
import { withoutEditorRecords } from "./display-text";
import { objectHref, revealObjectByLocate } from "./references";
import { resolveObject, subscribeObjectChanges } from "./resolve";

interface ServerSnapshot {
  status: "ok" | "deleted" | "forbidden" | "invalid" | "error";
  version?: string;
  type?: "text" | "table" | "image" | "error";
  /** type "error": why the object could not be drawn (and a code, when there is one). */
  reason?: string;
  message?: string;
  code?: string;
  text?: string;
  rows?: SnapshotCell[][];
  /** A picture of the object rendered by the server (a PDF page or region): a data URL and its size in CSS pixels. */
  src?: string;
  alt?: string;
  width?: number;
  height?: number;
  title?: string;
  /** form=cells of a workbook: the raw slice the cells are drawn from (the spreadsheet adapter's cells-snapshot). */
  sheet_slice?: unknown;
}

/** How a workbook's raw slice is drawn as cells (the spreadsheet adapter's; null: the server's rows stand). */
export type CellsDrawer = (slice: unknown) => Promise<{ rows: SnapshotCell[][]; colWidths?: number[]; rowHeights?: number[]; plain: string } | null>;

const query = (address: ObjectAddress) => `address=${encodeURIComponent(serializeObjectAddress(address))}`;

export async function serverSnapshot(address: ObjectAddress, width: number, signal?: AbortSignal, form?: "cells", pixelRatio?: number, drawCells?: CellsDrawer): Promise<ObjectSnapshot> {
  // `form: "cells"`: a workbook's values (a table), not its picture (CONTRACTS 11.3 / 11.6 as amended).
  // `pixel_ratio`: a picture is drawn with that many pixels per CSS px (its width and height stay CSS px).
  const ratio = pixelRatio && pixelRatio > 1 ? `&pixel_ratio=${Math.min(4, Math.round(pixelRatio * 100) / 100)}` : "";
  const answer = await apiGet<ServerSnapshot>(`/api/v1/objects/snapshot?${query(address)}${form ? `&form=${form}` : ""}${ratio}`, { signal });
  // A drawing that failed says why (CONTRACTS 11.3: `type: "error"` and its reason): the host shows a failure, never an empty box.
  if (answer.type === "error" || answer.status === "error") {
    return { type: "error", reason: String(answer.reason ?? answer.message ?? answer.text ?? ""), ...(answer.code ? { code: String(answer.code) } : {}), plain: "", version: answer.version ?? null, intrinsic: { width, height: 60 } };
  }
  if (answer.status !== "ok") return cardSnapshot(address, width);
  if (answer.type === "table" && answer.sheet_slice && drawCells) {
    const drawn = await drawCells(answer.sheet_slice).catch(() => null);
    if (drawn) {
      return { type: "table", rows: drawn.rows, ...(drawn.colWidths ? { colWidths: drawn.colWidths } : {}), ...(drawn.rowHeights ? { rowHeights: drawn.rowHeights } : {}),
        plain: drawn.plain, version: answer.version ?? null, intrinsic: { width, height: Math.min(520, 26 * drawn.rows.length + 2) } };
    }
  }
  if (answer.type === "table" && Array.isArray(answer.rows)) {
    const plain = answer.rows.map((row) => row.map((cell) => cell.text).join("\t")).join("\n");
    return { type: "table", rows: answer.rows, plain, version: answer.version ?? null, intrinsic: { width, height: Math.min(520, 26 * answer.rows.length + 2) } };
  }
  if (answer.type === "image" && typeof answer.src === "string" && answer.src.startsWith("data:image/")) {
    const natural = { width: Number(answer.width) || width, height: Number(answer.height) || Math.round(width * 1.3) };
    return { type: "image", src: answer.src, alt: answer.alt ?? "", plain: answer.text ?? answer.alt ?? "", version: answer.version ?? null, intrinsic: natural };
  }
  // (Never an editor's own record line: display-text.ts.)
  const text = withoutEditorRecords(answer.text ?? "");
  return { type: "text", text, plain: text, version: answer.version ?? null, intrinsic: { width, height: Math.min(360, 22 * Math.max(1, text.split("\n").length)) } };
}

export async function serverListObjects(page: ObjectAddress, options: { query?: string; signal?: AbortSignal } = {}): Promise<ObjectListing> {
  const q = options.query ? `&q=${encodeURIComponent(options.query)}` : "";
  const answer = await apiGet<{
    status: "ok" | "deleted" | "forbidden" | "invalid";
    accepts?: "range" | "page" | "lines" | null;
    items?: Array<{ address: string | null; title: string; kind: string; sheet_id?: string; accepts?: "range" | "page" | "lines" }>;
  }>(`/api/v1/objects/list?${query(page)}${q}`, { signal: options.signal });
  const items: ObjectCandidate[] = (answer.items ?? []).map((item) => ({
    address: item.address,
    title: item.title,
    kind: item.kind,
    sheetId: item.sheet_id,
    accepts: item.accepts,
  }));
  return { status: answer.status === "invalid" ? "deleted" : answer.status, accepts: answer.accepts ?? null, items };
}

export async function serverValue(address: ObjectAddress, signal?: AbortSignal): Promise<ObjectValue> {
  const answer = await apiGet<{ status: "ok" | "deleted" | "forbidden" | "invalid"; version?: string; value?: ObjectValue["value"]; type?: ObjectValue["type"]; text?: string }>(
    `/api/v1/objects/value?${query(address)}`,
    { signal },
  );
  return {
    status: answer.status === "invalid" ? "deleted" : answer.status,
    value: answer.value ?? null,
    type: answer.type ?? "empty",
    text: answer.text ?? "",
    version: answer.version ?? null,
  };
}

async function fallback(address: ObjectAddress): Promise<ObjectExportFallback> {
  try {
    const snapshot = await serverSnapshot(address, 600);
    if (snapshot.type === "table") return { type: "table", rows: snapshot.rows, href: objectHref(address) };
    if (snapshot.type === "text" && snapshot.text) return { type: "text", text: snapshot.text, href: objectHref(address) };
  } catch {
    // offline: the link stands in
  }
  return hyperlinkFallback(address);
}

function defaultAdapter(options: { value: boolean }): ObjectAdapter {
  return {
    resolve: (address) => resolveObject(address).then((resolved) => ({ ...resolved, modes: ["link", "mirror", "coedit"] as const })),
    reveal: async (address, revealOptions) => revealObjectByLocate(address, revealOptions),
    snapshot: (address, snapshotOptions) => serverSnapshot(address, snapshotOptions.width, snapshotOptions.signal),
    listObjects: (page, listOptions) => serverListObjects(page, listOptions),
    ...(options.value ? { value: (address: ObjectAddress, valueOptions?: { signal?: AbortSignal }) => serverValue(address, valueOptions?.signal) } : {}),
    exportFallback: fallback,
    subscribe: (address, callback) => subscribeObjectChanges(address, callback),
  };
}

const DEFAULTS: ReadonlyArray<[ObjectEditorKind, { value: boolean }]> = [
  ["spreadsheet", { value: true }],
  ["presentation", { value: false }],
  ["pdf", { value: false }],
  ["code", { value: false }],
  ["database", { value: true }],
  ["ink", { value: false }],
];

/** Register a default for every editor that has no adapter of its own yet. */
export function installDefaultObjectAdapters(): void {
  for (const [kind, options] of DEFAULTS) {
    if (!getObjectAdapter(kind)) registerObjectAdapter(kind, defaultAdapter(options));
  }
}
