/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { parseObjectAddress, serializeObjectAddress } from "./address";

const primed = new Map<string, { width: number; height: number }>();

/** Hand over sizes by address (as written or canonical). Returns the function that takes them back. */
export function primeObjectBoxes(boxes: Readonly<Record<string, { width: number; height: number }>> | null | undefined): () => void {
  const added: string[] = [];
  for (const [text, box] of Object.entries(boxes ?? {})) {
    const address = parseObjectAddress(text);
    if (!address || !(box?.width >= 16 && box?.height >= 16)) continue;
    const key = serializeObjectAddress(address);
    primed.set(key, { width: Math.round(box.width), height: Math.round(box.height) });
    added.push(key);
  }
  return () => added.forEach((key) => primed.delete(key));
}

/** By canonical address text (serializeObjectAddress). */
export function peekPrimedObjectBox(key: string): { width: number; height: number } | null {
  return primed.get(key) ?? null;
}
