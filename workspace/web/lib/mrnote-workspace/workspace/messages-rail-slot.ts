/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useSyncExternalStore } from "react";

let slot: HTMLElement | null = null;
/** The surface drawn in the slot; a second Messages window keeps its own list. */
let holders: readonly symbol[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function offerMessagesRailSlot(element: HTMLElement | null): void {
  if (slot === element) return;
  slot = element;
  emit();
}

/** A Messages surface in a window asks for the slot; returns its way out. */
export function claimMessagesRailSlot(holder: symbol): () => void {
  holders = [...holders, holder];
  emit();
  return () => {
    holders = holders.filter((entry) => entry !== holder);
    emit();
  };
}

/** The slot, for the surface that holds it (the first still open). */
export function useMessagesRailSlot(holder: symbol): HTMLElement | null {
  return useSyncExternalStore(
    subscribe,
    () => (holders[0] === holder ? slot : null),
    () => null,
  );
}

/** Whether a Messages window is there to fill the slot. */
export function useMessagesRailFilled(): boolean {
  return useSyncExternalStore(subscribe, () => holders.length > 0, () => false);
}
