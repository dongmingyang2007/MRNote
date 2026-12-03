/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import {
  objectEditorKindOf,
  parseObjectAddress,
  serializeObjectAddress,
  type ObjectAddress,
  type ObjectEditorKind,
  type ObjectKind,
} from "./address";

/**
 * "unlocated": the object an address named cannot be told any more (a PDF comment after another program's save,
 * when neither its /NM nor its words single it out): it may well still be there, so it is not "deleted"; the reader
 * is asked to pick it again.
 */
export type ObjectStatus = "ok" | "deleted" | "forbidden" | "offline" | "unlocated";
export type ReferenceMode = "link" | "mirror" | "coedit";
export type ObjectExportFormat = "docx" | "pptx" | "xlsx" | "pdf";

/** What `resolve` answers. A forbidden object carries NO title. */
export interface ObjectResolution {
  status: ObjectStatus;
  /** Empty when forbidden or deleted-without-trace. */
  title: string;
  kind: ObjectKind;
  /** The page's editor ("document", "spreadsheet", …) when known. */
  editor: ObjectEditorKind | null;
  /** An icon key the host maps to a glyph (lib/workspace-objects/icons). */
  icon: string;
  /** Monotonic per object where the editor has one; else the page version. */
  version: string | null;
  /** The title of the page the object lives on (absent when forbidden). */
  pageTitle?: string;
  /** Which reference modes this object supports; default: all three. */
  modes?: readonly ReferenceMode[];
  /**
   * With status "unlocated": the adapter's own words for why (shown as the
   * tooltip and in the hover card), and whether "Pick again" can re-point
   * the reference (a PDF comment can be picked again; a rectangle made on a
   * file that was replaced cannot -- it is marked again in the PDF). Absent:
   * the host's default words, and "Pick again" offered.
   */
  unlocated?: { hint: string; reselect: boolean };
}

export interface ObjectSnapshotOptions {
  /** CSS px available to the host. */
  width: number;
  theme: "light" | "dark";
  signal?: AbortSignal;
  /**
   * "cells": the picker's selection grid asks for a range's cells as a table
   * (their values, as shown), whatever the adapter otherwise draws for it.
   */
  form?: "cells";
  




  pixelRatio?: number;
}

export interface SnapshotCell {
  text: string;
  /** Optional light formatting a static table can carry. */
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  color?: string;
  background?: string;
  colSpan?: number;
  rowSpan?: number;
  /** More of the cell's own look, for a picker drawing the sheet (all optional; CSS values). */
  fontFamily?: string;
  /** CSS px. */
  fontSize?: number;
  underline?: boolean;
  /** The value is a number (right-aligned when no alignment is stated, as a workbook does). */
  numeric?: boolean;
}

/**
 * A read-only rendering. `intrinsic` is the size the host RESERVES before
 * and while content loads, so a page of mirrors does not jump when they
 * arrive (brief 1.2). `plain` is always present: the screen-reader text,
 * the search text and the last-resort export.
 */
export type ObjectSnapshot = {
  intrinsic: { width: number; height: number };
  plain: string;
  version: string | null;
} & (
  | { type: "text"; text: string }
  | {
      type: "table";
      rows: SnapshotCell[][];
      headerRows?: number;
      /** The columns' widths and the rows' heights as the workbook draws them (CSS px, from the range's first). */
      colWidths?: number[];
      rowHeights?: number[];
    }
  | { type: "image"; src: string; alt: string }
  




  | { type: "error"; reason: string; code?: string }
  /** Sanitised by the HOST before it is shown (lib/workspace-objects/sanitize). */
  | { type: "html"; html: string }
  /** The adapter paints into the host itself; returns its disposer. */
  | { type: "element"; mount: (host: HTMLElement) => () => void }
  /**
   * Rendered inside the HOST's own React tree (a portal into the host
   * element), so the editor's own components keep the host's providers:
   * i18n, theme, fonts. A host with no React tree shows `plain`.
   */
  | { type: "react"; render: () => import("react").ReactNode }
);

export interface ObjectMountContext {
  /** False: the surrounding document is read-only; mount must not edit. */
  editable: boolean;
  /**
   * Where the editor is mounted: in the block itself (absent: as before), or in the side panel beside the page
   * (CONTRACTS 11.6b item 2) -- there the editor takes its compact form: no full ribbon (a single-line one or only
   * its own few tools), no connection / permission bar of a window; it shows and selects the addressed object.
   */
  surface?: "block" | "side-panel";
  theme: "light" | "dark";
  /** The address of the block hosting this mount (for the references table). */
  hostAddress: ObjectAddress | null;
  /** The mount's content size changed; the host re-measures for pagination. */
  onResize?: (size: { width: number; height: number }) => void;
  




  onStatus?: (status: ObjectStatus | "syncing" | "synced" | ObjectSaveStatus | ObjectSaveWord, detail?: ObjectSaveDetail) => void;
  /**
   * v1.2 (CONTRACTS §2): the page-level context for an editor mounted as a
   * React root of its own. Wrap what you render in it and the tree has what
   * a notebook window gives its editor: the workspace scope of the object's
   * notebook (PageWorkspaceScopeProvider; the page's authority and writable
   * state read through it) and the host's translations. Adapters need no
   * wrapper of their own. Absent on a host older than v1.2: render as before.
   */
  withPageContext?: (children: import("react").ReactNode) => import("react").ReactNode;
  /** v1.2: the host page's own workspace scope (null while unknown). For adapters that are not React. */
  pageWorkspaceId?: string | null;
  /**
   * The embed is locked as read-only (CONTRACTS 2.x / 17.8), apart from whether the page may be changed
   * (`editable`): an object whose use is not an edit of the page (an AI window) is shown, unusable, only
   * when locked. Absent on older hosts (read as not locked). Delivered again through `update`.
   */
  locked?: boolean;
}

/**
 * The save state of a mounted editor, reported through `onStatus` (CONTRACTS 11.6b): `saving` while a save is under
 * way, `saved` when everything is saved, `unsaved` when there are changes not yet saved, `failed` when a save did not
 * go through (`reason`: words for the person, in the page's language).
 */
export interface ObjectSaveStatus {
  save: "saving" | "saved" | "unsaved" | "failed";
  reason?: string;
}




export type ObjectSaveWord = "saving" | "saved" | "unsaved" | "save-failed";
export interface ObjectSaveDetail {
  reason?: string;
  message?: string;
}
// (a save state reported either way, as one object: `saveStatusOf` in lib/workspace-objects/side-panel-save.ts)

export interface ObjectMount {
  /** Remove everything the mount added and release its listeners. */
  destroy(): void;
  /**
   * Save what is not yet saved, now; resolves true when everything is saved (CONTRACTS 11.6b: the side panel calls it
   * before it closes or holds another object, and stays open when it answers false).
   */
  flush?(): Promise<boolean>;
  /** Try the failed save again (the host's "Retry"). */
  retry?(): void;
   
  retrySave?(): void;
  /**
   * Move keyboard focus into the mounted editor; with `at` (a point in the page, CSS px from the viewport), with the
   * caret at the place nearest to it (a press in the block's blank below its text: the end).
   */
  focus?(at?: { x: number; y: number }): void;
  /** The host's editability or theme changed. */
  update?(context: Partial<ObjectMountContext>): void;
}

/** What an object becomes in an Office file (brief part 1 §2.6). */
export type ObjectExportFallback =
  | { type: "hyperlink"; text: string; href: string }
  | { type: "text"; text: string; href?: string }
  | { type: "table"; rows: SnapshotCell[][]; headerRows?: number; href?: string; caption?: string }
  | { type: "image"; dataUrl: string; width: number; height: number; alt: string; href?: string }
  /** A value with its cache, for live fields (DOCPROPERTY / content control / cell). */
  | { type: "value"; text: string; value: string | number | boolean | null; numberFormat?: string; href?: string }
  /** The editor writes its own native part (a chart with cached data, an OLE-free table). */
  | { type: "native"; part: string; payload: unknown; href?: string };






export interface ObjectRevealView {
  mode: "canvas" | "classic";
  /** The canvas rectangle to bring into view, in canvas units. */
  xywh?: readonly [number, number, number, number];
  zoom?: number;
  /** The frame to go to. */
  frame?: string;
}

export interface ObjectRevealOptions {
  mode: "canvas" | "classic";
  /** Select the object after scrolling to it (default true). */
  select?: boolean;
  /** The view to open the notebook in (absent: as it is). */
  view?: ObjectRevealView;
  /** The window the object is opened from (its id): a window opened for it goes beside that one. */
  besideWindowId?: string;
}

export interface ObjectChange {
  address: ObjectAddress;
  /** "content": re-snapshot; "status": resolve again; "moved": the address changed spelling. */
  reason: "content" | "status" | "moved";
  version?: string | null;
}

/** A single value read from an object, for live fields and bindings. */
export interface ObjectValue {
  status: ObjectStatus;
  /** The typed value; null when empty or unreadable. Dates are ISO strings. */
  value: string | number | boolean | null;
  type: "number" | "text" | "date" | "boolean" | "empty" | "error";
  /** The value as its source shows it (the source's own number format). */
  text: string;
  /** The source's number format code when it has one (Excel format codes). */
  numberFormat?: string;
  version: string | null;
}

/** An object of a page a picker or `@` can offer. */
export interface ObjectCandidate {
  /** Canonical address; null for a container that is only a place to name one in (a sheet). */
  address: string | null;
  title: string;
  kind: string;
  detail?: string;
  /** A sheet: its id, to build `r:<sheetId>!<range>` from a typed range. */
  sheetId?: string;
  /** What the person may type to name an object inside this candidate. */
  accepts?: "range" | "page" | "lines";
}

export interface ObjectListing {
  status: ObjectStatus;
  /** What may be typed for the page as a whole (a PDF's page number, code lines). */
  accepts?: "range" | "page" | "lines" | null;
  items: ObjectCandidate[];
}

export interface ObjectAdapter {
  /** Status, title, kind, icon, version. Must not leak a forbidden object's title. */
  resolve(address: ObjectAddress, options?: { signal?: AbortSignal }): Promise<ObjectResolution>;
  /** Open the object's window, scroll to it, select it, flash it. False: could not. */
  reveal(address: ObjectAddress, options: ObjectRevealOptions): Promise<boolean>;
  /** A read-only rendering for mirrors and hover previews. */
  snapshot(address: ObjectAddress, options: ObjectSnapshotOptions): Promise<ObjectSnapshot>;
  /**
   * The box an embedded object of this address most likely has, in CSS px,
   * said at once and from the address alone (no I/O): the host holds it
   * while the node does not yet carry the object's real size, so a block
   * seen for the first time does not start as a strip and grow when its
   * snapshot arrives (CONTRACTS 11.6 rule 4). The real size, from the first
   * snapshot's `intrinsic`, replaces it and is kept in the node. Absent or
   * null: the host has nothing to hold. `exact: true` says the size is the
   * object's own (its address states it, or this browser has measured it
   * before): a node made now is given it at once (`referenceNode`), so the
   * document never holds an embedded object without its size.
   */
  provisionalBox?(address: ObjectAddress): { width: number; height: number; exact?: boolean } | null;
  /**
   * For an address whose object cannot be told any more ("unlocated"): have
   * the person pick the object again in its own editor (which opens and
   * offers what there is to pick). Resolves the address of what was picked,
   * or null when the person cancelled. The host then rewrites its reference
   * with it, through its own editor (its undo and its save).
   */
  reselect?(address: ObjectAddress): Promise<ObjectAddress | null>;
  /** Mount the editor's OWN component for in-place co-editing. Null: not editable here. */
  mountEditable?(address: ObjectAddress, host: HTMLElement, context: ObjectMountContext): Promise<ObjectMount | null> | ObjectMount | null;
  /**
   * The object's value, when it is one (a cell, a named single-cell range, a
   * database rollup, a page property). Absent: the object has no single value.
   */
  value?(address: ObjectAddress, options?: { signal?: AbortSignal }): Promise<ObjectValue>;
  /**
   * The objects of a page a reference can name (pickers, `@`). Absent: the page only.
   * `parts`: also every part a picker shows as itself (a PDF's pages, each one
   * as a `pdf.page` item), for the picker's visual view; never asked by `@`.
   */
  listObjects?(page: ObjectAddress, options?: { query?: string; signal?: AbortSignal; parts?: boolean }): Promise<ObjectListing>;
  /**
   * The address of the part of this object a rectangle drawn on its snapshot
   * names: `shown` in fractions of the snapshot as drawn (origin top-left).
   * A PDF page answers with a region of it. Absent or null: a rectangle names
   * nothing here (the object is picked whole).
   */
  regionOf?(address: ObjectAddress, shown: { left: number; top: number; width: number; height: number }): Promise<string | null>;
  /** The stand-in an exported Office file carries. */
  exportFallback(address: ObjectAddress, format: ObjectExportFormat): Promise<ObjectExportFallback>;
  /** Content or value changes of this object. Returns the unsubscribe. */
  subscribe(address: ObjectAddress, callback: (change: ObjectChange) => void): () => void;
}

const adapters = new Map<ObjectEditorKind, ObjectAdapter>();
const registryListeners = new Set<(kind: ObjectEditorKind) => void>();






export function registerObjectAdapter(kind: ObjectEditorKind, adapter: ObjectAdapter): () => void {
  adapters.set(kind, adapter);
  registryListeners.forEach((listener) => listener(kind));
  return () => {
    if (adapters.get(kind) === adapter) {
      adapters.delete(kind);
      registryListeners.forEach((listener) => listener(kind));
    }
  };
}

export function getObjectAdapter(kind: ObjectEditorKind | null | undefined): ObjectAdapter | null {
  return kind ? (adapters.get(kind) ?? null) : null;
}

 
export function onObjectAdapterChange(listener: (kind: ObjectEditorKind) => void): () => void {
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}

/**
 * The adapter that owns an address. An anchored address goes to its editor's
 * adapter; a bare page address, or an editor with no adapter registered yet,
 * goes to the "page" adapter (which resolves, reveals and cards any page).
 */
export function adapterForAddress(address: ObjectAddress, editorHint?: ObjectEditorKind | null): ObjectAdapter | null {
  const own = objectEditorKindOf(address);
  return (
    (own && own !== "page" ? adapters.get(own) : null) ??
    (editorHint ? adapters.get(editorHint) : null) ??
    adapters.get("page") ??
    null
  );
}

export function toAddress(value: ObjectAddress | string): ObjectAddress | null {
  return typeof value === "string" ? parseObjectAddress(value) : value;
}

export function addressKey(value: ObjectAddress | string): string | null {
  const address = toAddress(value);
  return address ? serializeObjectAddress(address) : null;
}

/** Test seam: forget every adapter. */
export function resetObjectAdaptersForTest(): void {
  adapters.clear();
}
