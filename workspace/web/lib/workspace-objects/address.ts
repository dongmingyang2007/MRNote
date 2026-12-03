/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export const MR_ADDRESS_SCHEME = "mr:";
export const MR_ADDRESS_VERSION = 1;

/** Which editor owns an object; adapters are registered per editor. */
export type ObjectEditorKind =
  | "page"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "pdf"
  | "code"
  | "ink"
  | "database"
   
  | "canvas"
  /** An AI window (CONTRACTS 17): its definition is a code page, the object is a running window of it. */
  | "window"
   
  | "agent";

export type ObjectAnchor =
  | { kind: "document.block"; blockId: string }
  | { kind: "spreadsheet.range"; sheetId: string; range: string }
  | { kind: "spreadsheet.name"; name: string }
  | { kind: "spreadsheet.table"; tableId: string }
  | { kind: "spreadsheet.row"; tableId: string; recordId: string }
  | { kind: "spreadsheet.chart"; chartId: string }
  | { kind: "presentation.slide"; slideId: string }
  | { kind: "presentation.shape"; slideId: string; shapeId: string }
  | { kind: "pdf.page"; page: number }
  | { kind: "pdf.annotation"; page: number; annotationId: string }
  | { kind: "pdf.region"; page: number; rect: [number, number, number, number] }
  | { kind: "code.lines"; from: number; to: number }
  | { kind: "code.symbol"; symbol: string }
  | { kind: "code.output"; cellId: string; output: number }
  | { kind: "ink.group"; groupId: string }
  | { kind: "database.view"; viewId: string }
  | { kind: "database.record"; recordId: string }
  /** A frame of the notebook's canvas: `mr://<notebook>/canvas#cf:<frame>`. */
  | { kind: "canvas.frame"; frameId: string }
  /** An AI window of the code page (CONTRACTS 17): `win:<instance id>`, or `win:own` -- the reader's own window of it. */
  | { kind: "window.instance"; instanceId: string }
  /**
   * A custom agent embedded in a page (B43): `mr://<notebook>/agents#ag:<agent>` -- each reader's own conversation
   * with it -- or `…#ag:<agent>/cv:<conversation>`, one of its shared conversations.
   */
  | { kind: "agent.conversation"; agentId: string; conversationId?: string }
  | { kind: "unknown"; raw: string };

export type ObjectAnchorKind = ObjectAnchor["kind"];
/** The kind of the whole object an address names ("page" when it has no anchor). */
export type ObjectKind = "page" | ObjectAnchorKind;

export interface ObjectAddress {
  notebookId: string;
  pageId: string;
  /** Absent: the address is the page itself. */
  anchor?: ObjectAnchor;
}

const ID = /^[A-Za-z0-9._~-]{1,128}$/u;
const MAX_ADDRESS_LENGTH = 2048;

function enc(value: string): string {
  // "/" separates anchor segments and "#" ends the page part, so both are
  // always escaped inside a value; ":" "!" "," "$" stay readable (A1 ranges).
  return encodeURIComponent(value).replace(/%3A/gu, ":").replace(/%21/gu, "!").replace(/%2C/gu, ",").replace(/%24/gu, "$");
}

function dec(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function finite(text: string): number | null {
  if (!/^-?\d+(?:\.\d+)?$/u.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function positiveInt(text: string): number | null {
  if (!/^\d{1,9}$/u.test(text)) return null;
  const value = Number(text);
  return value >= 1 ? value : null;
}

function trimNumber(value: number): string {
  // Four decimals: PDF user space is in points; 1e-4 pt is far below a pixel.
  return String(Math.round(value * 10000) / 10000);
}

const COLUMN = /^\$?([A-Za-z]{1,3})$/u;
const CELL = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/u;
const ROW = /^\$?(\d{1,7})$/u;

function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function columnLetters(n: number): string {
  let out = "";
  for (let v = n; v > 0; v = Math.floor((v - 1) / 26)) out = String.fromCharCode(65 + ((v - 1) % 26)) + out;
  return out;
}

/**
 * An A1 range in its one canonical spelling: upper case, no `$`, top-left
 * first, a single cell as `A1` (not `A1:A1`), whole columns `A:C`, whole rows
 * `2:5`. Null when the text is not an A1 range.
 */
export function normalizeA1Range(text: string): string | null {
  const parts = text.trim().split(":");
  if (parts.length < 1 || parts.length > 2) return null;
  const [a, b = parts[0]] = parts;
  const cellA = CELL.exec(a);
  const cellB = CELL.exec(b);
  if (cellA && cellB) {
    const c1 = Math.min(columnNumber(cellA[1]), columnNumber(cellB[1]));
    const c2 = Math.max(columnNumber(cellA[1]), columnNumber(cellB[1]));
    const r1 = Math.min(Number(cellA[2]), Number(cellB[2]));
    const r2 = Math.max(Number(cellA[2]), Number(cellB[2]));
    if (r1 < 1 || c2 > 16384 || r2 > 1048576) return null;
    const first = `${columnLetters(c1)}${r1}`;
    const last = `${columnLetters(c2)}${r2}`;
    return first === last ? first : `${first}:${last}`;
  }
  const colA = COLUMN.exec(a);
  const colB = COLUMN.exec(b);
  if (colA && colB && parts.length === 2) {
    const c1 = Math.min(columnNumber(colA[1]), columnNumber(colB[1]));
    const c2 = Math.max(columnNumber(colA[1]), columnNumber(colB[1]));
    if (c2 > 16384) return null;
    return `${columnLetters(c1)}:${columnLetters(c2)}`;
  }
  const rowA = ROW.exec(a);
  const rowB = ROW.exec(b);
  if (rowA && rowB && parts.length === 2) {
    const r1 = Math.min(Number(rowA[1]), Number(rowB[1]));
    const r2 = Math.max(Number(rowA[1]), Number(rowB[1]));
    if (r1 < 1 || r2 > 1048576) return null;
    return `${r1}:${r2}`;
  }
  return null;
}

interface Segment {
  prefix: string;
  value: string;
}

function segments(raw: string): Segment[] | null {
  const out: Segment[] = [];
  for (const part of raw.split("/")) {
    const colon = part.indexOf(":");
    if (colon <= 0) return null;
    const value = dec(part.slice(colon + 1));
    if (value === null || value.length === 0) return null;
    out.push({ prefix: part.slice(0, colon), value });
  }
  return out.length > 0 ? out : null;
}

/** Parse the text after `#`. Never throws; an unreadable anchor is "unknown". */
export function parseObjectAnchor(raw: string): ObjectAnchor {
  const unknown: ObjectAnchor = { kind: "unknown", raw };
  const parts = segments(raw);
  if (!parts) return unknown;
  const [head, tail] = parts;
  if (parts.length > 2) return unknown;
  switch (head.prefix) {
    case "b":
      return tail ? unknown : { kind: "document.block", blockId: head.value };
    case "r": {
      if (tail) return unknown;
      const bang = head.value.lastIndexOf("!");
      if (bang <= 0) return unknown;
      const range = normalizeA1Range(head.value.slice(bang + 1));
      return range ? { kind: "spreadsheet.range", sheetId: head.value.slice(0, bang), range } : unknown;
    }
    case "n":
      return tail ? unknown : { kind: "spreadsheet.name", name: head.value };
    case "t":
      if (!tail) return { kind: "spreadsheet.table", tableId: head.value };
      return tail.prefix === "row" ? { kind: "spreadsheet.row", tableId: head.value, recordId: tail.value } : unknown;
    case "c":
      return tail ? unknown : { kind: "spreadsheet.chart", chartId: head.value };
    case "s":
      if (!tail) return { kind: "presentation.slide", slideId: head.value };
      return tail.prefix === "o" ? { kind: "presentation.shape", slideId: head.value, shapeId: tail.value } : unknown;
    case "p": {
      const page = positiveInt(head.value);
      if (page === null) return unknown;
      if (!tail) return { kind: "pdf.page", page };
      if (tail.prefix === "a") return { kind: "pdf.annotation", page, annotationId: tail.value };
      if (tail.prefix === "r") {
        const numbers = tail.value.split(",").map(finite);
        if (numbers.length !== 4 || numbers.some((n) => n === null)) return unknown;
        const [x, y, w, h] = numbers as number[];
        if (w < 0 || h < 0) return unknown;
        return { kind: "pdf.region", page, rect: [x, y, w, h] };
      }
      return unknown;
    }
    case "l": {
      if (tail) return unknown;
      const match = /^(\d{1,9})(?:-(\d{1,9}))?$/u.exec(head.value);
      if (!match) return unknown;
      const a = Number(match[1]);
      const b = match[2] === undefined ? a : Number(match[2]);
      if (a < 1 || b < 1) return unknown;
      return { kind: "code.lines", from: Math.min(a, b), to: Math.max(a, b) };
    }
    case "sym":
      return tail ? unknown : { kind: "code.symbol", symbol: head.value };
    case "run": {
      if (!tail || tail.prefix !== "out" || !/^\d{1,6}$/u.test(tail.value)) return unknown;
      return { kind: "code.output", cellId: head.value, output: Number(tail.value) };
    }
    case "i":
      return tail ? unknown : { kind: "ink.group", groupId: head.value };
    case "db":
      return tail ? unknown : { kind: "database.view", viewId: head.value };
    case "row":
      return tail ? unknown : { kind: "database.record", recordId: head.value };
    case "cf":
      return tail ? unknown : { kind: "canvas.frame", frameId: head.value };
    case "win":
      return tail ? unknown : { kind: "window.instance", instanceId: head.value };
    case "ag":
      if (!tail) return { kind: "agent.conversation", agentId: head.value };
      return tail.prefix === "cv" ? { kind: "agent.conversation", agentId: head.value, conversationId: tail.value } : unknown;
    default:
      return unknown;
  }
}

export function serializeObjectAnchor(anchor: ObjectAnchor): string {
  switch (anchor.kind) {
    case "document.block":
      return `b:${enc(anchor.blockId)}`;
    case "spreadsheet.range":
      return `r:${enc(anchor.sheetId)}!${normalizeA1Range(anchor.range) ?? enc(anchor.range)}`;
    case "spreadsheet.name":
      return `n:${enc(anchor.name)}`;
    case "spreadsheet.table":
      return `t:${enc(anchor.tableId)}`;
    case "spreadsheet.row":
      return `t:${enc(anchor.tableId)}/row:${enc(anchor.recordId)}`;
    case "spreadsheet.chart":
      return `c:${enc(anchor.chartId)}`;
    case "presentation.slide":
      return `s:${enc(anchor.slideId)}`;
    case "presentation.shape":
      return `s:${enc(anchor.slideId)}/o:${enc(anchor.shapeId)}`;
    case "pdf.page":
      return `p:${anchor.page}`;
    case "pdf.annotation":
      return `p:${anchor.page}/a:${enc(anchor.annotationId)}`;
    case "pdf.region":
      return `p:${anchor.page}/r:${anchor.rect.map(trimNumber).join(",")}`;
    case "code.lines":
      return `l:${Math.min(anchor.from, anchor.to)}-${Math.max(anchor.from, anchor.to)}`;
    case "code.symbol":
      return `sym:${enc(anchor.symbol)}`;
    case "code.output":
      return `run:${enc(anchor.cellId)}/out:${anchor.output}`;
    case "ink.group":
      return `i:${enc(anchor.groupId)}`;
    case "database.view":
      return `db:${enc(anchor.viewId)}`;
    case "database.record":
      return `row:${enc(anchor.recordId)}`;
    case "canvas.frame":
      return `cf:${enc(anchor.frameId)}`;
    case "window.instance":
      return `win:${enc(anchor.instanceId)}`;
    case "agent.conversation":
      return anchor.conversationId ? `ag:${enc(anchor.agentId)}/cv:${enc(anchor.conversationId)}` : `ag:${enc(anchor.agentId)}`;
    case "unknown":
      return anchor.raw;
  }
}

/** `mr://notebook/page#anchor` → address; null when the text is not one. */
export function parseObjectAddress(text: unknown): ObjectAddress | null {
  if (typeof text !== "string" || text.length > MAX_ADDRESS_LENGTH) return null;
  const match = /^mr:\/\/([^/#?\s]+)\/([^/#?\s]+)(?:#(\S*))?$/u.exec(text.trim());
  if (!match) return null;
  const notebookId = dec(match[1]);
  const pageId = dec(match[2]);
  if (!notebookId || !pageId || !ID.test(notebookId) || !ID.test(pageId)) return null;
  const address: ObjectAddress = { notebookId: notebookId.toLowerCase(), pageId: pageId.toLowerCase() };
  if (match[3]) address.anchor = parseObjectAnchor(match[3]);
  return address;
}

export function serializeObjectAddress(address: ObjectAddress): string {
  const base = `mr://${address.notebookId.toLowerCase()}/${address.pageId.toLowerCase()}`;
  return address.anchor ? `${base}#${serializeObjectAnchor(address.anchor)}` : base;
}

/** The canonical spelling of an address string; null when it is not an address. */
export function normalizeObjectAddress(text: unknown): string | null {
  const parsed = parseObjectAddress(text);
  return parsed ? serializeObjectAddress(parsed) : null;
}

export function objectAddressesEqual(a: ObjectAddress | string | null | undefined, b: ObjectAddress | string | null | undefined): boolean {
  const left = typeof a === "string" ? normalizeObjectAddress(a) : a ? serializeObjectAddress(a) : null;
  const right = typeof b === "string" ? normalizeObjectAddress(b) : b ? serializeObjectAddress(b) : null;
  return left !== null && left === right;
}

export function pageAddress(notebookId: string, pageId: string): ObjectAddress {
  return { notebookId: notebookId.toLowerCase(), pageId: pageId.toLowerCase() };
}

/** The page an address lives on (the address without its anchor). */
export function addressPage(address: ObjectAddress): ObjectAddress {
  return { notebookId: address.notebookId, pageId: address.pageId };
}

export function objectKindOf(address: ObjectAddress): ObjectKind {
  return address.anchor ? address.anchor.kind : "page";
}

/**
 * Places that are not pages (CONTRACTS 1, v1.4): the page part of an address
 * is a page id, or one of these words for an object of the notebook itself.
 * Page ids are UUIDs, so a word never meets one. The API's twin is
 * `workspace_objects.VIRTUAL_PLACES`.
 */
export const VIRTUAL_PLACES: Readonly<Record<string, ObjectEditorKind>> = { canvas: "canvas", agents: "agent" };

/** Whether the address names a place of the notebook that is not a page (its canvas). */
export function isVirtualPlace(address: ObjectAddress): boolean {
  return Object.hasOwn(VIRTUAL_PLACES, address.pageId);
}

/** B43: a custom agent embedded in a page (each reader's own conversation, or one shared conversation of it). */
export function agentEmbedAddress(notebookId: string, agentId: string, conversationId?: string): ObjectAddress {
  return { ...pageAddress(notebookId, "agents"), anchor: { kind: "agent.conversation", agentId, ...(conversationId ? { conversationId } : {}) } };
}

/** A frame of the notebook's canvas. */
export function canvasFrameAddress(notebookId: string, frameId: string): ObjectAddress {
  return { ...pageAddress(notebookId, "canvas"), anchor: { kind: "canvas.frame", frameId } };
}

const EDITOR_OF_PREFIX: Record<string, ObjectEditorKind> = {
  canvas: "canvas",
  document: "document",
  spreadsheet: "spreadsheet",
  presentation: "presentation",
  pdf: "pdf",
  code: "code",
  ink: "ink",
  database: "database",
  window: "window",
  agent: "agent",
};

/**
 * The editor an anchored address belongs to. A bare page address answers
 * "page": its real editor is only known once the page is resolved.
 */
export function objectEditorKindOf(address: ObjectAddress): ObjectEditorKind | null {
  // A place of the notebook that is not a page: its editor is in the address itself.
  if (isVirtualPlace(address)) return VIRTUAL_PLACES[address.pageId];
  if (!address.anchor) return "page";
  if (address.anchor.kind === "unknown") return null;
  return EDITOR_OF_PREFIX[address.anchor.kind.split(".")[0]] ?? null;
}

/** Word block address. */
export function documentBlockAddress(notebookId: string, pageId: string, blockId: string): ObjectAddress {
  return { ...pageAddress(notebookId, pageId), anchor: { kind: "document.block", blockId } };
}

/** The in-app URL fragment other surfaces (links in exports, share pages) use. */
export function objectAddressHref(address: ObjectAddress, origin = ""): string {
  const anchor = address.anchor ? `#${serializeObjectAnchor(address.anchor)}` : "";
  return `${origin}/app/notebooks/${address.notebookId}?page=${address.pageId}${anchor ? `&object=${encodeURIComponent(anchor.slice(1))}` : ""}`;
}
