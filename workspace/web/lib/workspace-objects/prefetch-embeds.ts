/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { hostLabDebug } from "./host-lab-debug";
import { resolveObjects } from "./resolve";

const EMBED_TYPES = new Set(["mrCoedit", "mrMirror"]);
/** At most this many embeds asked for at once (a long document's first screens; the rest as their blocks come). */
export const PREFETCH_MOST = 40;
const asked = new Set<string>();

/** The embeds' addresses in a document body, in document order (at most PREFETCH_MOST). */
export function embedAddressesOf(content: unknown, most = PREFETCH_MOST): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown, depth: number): void => {
    if (out.length >= most || depth > 12 || !node || typeof node !== "object") return;
    const { type, attrs, content: children } = node as { type?: unknown; attrs?: { address?: unknown }; content?: unknown };
    if (typeof type === "string" && EMBED_TYPES.has(type) && typeof attrs?.address === "string" && attrs.address && !seen.has(attrs.address)) {
      seen.add(attrs.address);
      out.push(attrs.address);
    }
    if (Array.isArray(children)) for (const child of children) walk(child, depth + 1);
  };
  walk(content, 0);
  return out;
}

/** Resolve a document's embeds now, in one batch (never throws; what was asked in this tab already is skipped). */
export function prefetchEmbeds(content: unknown): void {
  // (the lab's A/B switch, local hosts only: the opening without the prefetch)
  if (hostLabDebug().noPrefetch) return;
  const fresh = embedAddressesOf(content).filter((address) => !asked.has(address));
  if (fresh.length === 0) return;
  for (const address of fresh) asked.add(address);
  void resolveObjects(fresh).catch(() => {
    for (const address of fresh) asked.delete(address);
  });
}

export function resetPrefetchEmbedsForTest(): void {
  asked.clear();
}
