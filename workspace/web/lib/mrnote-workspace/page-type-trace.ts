/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export const PAGE_TYPE_TRACE_KEY = "mrai:mrnote-workspace:trace-page-type";

type TraceEntry = { t: number; event: string } & Record<string, unknown>;

let on: boolean | null = null;

export function pageTypeTraceOn(): boolean {
  if (on === null) {
    try { on = typeof window !== "undefined" && window.localStorage.getItem(PAGE_TYPE_TRACE_KEY) === "1"; } catch { on = false; }
  }
  return on;
}

/** Times are `performance.now()` (ms since navigation start), the clock resource timings use. */
export function tracePageType(event: string, detail?: Record<string, unknown>): void {
  if (!pageTypeTraceOn()) return;
  const entry: TraceEntry = { t: Math.round(performance.now() * 10) / 10, event, ...detail };
  const host = window as unknown as { __mrPageTypeTrace?: TraceEntry[] };
  (host.__mrPageTypeTrace ??= []).push(entry);
  try { performance.mark(`mr:page-type:${event}`, { detail: entry }); } catch { /* an older engine: the list above is the record */ }
}

/** The caller's stack, without this module's own frames, when the trace is on. */
export function pageTypeTraceStack(): string | undefined {
  if (!pageTypeTraceOn()) return undefined;
  return (new Error().stack ?? "").split("\n").slice(2, 12).map((line) => line.trim()).join(" | ");
}

export function resetPageTypeTraceForTest(): void { on = null; }
