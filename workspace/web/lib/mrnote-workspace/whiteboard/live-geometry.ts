/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { XYWH } from "./model";

export class LiveGeometry {
  private readonly values = new Map<string, XYWH>();
  private readonly listeners = new Map<string, Set<() => void>>();

  get(id: string): XYWH | undefined {
    return this.values.get(id);
  }

  /** The element's geometry for this frame (rounded to whole units), or null when the gesture is over. */
  set(id: string, value: XYWH | null): void {
    const next = value ? (value.map((n) => Math.round(n)) as unknown as XYWH) : undefined;
    const now = this.values.get(id);
    if (next && now && next.every((n, i) => n === now[i])) return;
    if (!next && !now) return;
    if (next) this.values.set(id, next);
    else this.values.delete(id);
    this.listeners.get(id)?.forEach((listener) => listener());
  }

  subscribe(id: string, listener: () => void): () => void {
    let set = this.listeners.get(id);
    if (!set) {
      set = new Set();
      this.listeners.set(id, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set?.size === 0) this.listeners.delete(id);
    };
  }
}
