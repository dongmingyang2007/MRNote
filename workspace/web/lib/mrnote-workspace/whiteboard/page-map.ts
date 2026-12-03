/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { BoardElement, BoardOp } from "./model";
import type { BoardStore } from "./store";
import { keyBetween } from "./z-key";

export type PageCardView = "card" | "embed";

export interface PageCardPlace {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly view: PageCardView;
  /** Put there by "Expand sub-pages" from this parent (collapse takes back only these). */
  readonly expandedFrom?: string;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PageTreeNode {
  readonly id: string;
  readonly children?: readonly PageTreeNode[];
}

export const PAGE_CARD_SIZE = { card: { w: 240, h: 132 }, embed: { w: 420, h: 520 } } as const;
const COLUMN_GAP = 96;
const ROW_GAP = 24;

interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type Places = Readonly<Record<string, PageCardPlace>>;

/** One step of this device's undo: the places before and after. */
interface Step {
  readonly before: Places;
  readonly after: Places;
}

export class PageMapStore {
  private places: Places;
  private readonly listeners = new Set<() => void>();
  private undoStack: Step[] = [];
  private redoStack: Step[] = [];

  constructor(
    private readonly notebookId: string,
    private readonly storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null,
  ) {
    this.places = this.read();
  }

  private key(): string {
    return `mrai.mrnote-workspace.canvas.page-map.${this.notebookId}`;
  }

  private read(): Places {
    try {
      const raw = this.storage?.getItem(this.key());
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (!parsed || typeof parsed !== "object") return {};
      const out: Record<string, PageCardPlace> = {};
      for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
        const place = value as Partial<PageCardPlace>;
        if ([place.x, place.y, place.w, place.h].every((n) => typeof n === "number" && Number.isFinite(n)) && (place.view === "card" || place.view === "embed")) {
          out[id] = place as PageCardPlace;
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  private write(): void {
    try {
      this.storage?.setItem(this.key(), JSON.stringify(this.places));
    } catch {
      // private mode: for this visit
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  all(): Places {
    return this.places;
  }

  get(pageId: string): PageCardPlace | undefined {
    return this.places[pageId];
  }

  /** One user action (put, move, resize, change view, take away): one step of the undo. `null` takes a card away. */
  perform(changes: Readonly<Record<string, PageCardPlace | null>>): void {
    const before = this.places;
    const after: Record<string, PageCardPlace> = { ...before };
    for (const [id, place] of Object.entries(changes)) {
      if (place) after[id] = place;
      else delete after[id];
    }
    this.undoStack.push({ before, after });
    this.redoStack = [];
    this.set(after);
  }

  /** Pages gone from the notebook (deleted, no longer readable) drop out, not as a step of the undo. */
  forget(pageIds: Iterable<string>): void {
    const gone = new Set(pageIds);
    if (![...gone].some((id) => id in this.places)) return;
    this.set(Object.fromEntries(Object.entries(this.places).filter(([id]) => !gone.has(id))));
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  undo(): void {
    const step = this.undoStack.pop();
    if (!step) return;
    this.redoStack.push(step);
    this.set(step.before);
  }

  redo(): void {
    const step = this.redoStack.pop();
    if (!step) return;
    this.undoStack.push(step);
    this.set(step.after);
  }

  private set(next: Places): void {
    this.places = next;
    this.write();
    this.listeners.forEach((listener) => listener());
  }
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Where a parent's children go (once): a mind map to the parent's right, one column a level, siblings 24 apart in
 * the tree's order, each subtree centred on its parent, the whole centred on the parent's middle; a column moved
 * down past anything on the canvas it would cover. Pages already placed (`placed`) keep their place and are skipped
 * (their own children are laid out from their slot). Depth: `depth` levels (1: the children only).
 */
export function layoutChildTree(
  parent: Rect,
  children: readonly PageTreeNode[],
  options: { depth: number; occupied: readonly Rect[]; placed: ReadonlySet<string>; size?: { w: number; h: number } },
): Record<string, Rect> {
  const size = options.size ?? PAGE_CARD_SIZE.card;
  const out: Record<string, Rect> = {};
  const taken: Rect[] = [...options.occupied];
  // the height a subtree needs (its cards stacked, or its children's, whichever is taller)
  const need = (node: PageTreeNode, level: number): number => {
    const kids = level < options.depth ? (node.children ?? []) : [];
    const own = size.h;
    if (!kids.length) return own;
    const sum = kids.reduce((total, kid) => total + need(kid, level + 1), 0) + ROW_GAP * (kids.length - 1);
    return Math.max(own, sum);
  };
  const place = (nodes: readonly PageTreeNode[], from: Rect, level: number) => {
    if (!nodes.length || level > options.depth) return;
    const heights = nodes.map((node) => need(node, level));
    const total = heights.reduce((a, b) => a + b, 0) + ROW_GAP * (nodes.length - 1);
    const x = Math.round(from.x + from.width + COLUMN_GAP);
    let top = Math.round(from.y + from.height / 2 - total / 2);
    // the column as a whole moves down past what it would cover
    const column: Rect = { x, y: top, width: size.w, height: total };
    for (let guard = 0; guard < 200 && taken.some((rect) => overlaps(rect, column)); guard += 1) {
      const blocker = taken.filter((rect) => overlaps(rect, { ...column, y: top })).reduce((low, rect) => Math.max(low, rect.y + rect.height), top);
      if (blocker === top) break;
      top = blocker + ROW_GAP;
      (column as { y: number }).y = top;
    }
    nodes.forEach((node, index) => {
      const slotTop = top + heights.slice(0, index).reduce((a, b) => a + b + ROW_GAP, 0);
      const rect: Rect = { x, y: Math.round(slotTop + heights[index]! / 2 - size.h / 2), width: size.w, height: size.h };
      if (!options.placed.has(node.id)) {
        out[node.id] = rect;
        taken.push(rect);
      }
      place(node.children ?? [], rect, level + 1);
    });
  };
  place(children, parent, 1);
  return out;
}


// A sub-page card is a `card` element of the shared board (address mr://<notebook>/<page>, data.page_view "card" |
// "embed", data.expanded_from the page it was expanded from), so every device and every member sees the same map,
// through the board's ops, undo and room. This adapter gives the layer the same face PageMapStore had.


function pageOfCard(element: BoardElement | undefined, notebookId: string): string | null {
  if (!element || element.kind !== "card" || (element.data.page_view !== "card" && element.data.page_view !== "embed")) return null;
  const match = /^mr:\/\/([^/#]+)\/([^/#?]+)$/u.exec(String(element.data.address ?? ""));
  return match && match[1] === notebookId ? (match[2] as string) : null;
}

/** Whether a board element is a sub-page card (drawn by PageCards, not as an object card). */
export function isPageCardElement(element: BoardElement | undefined): boolean {
  return Boolean(element && element.kind === "card" && (element.data.page_view === "card" || element.data.page_view === "embed"));
}

export class SharedPageMap {
  // keyed on the board's order: the store makes it anew on every change (a move, a patch, a put, a delete), so the map
  // is read again exactly then -- no listener of its own to lose (React's development double effects did)
  private cache: { order: readonly string[]; places: Places; ids: Map<string, string> } | null = null;

  constructor(
    private readonly store: BoardStore,
    private readonly notebookId: string,
    private readonly newId: () => string,
  ) {}

  /** (Nothing held: kept for the layer's cleanup.) */
  dispose(): void {}

  private read(): { places: Places; ids: Map<string, string> } {
    const order = this.store.order();
    if (this.cache && this.cache.order === order) return this.cache;
    const places: Record<string, PageCardPlace> = {};
    const ids = new Map<string, string>();
    for (const id of order) {
      const element = this.store.get(id);
      const pageId = pageOfCard(element, this.notebookId);
      if (!element || !pageId || ids.has(pageId)) continue;
      const [x, y, w, h] = element.xywh;
      ids.set(pageId, id);
      places[pageId] = {
        x,
        y,
        w,
        h,
        view: element.data.page_view === "embed" ? "embed" : "card",
        ...(typeof element.data.expanded_from === "string" ? { expandedFrom: element.data.expanded_from } : {}),
      };
    }
    this.cache = { order, places, ids };
    return this.cache;
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }

  all(): Places {
    return this.read().places;
  }

  get(pageId: string): PageCardPlace | undefined {
    return this.read().places[pageId];
  }

  /** The board element of a page's card. */
  elementOf(pageId: string): string | undefined {
    return this.read().ids.get(pageId);
  }

  private ops(changes: Readonly<Record<string, PageCardPlace | null>>): BoardOp[] {
    const { ids } = this.read();
    const order = this.store.order();
    let top = order.length ? (this.store.get(order[order.length - 1] as string)?.z ?? null) : null;
    const ops: BoardOp[] = [];
    for (const [pageId, place] of Object.entries(changes)) {
      const existing = ids.get(pageId);
      if (!place) {
        if (existing) ops.push({ op: "delete", id: existing });
        continue;
      }
      const data = { page_view: place.view, expanded_from: place.expandedFrom ?? null };
      if (existing) {
        ops.push({ op: "patch", id: existing, set: { xywh: [place.x, place.y, place.w, place.h], data } });
      } else {
        top = keyBetween(top, null);
        ops.push({
          op: "put",
          id: this.newId(),
          kind: "card",
          xywh: [place.x, place.y, place.w, place.h],
          z: top,
          group_id: null,
          data: { address: `mr://${this.notebookId}/${pageId}`, mode: "snapshot", page_view: place.view, ...(place.expandedFrom ? { expanded_from: place.expandedFrom } : {}) },
          base_version: 0,
        });
      }
    }
    return ops;
  }

  /** One step of the board's undo. */
  perform(changes: Readonly<Record<string, PageCardPlace | null>>): void {
    const ops = this.ops(changes);
    if (ops.length) this.store.perform(ops);
  }

  undo(): void {
    this.store.undo();
  }

  /** Cards of pages that are gone: taken away quietly (not a step of anyone's undo). */
  forget(pageIds: Iterable<string>): void {
    const ops = this.ops(Object.fromEntries([...pageIds].map((id) => [id, null])));
    if (ops.length) this.store.performQuiet(ops);
  }
}
