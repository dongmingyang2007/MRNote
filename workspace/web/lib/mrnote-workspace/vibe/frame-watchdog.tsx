"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { VIBE_BEAT } from "@/lib/vibe-window/build-widget-html";

export const SILENT_MS = 10_000;
export const LONG_TASK_MS = 5_000;
/** A running mark older than this belongs to a page that stopped keeping time. */
export const STALE_MS = 15_000;
/** How long a stop or a death is remembered. */
export const REMEMBER_MS = 24 * 60 * 60 * 1000;
const TICK_MS = 1_000;
/** The host's own clock jumped by this much: the page itself was held (WebKit), so silence proves nothing. */
const HOST_HELD_MS = 3_000;

/** The window's own secondary button (VibeWindow SECONDARY_BUTTON_STYLE). */
const RUN_BUTTON_STYLE = {
  display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, borderRadius: 6, padding: "6px 12px", cursor: "pointer",
  border: "1px solid var(--border, rgba(127,127,127,0.35))", background: "transparent", color: "inherit",
} as const;

const RUNNING = "mrai.vibe.running:";
const STOPPED = "mrai.vibe.stopped:";
const TAB = Math.random().toString(36).slice(2, 10);

type Stop = "unresponsive" | "froze_last_time";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Whether this window (by key) died running in another page, or was stopped, within REMEMBER_MS. */
export function vibeWindowFrozeBefore(key: string, now = Date.now()): boolean {
  const store = storage();
  if (!store) return false;
  const stopped = Number(store.getItem(STOPPED + key));
  if (stopped && now - stopped < REMEMBER_MS) return true;
  for (let index = 0; index < store.length; index += 1) {
    const name = store.key(index);
    if (!name || !name.startsWith(`${RUNNING}${key}|`) || name.endsWith(`|${TAB}`)) continue;
    const at = Number(store.getItem(name));
    if (at && now - at > STALE_MS && now - at < REMEMBER_MS) return true;
  }
  return false;
}

/** The watch key of a window: its page and its source (FNV-1a; a changed source is another window). */
export function vibeWatchKey(pageId: string, source: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${pageId}:${(hash >>> 0).toString(36)}`;
}

/** Forget that this window froze or was stopped (the person chose to run it). */
export function forgetVibeWindowFreeze(key: string): void {
  const store = storage();
  if (!store) return;
  store.removeItem(STOPPED + key);
  const names: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const name = store.key(index);
    if (name && name.startsWith(`${RUNNING}${key}|`)) names.push(name);
  }
  for (const name of names) store.removeItem(name);
}

export interface VibeFrameWatchdog {
  /** Shown in the frame's place while the window is stopped (SandboxedExtensionFrame `stoppedNotice`). */
  readonly stoppedNotice?: ReactNode;
}

/**
 * Watch one window frame. `key` is the window's identity and source (`<page>:<source hash>`); null
 * turns the watch off. `getIframe` returns the frame while it is mounted.
 */
export function useVibeFrameWatchdog(key: string | null, getIframe: () => HTMLIFrameElement | null): VibeFrameWatchdog {
  const t = useTranslations("console-notebooks");
  const active = MRNOTE_WORKSPACE_ENABLED && Boolean(key);
  const [stop, setStop] = useState<Stop | null>(() => (active && key && vibeWindowFrozeBefore(key) ? "froze_last_time" : null));
  const getIframeRef = useRef(getIframe);
  getIframeRef.current = getIframe;

  useEffect(() => {
    setStop(active && key && vibeWindowFrozeBefore(key) ? "froze_last_time" : null);
  }, [active, key]);

  useEffect(() => {
    if (!active || !key || stop !== null || typeof window === "undefined") return;
    const store = storage();
    const mark = `${RUNNING}${key}|${TAB}`;
    const keepMark = () => {
      try {
        if (document.visibilityState === "visible") store?.setItem(mark, String(Date.now()));
        // a hidden page's timers are slowed: its mark would go stale with the page alive
        else store?.removeItem(mark);
      } catch {
        /* storage full or refused: the watch goes on without the mark */
      }
    };
    const dropMark = () => {
      try {
        store?.removeItem(mark);
      } catch {
        /* nothing to drop */
      }
    };
    const halt = () => {
      dropMark();
      try {
        store?.setItem(STOPPED + key, String(Date.now()));
      } catch {
        /* remembered for this page only */
      }
      setStop("unresponsive");
    };
    let lastBeat = Date.now();
    let lastTick = Date.now();
    let inView = true;
    let observed: HTMLIFrameElement | null = null;
    let observer: IntersectionObserver | null = null;
    const watchView = (iframe: HTMLIFrameElement | null) => {
      if (iframe === observed) return;
      observer?.disconnect();
      observer = null;
      observed = iframe;
      // a new frame (its document rebuilt) starts its own time
      lastBeat = Date.now();
      if (iframe && typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver((entries) => {
          inView = entries.some((entry) => entry.intersectionRatio > 0);
        });
        observer.observe(iframe);
      }
    };
    const onMessage = (event: MessageEvent) => {
      const iframe = getIframeRef.current();
      if (!iframe || event.source !== iframe.contentWindow) return;
      const data = event.data as { type?: unknown; longest?: unknown } | null;
      if (!data || data.type !== VIBE_BEAT) return;
      lastBeat = Date.now();
      if (typeof data.longest === "number" && data.longest >= LONG_TASK_MS) halt();
    };
    const onVisibility = () => {
      // time while hidden is not the window's
      lastBeat = Date.now();
      keepMark();
    };
    const tick = () => {
      const now = Date.now();
      const held = now - lastTick > HOST_HELD_MS;
      lastTick = now;
      keepMark();
      const current = getIframeRef.current();
      // a frame taken out (stopped, rebuilt) is not watched; the next one is, once it has loaded
      const iframe = current && current.isConnected ? current : null;
      watchView(iframe);
      if (!iframe || held || document.visibilityState !== "visible" || !inView) {
        lastBeat = now;
        return;
      }
      if (now - lastBeat >= SILENT_MS) halt();
    };
    keepMark();
    window.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", dropMark);
    window.addEventListener("pageshow", keepMark);
    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearInterval(timer);
      observer?.disconnect();
      window.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", dropMark);
      window.removeEventListener("pageshow", keepMark);
      dropMark();
    };
  }, [active, key, stop]);

  const run = useCallback(() => {
    if (key) forgetVibeWindowFreeze(key);
    setStop(null);
  }, [key]);

  return useMemo(
    () =>
      active && stop
        ? {
            stoppedNotice: (
              <div
                role="alert"
                data-testid="vibe-window-stopped"
                data-stop={stop}
                style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", color: "var(--console-text-secondary)", fontSize: 13, lineHeight: 1.6 }}
              >
                <span>{t(stop === "unresponsive" ? "mrnoteWorkspace.workspace.vibeUnresponsive" : "mrnoteWorkspace.workspace.vibeFrozeBefore")}</span>
                <button type="button" style={RUN_BUTTON_STYLE} data-testid="vibe-window-run" onClick={run}>
                  {t("mrnoteWorkspace.workspace.vibeRunWindow")}
                </button>
              </div>
            ),
          }
        : {},
    [active, stop, run, t],
  );
}
