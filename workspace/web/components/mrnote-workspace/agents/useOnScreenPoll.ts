"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

import { useDocumentVisible } from "@/components/notebook/agent-v2/useConversationDocumentAutoOpen";

export const POLL_BUSY_MS = 6000;
export const POLL_IDLE_MS = 30000;

/** Whether `element` is laid out and intersects the viewport (a tab kept mounted behind another is not). */
function useOnScreen(ref: RefObject<HTMLElement | null>): RefObject<boolean> {
  const onScreen = useRef(true);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      onScreen.current = Boolean(entry?.isIntersecting);
      element.dispatchEvent(new Event("mrai:onscreen-change"));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return onScreen;
}

/**
 * Calls `load` (which resolves when its requests are back) now, then again while `ref`'s element is on screen:
 * `busy ? busyMs : idleMs` after the last round came back. Returns `refresh`, which runs a round now unless one is out.
 */
export function useOnScreenPoll(
  ref: RefObject<HTMLElement | null>,
  load: () => Promise<unknown>,
  { busy, enabled = true, busyMs = POLL_BUSY_MS, idleMs = POLL_IDLE_MS }: { busy: boolean; enabled?: boolean; busyMs?: number; idleMs?: number },
): () => void {
  const visible = useDocumentVisible();
  const onScreen = useOnScreen(ref);
  const inFlight = useRef(false);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  const refresh = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    void loadRef.current().catch(() => undefined).finally(() => { inFlight.current = false; });
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    if (!visible) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const schedule = () => {
      timer = setTimeout(() => {
        if (stopped) return;
        if (onScreen.current && !inFlight.current) refresh();
        schedule();
      }, busy ? busyMs : idleMs);
    };
    schedule();
    // back on screen (a tab brought to the front): refresh at once
    const element = ref.current;
    const onChange = () => { if (onScreen.current) refresh(); };
    element?.addEventListener("mrai:onscreen-change", onChange);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      element?.removeEventListener("mrai:onscreen-change", onChange);
    };
  }, [enabled, visible, busy, busyMs, idleMs, refresh, onScreen, ref, load]);
  return refresh;
}
