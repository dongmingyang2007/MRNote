/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { ReactNode } from "react";

export interface ReactSnapshotPortal {
  id: number;
  host: HTMLElement;
  render: () => ReactNode;
}

let portals: readonly ReactSnapshotPortal[] = [];
const listeners = new Set<() => void>();
let renderers = 0;
let seq = 0;

/** Draw `render()` in `host` through the page's React tree. Null: no tree is listening. */
export function mountReactSnapshot(host: HTMLElement, render: () => ReactNode): (() => void) | null {
  if (renderers === 0) return null;
  const entry: ReactSnapshotPortal = { id: ++seq, host, render };
  portals = [...portals, entry];
  listeners.forEach((listener) => listener());
  return () => {
    portals = portals.filter((portal) => portal !== entry);
    listeners.forEach((listener) => listener());
  };
}






export function mountReactSnapshotWhenReady(host: HTMLElement, render: () => ReactNode, waiting: () => void): () => void {
  const now = mountReactSnapshot(host, render);
  if (now) return now;
  waiting();
  let dispose: (() => void) | null = null;
  let gone = false;
  const ready = () => {
    if (gone || dispose) return;
    rendererWaiters.delete(ready);
    host.replaceChildren();
    host.className = host.className.replace(/\bmr-snapshot__text\b/u, "mr-snapshot__element").trim();
    dispose = mountReactSnapshot(host, render);
  };
  rendererWaiters.add(ready);
  return () => {
    gone = true;
    rendererWaiters.delete(ready);
    dispose?.();
  };
}

/** Waiting for a tree to listen (mountReactSnapshotWhenReady). */
const rendererWaiters = new Set<() => void>();

export function subscribeReactSnapshots(listener: () => void): () => void {
  listeners.add(listener);
  renderers += 1;
  if (rendererWaiters.size) queueMicrotask(() => [...rendererWaiters].forEach((ready) => ready()));
  return () => {
    listeners.delete(listener);
    renderers -= 1;
  };
}

export function reactSnapshotPortals(): readonly ReactSnapshotPortal[] {
  return portals;
}
