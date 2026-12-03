/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiPost } from "@/lib/api";
import { LIBRARY_VISITED_EVENT } from "@/lib/mrnote-workspace/workspace/library";

const DWELL_MS = 3_000;
const AGAIN_MS = 10 * 60_000;
const told = new Map<string, number>();

// Unlike a counted view it is the reader's own (never shown to anyone else), so it is kept whatever page analytics say.
const VISIT_DWELL_MS = 1_000;
const VISIT_AGAIN_MS = 60_000;
const visited = new Map<string, number>();
let installed = false;

function focusedPage(): string | null {
  if (typeof document === "undefined" || document.visibilityState !== "visible") return null;
  const focused = document.querySelector<HTMLElement>('.wm-window[data-focused="true"][data-page-id]');
  return focused?.dataset.pageId ?? null;
}

export function installPageViewTracking(now: () => number = Date.now): () => void {
  if (installed || typeof window === "undefined") return () => undefined;
  installed = true;
  let current: string | null = null;
  let since = 0;
  const tick = () => {
    const page = focusedPage();
    const at = now();
    if (page !== current) {
      current = page;
      since = at;
      return;
    }
    if (!page || at - since < VISIT_DWELL_MS) return;
    if (at - (visited.get(page) ?? -Infinity) >= VISIT_AGAIN_MS) {
      visited.set(page, at);
      void apiPost(`/api/v1/mrnote-workspace/library/visits/${encodeURIComponent(page)}`, {})
        .then(() => window.dispatchEvent(new CustomEvent(LIBRARY_VISITED_EVENT, { detail: { pageId: page } })))
        .catch(() => undefined);
    }
    if (at - since < DWELL_MS) return;
    if (at - (told.get(page) ?? -Infinity) < AGAIN_MS) return;
    told.set(page, at);
    void apiPost(`/api/v1/mrnote-workspace/pages/${encodeURIComponent(page)}/viewed`, {}).catch(() => undefined);
  };
  const timer = window.setInterval(tick, 1_000);
  document.addEventListener("visibilitychange", tick);
  return () => {
    installed = false;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}

/** The account preference both switches read and write ("Record my page views"; on unless turned off). */
export const PRIVACY_PREFERENCE = "/api/v1/me/ui-preferences/privacy";
