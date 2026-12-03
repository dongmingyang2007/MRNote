/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
const BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote";

/** A block of `root` that has a box: one with words when the document has any, else the first block. */
export function hasLineBox(root: Element): boolean {
  const blocks = root.querySelectorAll(BLOCKS);
  let first: Element | null = null;
  for (const block of blocks) {
    first ??= block;
    if (!(block.textContent ?? "").trim()) continue;
    const rects = block.getClientRects();
    for (let index = 0; index < rects.length; index += 1) if (rects[index].height > 0 && rects[index].width > 0) return true;
    // The first block with words is the first line: it has no box yet.
    return false;
  }
  if (!first) return false;
  const rects = first.getClientRects();
  for (let index = 0; index < rects.length; index += 1) if (rects[index].height > 0) return true;
  return false;
}

/**
 * Call `painted` once, two frames after a line box is first seen in `root`.
 * Returns a cancel (nothing is called after it).
 */
export function whenFirstLinePainted(root: Element, painted: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  let cancelled = false;
  let frame = 0;
  const next = (run: () => void) => {
    frame = window.requestAnimationFrame(run);
  };
  const look = () => {
    if (cancelled) return;
    if (!root.isConnected || !hasLineBox(root)) {
      next(look);
      return;
    }
    // Seen in this frame's layout: painted by the end of the next one.
    next(() => next(() => {
      if (!cancelled) painted();
    }));
  };
  next(look);
  return () => {
    cancelled = true;
    window.cancelAnimationFrame(frame);
  };
}
