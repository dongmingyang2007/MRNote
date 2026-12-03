/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

import { PAGED_HISTORY_APPLIED_META } from "@/lib/collab/paged-history-meta";

export interface EmbedUndoEffect {
  /** Take the change back (the document's Undo took its block out). False: it was left as it was (it is still made). */
  undo(): Promise<boolean>;
  /** Make it again (Redo brought the block back). False: it was not made again (it is still taken back). */
  redo(): Promise<boolean>;
}

type Entry = { effect: EmbedUndoEffect; state: "done" | "undone"; busy: Promise<void> | null };
const effects = new Map<string, Entry>();
const changeListeners = new Set<(address: string, direction: "undo" | "redo") => void>();

/** Told after an effect changed something outside the document (what a host caches about those objects is stale). */
export function onEmbedUndoEffect(listener: (address: string, direction: "undo" | "redo") => void): () => void {
  changeListeners.add(listener);
  return () => { changeListeners.delete(listener); };
}

/** Register what the step that puts `address` in a document did outside it. The newest registration of an address wins. */
export function registerEmbedUndoEffect(address: string, effect: EmbedUndoEffect): () => void {
  const entry: Entry = { effect, state: "done", busy: null };
  effects.set(address, entry);
  return () => { if (effects.get(address) === entry) effects.delete(address); };
}

/** Whether an effect is registered for `address`, and its state (tests, diagnostics). */
export function embedUndoEffectState(address: string): "done" | "undone" | null {
  return effects.get(address)?.state ?? null;
}

/** Resolves once every effect running now has finished (tests). */
export async function embedUndoEffectsSettled(): Promise<void> {
  await Promise.all([...effects.values()].map((entry) => entry.busy ?? Promise.resolve()));
}

function run(address: string, direction: "undo" | "redo"): void {
  const entry = effects.get(address);
  if (!entry) return;
  const wanted = direction === "undo" ? "done" : "undone";
  if (entry.state !== wanted) return;
  // Taken as done at once (a second Undo of the same block while this one runs is not a second effect) ...
  entry.state = direction === "undo" ? "undone" : "done";
  const previous = entry.busy ?? Promise.resolve();
  // ... one after the other (an Undo and a quick Redo reach the file in that order) ...
  const next = previous
    .then(() => (direction === "undo" ? entry.effect.undo() : entry.effect.redo()))
    .catch((error) => { console.warn("[mrnote-workspace] an embed's undo effect failed", address, error); return false; })
    .then((changed) => {
      // ... and put back when the effect left things as they were: the change is still made (or still taken back).
      if (!changed) entry.state = wanted;
      else changeListeners.forEach((listener) => { try { listener(address, direction); } catch { /* a host's cache only */ } });
      if (entry.busy === next) entry.busy = null;
    });
  entry.busy = next;
}

/** How many blocks of each registered address `doc` holds (blocks only: an embed is never inside a text block). */
function countRegistered(doc: ProseMirrorNode): Map<string, number> {
  const counts = new Map<string, number>();
  doc.descendants((node) => {
    const address = node.attrs?.address;
    if (typeof address === "string" && effects.has(address)) counts.set(address, (counts.get(address) ?? 0) + 1);
    return !node.isTextblock;
  });
  return counts;
}

function pluginStateByKey(state: EditorState, key: string): unknown {
  const plugin = state.plugins.find((candidate) => (candidate as unknown as { key?: string }).key === key);
  return plugin ? plugin.getState(state) : undefined;
}

/** The history operation a transaction is part of, if any. */
function historyDirection(tr: Transaction, state: EditorState): "undo" | "redo" | null {
  const pm = tr.getMeta("history$") as { redo?: boolean } | undefined;
  if (pm) return pm.redo ? "redo" : "undo";
  const paged = tr.getMeta(PAGED_HISTORY_APPLIED_META) as string | undefined;
  if (paged === "undo" || paged === "redo") return paged;
  const sync = tr.getMeta("y-sync$") as { isUndoRedoOperation?: boolean } | undefined;
  if (sync?.isUndoRedoOperation) {
    const manager = (pluginStateByKey(state, "y-undo$") as { undoManager?: { undoing?: boolean; redoing?: boolean } } | undefined)?.undoManager;
    if (manager?.undoing) return "undo";
    if (manager?.redoing) return "redo";
  }
  return null;
}

const key = new PluginKey("mrEmbedUndoEffects");

/** The plugin a document editor carries for these effects (one per editor). Costs nothing while none is registered. */
export function embedUndoEffectsPlugin(): Plugin {
  // Blocks a transaction took out or put back, waiting for the history operation they belong to (the paged bridge
  // says which only after its content has landed, in the same task).
  let pending: { removed: Set<string>; added: Set<string> } | null = null;
  const changesNow = () => {
    if (!pending) {
      const opened = { removed: new Set<string>(), added: new Set<string>() };
      pending = opened;
      setTimeout(() => { if (pending === opened) pending = null; }, 0);
    }
    return pending;
  };
  const settle = (direction: "undo" | "redo") => {
    const changes = pending;
    pending = null;
    if (!changes) return;
    if (direction === "undo") changes.removed.forEach((address) => run(address, "undo"));
    else changes.added.forEach((address) => run(address, "redo"));
  };
  return new Plugin({
    key,
    appendTransaction(transactions, _oldState, newState) {
      if (effects.size === 0) return null;
      for (const tr of transactions) {
        if (tr.docChanged) {
          const before = countRegistered(tr.before);
          const after = countRegistered(tr.doc);
          for (const address of before.keys()) {
            if (!after.get(address)) {
              const open = changesNow();
              open.removed.add(address);
              open.added.delete(address);
            }
          }
          for (const address of after.keys()) {
            if (!before.get(address)) {
              const open = changesNow();
              open.added.add(address);
              open.removed.delete(address);
            }
          }
        }
        const direction = historyDirection(tr, newState);
        if (direction) settle(direction);
      }
      return null;
    },
  });
}
