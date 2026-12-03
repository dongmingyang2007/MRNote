/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export type BoardElementKind = "card" | "sticky" | "shape" | "connector" | "ink" | "frame" | "group" | "text" | "smartart" | "icon" | "equation" | "image" | "block";
export type XYWH = [number, number, number, number];

export interface RichDoc {
  type: "doc";
  content?: { type: string; content?: unknown[]; text?: string }[];
}

export interface BoardElement {
  id: string;
  kind: BoardElementKind;
  xywh: XYWH;
  z: string;
  group_id: string | null;
  data: Record<string, unknown>;
  version: number;
  revision?: number;
  updated_by?: string | null;
}

export type BoardOp =
  | {
      op: "put";
      id: string;
      kind: BoardElementKind;
      xywh: XYWH;
      z: string;
      group_id?: string | null;
      data: Record<string, unknown>;
      base_version: number;
    }
  | { op: "patch"; id: string; set: BoardPatch; if_match?: BoardPatch }
  | { op: "delete"; id: string }
  | { op: "restore"; id: string };

export interface BoardPatch {
  xywh?: XYWH;
  z?: string;
  group_id?: string | null;
  data?: Record<string, unknown>;
}

export interface BoardOpResult {
  id: string;
  status: "ok" | "partial" | "conflict" | "missing";
  version?: number;
  skipped?: string[];
  /** Data keys the server's validation did not keep (written here, not stored): a key on one side only. */
  dropped?: string[];
  element?: BoardElement & { deleted?: boolean };
}

/** A sticky note's common colours (the yellow first, the new note's): the ones the colour menus put first, large (Miro's
 *  and Post-it's pastel set: yellow, orange, green, blue, violet, pink, teal, grey). */
export const STICKY_COLORS = ["#ffe58a", "#ffc2a8", "#b8e6b0", "#a9d6ff", "#d9c2ff", "#ffc4de", "#a8e6e1", "#f2f2f2"] as const;
export const SHAPE_TYPES = ["rect", "round_rect", "ellipse", "diamond", "triangle"] as const;
export type BoardShapeType = (typeof SHAPE_TYPES)[number];

/** A new shape's data: the board's own five keep their type, any other is an Office preset (the deck's full gallery);
 *  the default look. The placed shape and its preview while it is drawn out or dragged are made from the same. */
export function newShapeData(type: string): Record<string, unknown> {
  return { ...((SHAPE_TYPES as readonly string[]).includes(type) ? { type } : { preset: type }), fill: "#dbe7ff", stroke: { color: "#3b5bdb", width: 2 } };
}

export function newElementId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/gu, () => Math.floor(Math.random() * 16).toString(16));
}

/** A sticky's text as the small document the store keeps (paragraphs of plain text). */
export function docFromText(text: string): RichDoc {
  const paragraphs = text.split(/\r?\n/u);
  return {
    type: "doc",
    content: paragraphs.map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}

export function textFromDoc(doc: unknown): string {
  if (!doc || typeof doc !== "object") return "";
  const out: string[] = [];
  const walk = (node: unknown, line: string[]): void => {
    if (!node || typeof node !== "object") return;
    const record = node as { type?: string; text?: string; content?: unknown[] };
    if (record.type === "text" && typeof record.text === "string") line.push(record.text);
    else if (record.type === "hardBreak") line.push("\n");
    for (const child of record.content ?? []) walk(child, line);
  };
  for (const block of (doc as { content?: unknown[] }).content ?? []) {
    const line: string[] = [];
    walk(block, line);
    out.push(line.join(""));
  }
  return out.join("\n");
}
