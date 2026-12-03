/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";

const KEY = "mrai.mrnoteWorkspace.hostDebug";
type Switch = { marks: boolean; noAdapter: boolean; noShell: boolean; noPrefetch: boolean };
let read: Switch | null = null;

function localHost(): boolean {
  try {
    const host = window.location.hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1" || host.endsWith(".localhost") || host.endsWith(".test");
  } catch {
    return false;
  }
}

/** What the switch says (read once a page). */
export function hostLabDebug(): Switch {
  if (read) return read;
  let words = "";
  try {
    if (MRNOTE_WORKSPACE_ENABLED && typeof window !== "undefined" && localHost()) words = window.localStorage.getItem(KEY) ?? "";
  } catch {
    words = "";
  }
  const set = new Set(words.split(/\s+/).filter(Boolean));
  read = { marks: set.has("marks"), noAdapter: set.has("no-adapter"), noShell: set.has("no-shell"), noPrefetch: set.has("no-prefetch") };
  return read;
}

/** The start of a step (its mark), or null when marks are off -- then hostLabEnd does nothing. */
export function hostLabStart(step: string): number | null {
  if (!hostLabDebug().marks) return null;
  try {
    return performance.mark(`host:${step}`).startTime;
  } catch {
    return null;
  }
}





export function hostLabEnd(step: string, start: number | null, detail?: () => unknown): void {
  if (start === null) return;
  try {
    performance.measure(`host:${step}`, { start, end: performance.now(), ...(detail ? { detail: detail() } : {}) });
  } catch {
    /* no performance timeline */
  }
}

/** A layout read the host makes, timed (`read:<where>`): its measure is the layout it forced, if any. */
export function hostLabRead<T>(where: string, value: () => T, detail?: () => unknown): T {
  const start = hostLabStart(`read:${where}`);
  try {
    return value();
  } finally {
    hostLabEnd(`read:${where}`, start, detail);
  }
}

/** Tests. */
export function resetHostLabDebugForTests(): void {
  read = null;
}
