"use client";

import { useCallback, useMemo, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { apiPost } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";

export interface VibeFrameLeaveProps {
  readonly onLeave?: () => void;
  readonly leftNotice?: ReactNode;
}

/** Revoke the window's grants on the server; a window that is only a preview has none. */
export async function reportVibeWindowLeft(pageId: string): Promise<void> {
  if (!pageId || pageId.startsWith("preview:")) return;
  await apiPost(`/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/left`, {});
}

export function useVibeFrameLeave(pageId: string): VibeFrameLeaveProps {
  const t = useTranslations("console-notebooks");
  const reported = useRef(false);
  const onLeave = useCallback(() => {
    if (reported.current) return;
    reported.current = true;
    void reportVibeWindowLeft(pageId).catch(() => undefined);
  }, [pageId]);
  return useMemo(
    () =>
      MRNOTE_WORKSPACE_ENABLED
        ? {
            onLeave,
            leftNotice: (
              <div
                role="alert"
                data-testid="vibe-window-left"
                style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", color: "var(--console-text-secondary)", fontSize: 13, lineHeight: 1.6 }}
              >
                {t("mrnoteWorkspace.workspace.vibeLeft")}
              </div>
            ),
          }
        : {},
    [onLeave, t],
  );
}

/** How long a window must be in view before its first document read is let through. */
export const VIBE_READ_GATE_VISIBLE_MS = 1000;

export function useVibeReadGate(getIframe: () => HTMLIFrameElement | null): (() => Promise<void>) | undefined {
  const state = useRef<{ open: boolean; waiters: Array<() => void>; started: boolean; stop: (() => void) | null }>({ open: false, waiters: [], started: false, stop: null });
  const getIframeRef = useRef(getIframe);
  getIframeRef.current = getIframe;
  const open = useCallback(() => {
    const current = state.current;
    if (current.open) return;
    current.open = true;
    current.stop?.();
    const waiters = current.waiters.splice(0);
    for (const resolve of waiters) resolve();
  }, []);
  const start = useCallback(() => {
    const current = state.current;
    if (current.started || typeof window === "undefined") return;
    current.started = true;
    let timer: number | null = null;
    let frame = 0;
    let observer: IntersectionObserver | null = null;
    let inView = false;
    const arm = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      if (inView && document.visibilityState === "visible") timer = window.setTimeout(open, VIBE_READ_GATE_VISIBLE_MS);
    };
    // the person clicked or tabbed into the window: the page loses the focus to the frame
    const onBlur = () => {
      const iframe = getIframeRef.current();
      if (iframe && document.activeElement === iframe) open();
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", arm);
    const watch = () => {
      const iframe = getIframeRef.current();
      if (!iframe) {
        frame = window.requestAnimationFrame(watch);
        return;
      }
      if (typeof IntersectionObserver !== "function") {
        inView = true;
        arm();
        return;
      }
      observer = new IntersectionObserver((entries) => {
        inView = entries.some((entry) => entry.intersectionRatio >= 0.5);
        arm();
      }, { threshold: [0, 0.5, 1] });
      observer.observe(iframe);
    };
    watch();
    current.stop = () => {
      if (timer !== null) window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", arm);
    };
  }, [open]);
  const gate = useCallback(() => {
    const current = state.current;
    if (current.open) return Promise.resolve();
    start();
    return new Promise<void>((resolve) => current.waiters.push(resolve));
  }, [start]);
  return MRNOTE_WORKSPACE_ENABLED ? gate : undefined;
}
