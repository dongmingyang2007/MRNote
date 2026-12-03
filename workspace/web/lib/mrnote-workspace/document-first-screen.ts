/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { FIRST_SCREEN_CAP_MS, holdFirstScreen } from "./after-first-screen";

const shellHolds = new Map<string, () => void>();

/** The window's shell, about to load the editor of document `pageId`. Returns the release (safe to call twice). */
export function holdWhileDocumentEditorLoads(pageId: string): () => void {
  if (typeof window === "undefined" || !pageId) return () => undefined;
  // Two windows on one page: one hold, let go by whichever editor arrives (or by the last shell to go).
  const held = shellHolds.get(pageId);
  if (held) return held;
  const release = holdFirstScreen();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const done = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (shellHolds.get(pageId) === done) shellHolds.delete(pageId);
    release();
  };
  // The editor never came: the gate's own cap is the longest anything waits.
  timer = setTimeout(done, FIRST_SCREEN_CAP_MS);
  shellHolds.set(pageId, done);
  return done;
}

/** The editor of `pageId` holds the first screen for itself now (or needs no hold): the shell's hold ends. */
export function documentEditorHolds(pageId: string): void {
  shellHolds.get(pageId)?.();
}

export function resetDocumentFirstScreenForTest(): void {
  for (const done of [...shellHolds.values()]) done();
  shellHolds.clear();
}
