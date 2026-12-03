/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { compareKeys } from "./z-key";
import type { BoardDelta, BoardWriteAnswer } from "./client";
import { newElementId, type BoardElement, type BoardOp, type BoardPatch, type XYWH } from "./model";

export interface BoardTransport {
  fetch(since: number | null): Promise<BoardDelta | null>;
  write(ops: BoardOp[], mutationId: string): Promise<BoardWriteAnswer>;
}

interface UndoStep {
  forward: BoardOp[];
  inverse: BoardOp[];
  /** A step written elsewhere (the canvas AI's batch): its name. */
  label?: string;
}

const UNDO_DEPTH = 100;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function patchedElement(element: BoardElement, set: BoardPatch): BoardElement {
  const next: BoardElement = { ...element };
  if (set.xywh) next.xywh = [...set.xywh] as XYWH;
  if (set.z !== undefined) next.z = set.z;
  if (set.group_id !== undefined) next.group_id = set.group_id;
  if (set.data) {
    const data = { ...element.data };
    for (const [key, value] of Object.entries(set.data)) {
      if (value === null) delete data[key];
      else data[key] = value;
    }
    next.data = data;
  }
  return next;
}

/** The values `set` would replace, as they are on `element` (for an inverse or an if_match). */
function currentValues(element: BoardElement, set: BoardPatch): BoardPatch {
  const out: BoardPatch = {};
  if (set.xywh) out.xywh = [...element.xywh] as XYWH;
  if (set.z !== undefined) out.z = element.z;
  if (set.group_id !== undefined) out.group_id = element.group_id;
  if (set.data) {
    out.data = {};
    for (const key of Object.keys(set.data)) out.data[key] = key in element.data ? clone(element.data[key]) : null;
  }
  return out;
}

export class BoardStore {
  readonly notebookId: string;
  revision: number | null = null;
  editable = false;
  private readonly elements = new Map<string, BoardElement>();
  private readonly tombstones = new Map<string, BoardElement>();
  private readonly pending = new Map<string, number>();
  






  private readonly deferred = new Map<string, BoardElement & { deleted?: boolean }>();
  private readonly byId = new Map<string, Set<() => void>>();
  private readonly all = new Set<() => void>();
  private orderCache: string[] | null = null;
  private undoStack: UndoStep[] = [];
  private redoStack: UndoStep[] = [];
  private queue: Promise<void> = Promise.resolve();
  private syncing: Promise<void> | null = null;
  private syncAgain: "full" | "delta" | null = null;

  constructor(notebookId: string, private readonly transport: BoardTransport) {
    this.notebookId = notebookId;
  }

  // ---- reading -------------------------------------------------------------------------

  get(id: string): BoardElement | undefined {
    return this.elements.get(id);
  }

  /** Element ids in drawing order (back to front). */
  order(): string[] {
    if (!this.orderCache) {
      this.orderCache = [...this.elements.values()]
        .sort((a, b) => compareKeys(a.z, b.z) || compareKeys(a.id, b.id))
        .map((element) => element.id);
    }
    return this.orderCache;
  }

  size(): number {
    return this.elements.size;
  }

  subscribe(listener: () => void): () => void {
    this.all.add(listener);
    return () => this.all.delete(listener);
  }

  subscribeElement(id: string, listener: () => void): () => void {
    let set = this.byId.get(id);
    if (!set) this.byId.set(id, (set = new Set()));
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set?.size === 0) this.byId.delete(id);
    };
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  // ---- writing -------------------------------------------------------------------------

  /** One user action: applied now, sent as one batch, one step of this person's undo. */
  perform(forward: BoardOp[]): void {
    if (!this.editable || forward.length === 0) return;
    const inverse = this.inverseOf(forward);
    this.applyLocal(forward);
    this.undoStack.push({ forward, inverse });
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
    this.redoStack = [];
    this.send(forward);
  }

  /**
   * A change that finishes the last step when that step made `madeId` (a new sticky note's first text): applied and
   * sent, one step of the undo with the making (one undo removes the note, not first its text). Otherwise a step of
   * its own, as `perform`.
   */
  performJoined(forward: BoardOp[], madeId: string): void {
    if (!this.editable || forward.length === 0) return;
    const last = this.undoStack[this.undoStack.length - 1];
    const made = Boolean(last && this.redoStack.length === 0 && last.forward.some((op) => op.op === "put" && op.id === madeId));
    if (!last || !made) {
      this.perform(forward);
      return;
    }
    const inverse = this.inverseOf(forward);
    this.applyLocal(forward);
    last.forward = [...last.forward, ...forward];
    last.inverse = [...inverse, ...last.inverse];
    this.send(forward);
  }

  /**
   * A batch someone else applied (the server wrote it; the room brings it): not applied or sent here, but one step of
   * this person's undo -- the undo sends `inverse`, a redo `forward` again (CONTRACTS 18.5b registerExternalUndo).
   */
  recordExternal(forward: BoardOp[], inverse: BoardOp[], label?: string): void {
    if (inverse.length === 0) return;
    this.undoStack.push({ forward, inverse, label });
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
    this.redoStack = [];
    this.all.forEach((listener) => listener()); // its undo button wakes
  }

  /** A change no one asked for -- what the board learned (a card's own size) -- applied and sent, not a step of the undo. */
  performQuiet(ops: BoardOp[]): void {
    if (!this.editable || ops.length === 0) return;
    this.applyLocal(ops);
    this.send(ops);
  }

  undo(): void {
    const step = this.undoStack.pop();
    if (!step || !this.editable) return;
    this.applyLocal(step.inverse);
    this.redoStack.push(step);
    this.send(step.inverse);
  }

  redo(): void {
    const step = this.redoStack.pop();
    if (!step || !this.editable) return;
    // again what the step did, but only where the fields still hold what its undo left
    const left = new Map<string, BoardPatch>();
    for (const op of step.inverse) if (op.op === "patch") left.set(op.id, op.set);
    const again = step.forward.map((op): BoardOp =>
      op.op === "patch" && left.has(op.id) ? { op: "patch", id: op.id, set: op.set, if_match: left.get(op.id) } : op,
    );
    this.applyLocal(again);
    this.undoStack.push({ forward: again, inverse: step.inverse });
    this.send(again);
  }

  private inverseOf(ops: BoardOp[]): BoardOp[] {
    // computed against the state before `ops` are applied
    const shadow = new Map<string, BoardElement | null>();
    const read = (id: string): BoardElement | null =>
      shadow.has(id) ? (shadow.get(id) as BoardElement | null) : (this.elements.get(id) ?? null);
    const inverse: BoardOp[] = [];
    for (const op of ops) {
      const before = read(op.id);
      if (op.op === "put") {
        inverse.unshift(before ? { op: "put", id: op.id, kind: before.kind, xywh: before.xywh, z: before.z, group_id: before.group_id, data: clone(before.data), base_version: 0 } : { op: "delete", id: op.id });
        shadow.set(op.id, { id: op.id, kind: op.kind, xywh: op.xywh, z: op.z, group_id: op.group_id ?? null, data: op.data, version: 1 });
      } else if (op.op === "patch") {
        if (!before) continue;
        const after = patchedElement(before, op.set);
        inverse.unshift({ op: "patch", id: op.id, set: currentValues(before, op.set), if_match: currentValues(after, op.set) });
        shadow.set(op.id, after);
      } else if (op.op === "delete") {
        inverse.unshift({ op: "restore", id: op.id });
        shadow.set(op.id, null);
      } else {
        inverse.unshift({ op: "delete", id: op.id });
        shadow.set(op.id, this.tombstones.get(op.id) ?? null);
      }
    }
    return inverse;
  }

  private applyLocal(ops: BoardOp[]): void {
    const touched = new Set<string>();
    for (const op of ops) {
      const current = this.elements.get(op.id);
      if (op.op === "put") {
        const version = current?.version ?? this.tombstones.get(op.id)?.version ?? 0;
        this.elements.set(op.id, { id: op.id, kind: op.kind, xywh: [...op.xywh] as XYWH, z: op.z, group_id: op.group_id ?? null, data: clone(op.data), version });
        this.tombstones.delete(op.id);
      } else if (op.op === "patch") {
        if (current) this.elements.set(op.id, patchedElement(current, op.set));
      } else if (op.op === "delete") {
        if (current) {
          this.tombstones.set(op.id, current);
          this.elements.delete(op.id);
        }
      } else {
        const kept = this.tombstones.get(op.id);
        if (kept) {
          this.elements.set(op.id, kept);
          this.tombstones.delete(op.id);
        }
      }
      touched.add(op.id);
    }
    this.changed(touched);
  }

  private send(ops: BoardOp[]): void {
    // a put needs the version the server will compare: filled in when the batch leaves
    const ids = new Set(ops.map((op) => op.id));
    ids.forEach((id) => this.pending.set(id, (this.pending.get(id) ?? 0) + 1));
    const mutationId = newElementId();
    this.queue = this.queue.then(async () => {
      const wire = ops.map((op) => {
        if (op.op !== "put") return op;
        const known = this.elements.get(op.id) ?? this.tombstones.get(op.id);
        return { ...op, base_version: known && known.version > 0 ? known.version : op.base_version };
      });
      let answer: BoardWriteAnswer | null = null;
      try {
        answer = await this.transport.write(wire, mutationId);
      } catch {
        answer = null;
      }
      const settledIds: string[] = [];
      ids.forEach((id) => {
        const left = (this.pending.get(id) ?? 1) - 1;
        if (left <= 0) {
          this.pending.delete(id);
          settledIds.push(id);
        } else this.pending.set(id, left);
      });
      if (!answer) {
        // not written (offline, refused): read the server's board again
        settledIds.forEach((id) => this.deferred.delete(id));
        void this.sync(true);
        return;
      }
      const touched = new Set<string>();
      for (const result of answer.results) {
        
        // out loud, never lost in silence; the drawing keeps what was asked until the board is read again
        if (result.dropped?.length) console.error(`[canvas] the board did not store ${result.dropped.join(", ")} on ${result.id}`);
        const element = this.elements.get(result.id) ?? this.tombstones.get(result.id);
        if (result.element) {
          const { deleted, ...rest } = result.element;
          if (deleted) {
            this.elements.delete(result.id);
            this.tombstones.set(result.id, rest);
          } else {
            this.elements.set(result.id, rest);
            this.tombstones.delete(result.id);
          }
          touched.add(result.id);
        } else if (element && typeof result.version === "number") {
          element.version = result.version;
        }
      }
      // held-back news that is newer than this change's own answer: someone changed it after; theirs is the board's
      for (const id of settledIds) {
        const news = this.deferred.get(id);
        if (!news) continue;
        this.deferred.delete(id);
        const mine = answer.results.find((result) => result.id === id);
        const myVersion = typeof mine?.version === "number" ? mine.version : (this.elements.get(id) ?? this.tombstones.get(id))?.version ?? 0;
        if (news.version <= myVersion) continue;
        const { deleted, ...element } = news;
        if (deleted) {
          this.elements.delete(id);
          this.tombstones.set(id, element);
        } else {
          this.elements.set(id, element);
          this.tombstones.delete(id);
        }
        touched.add(id);
      }
      if (this.revision !== null && answer.revision === this.revision + 1) this.revision = answer.revision;
      this.changed(touched);
    });
  }

  // ---- the server's board ----------------------------------------------------------------

  /** Read what changed (everything the first time). `full`: read it all again. A read asked for
   * while one is on its way is made again after it (news may have come after the first left). */
  sync(full = false): Promise<void> {
    if (this.syncing) {
      this.syncAgain = this.syncAgain || (full ? "full" : "delta");
      return this.syncing;
    }
    this.syncing = (async () => {
      try {
        const delta = await this.transport.fetch(full ? null : this.revision);
        if (delta) this.merge(delta, full || this.revision === null);
      } catch {
        // offline: try again on the next round
      } finally {
        this.syncing = null;
        const again = this.syncAgain;
        this.syncAgain = null;
        if (again) void this.sync(again === "full");
      }
    })();
    return this.syncing;
  }

  /** Fold news from the server (a read, or the room's broadcast) into the board. */
  merge(delta: { revision: number; editable?: boolean; elements: (BoardElement & { deleted?: boolean })[]; deleted?: string[] }, whole = false): void {
    const editableBefore = this.editable;
    if (typeof delta.editable === "boolean") this.editable = delta.editable;
    const touched = new Set<string>();
    if (whole) {
      for (const id of [...this.elements.keys()]) {
        if (!this.pending.has(id) && !delta.elements.some((element) => element.id === id)) {
          this.elements.delete(id);
          touched.add(id);
        }
      }
    }
    for (const incoming of delta.elements) {
      if (this.pending.has(incoming.id)) {
        const held = this.deferred.get(incoming.id);
        if (!held || held.version < incoming.version) this.deferred.set(incoming.id, incoming);
        continue;
      }
      const { deleted, ...element } = incoming;
      if (deleted) {
        if (this.elements.delete(element.id)) touched.add(element.id);
        this.tombstones.set(element.id, element);
        continue;
      }
      const current = this.elements.get(element.id);
      // older news than what is shown (a broadcast overtaken by this browser's own answer) is not taken back
      if (current && current.version > element.version) continue;
      // nor news of a state the element had before it was deleted: a picture put (or styled) and deleted at once
      // came back from the room's late broadcast of its put or patch, its chrome and an empty frame on the canvas,
      
      const gone = current ? undefined : this.tombstones.get(element.id);
      if (gone && gone.version >= element.version) continue;
      if (current && current.version === element.version && current.z === element.z && JSON.stringify(current.xywh) === JSON.stringify(element.xywh)) continue;
      this.elements.set(element.id, element);
      touched.add(element.id);
    }
    for (const id of delta.deleted ?? []) {
      if (this.pending.has(id)) continue;
      const current = this.elements.get(id);
      if (current) {
        this.tombstones.set(id, current);
        this.elements.delete(id);
        touched.add(id);
      }
    }
    this.revision = Math.max(this.revision ?? 0, delta.revision);
    this.changed(touched);
    // whether this person may write is the board's too: told even when no element changed (an empty board's first
    // answer -- an armed tool waited for it)
    if (this.editable !== editableBefore && touched.size === 0) this.all.forEach((listener) => listener());
  }

  private changed(ids: Set<string>): void {
    if (ids.size === 0) return;
    this.orderCache = null;
    ids.forEach((id) => this.byId.get(id)?.forEach((listener) => listener()));
    this.all.forEach((listener) => listener());
  }

  /** Settled: every change sent has been answered (tests). */
  settled(): Promise<void> {
    return this.queue;
  }
}
