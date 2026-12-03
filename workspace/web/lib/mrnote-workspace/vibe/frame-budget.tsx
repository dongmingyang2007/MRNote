"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";

export const FREEZE_AFTER_MS = 5 * 60_000;
export const MAX_LIVE = 8;
const CHECK_MS = 15_000;

interface Entry {
  inSight: boolean;
  outOfSightSince: number;
  frozen: boolean;
  freeze: () => void;
}

const live = new Map<symbol, Entry>();

/** Freeze the windows out of sight longest until at most MAX_LIVE run (tests call it too). */
export function enforceLiveBudget(): void {
  const running = [...live.values()].filter((entry) => !entry.frozen);
  let over = running.length - MAX_LIVE;
  if (over <= 0) return;
  const candidates = running.filter((entry) => !entry.inSight).sort((a, b) => a.outOfSightSince - b.outOfSightSince);
  for (const entry of candidates) {
    if (over <= 0) break;
    entry.freeze();
    over -= 1;
  }
}

/** Test hook: forget every window. */
export function __resetFrameBudgetForTests(): void {
  live.clear();
}

export function useVibeFrameBudget(getHost: () => HTMLElement | null): { readonly frozenNotice?: ReactNode } {
  const t = useTranslations("console-notebooks");
  const [frozen, setFrozen] = useState(false);
  const getHostRef = useRef(getHost);
  getHostRef.current = getHost;
  const key = useMemo(() => Symbol("vibe-window"), []);

  const freeze = useCallback(() => {
    const entry = live.get(key);
    if (entry) entry.frozen = true;
    setFrozen(true);
  }, [key]);

  useEffect(() => {
    if (!MRNOTE_WORKSPACE_ENABLED || typeof window === "undefined") return;
    const entry: Entry = { inSight: true, outOfSightSince: Date.now(), frozen: false, freeze };
    live.set(key, entry);
    let inView = true;
    let observer: IntersectionObserver | null = null;
    let observed: HTMLElement | null = null;
    const update = () => {
      const now = Date.now();
      const sight = inView && document.visibilityState === "visible";
      if (sight && !entry.inSight) {
        entry.inSight = true;
        if (entry.frozen) {
          entry.frozen = false;
          setFrozen(false);
          enforceLiveBudget();
        }
      } else if (!sight && entry.inSight) {
        entry.inSight = false;
        entry.outOfSightSince = now;
      }
    };
    const watch = () => {
      const host = getHostRef.current();
      if (host === observed) return;
      observer?.disconnect();
      observed = host;
      if (host && typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver((entries) => {
          inView = entries.some((item) => item.isIntersecting);
          update();
        });
        observer.observe(host);
      }
    };
    const tick = () => {
      watch();
      update();
      if (!entry.inSight && !entry.frozen && Date.now() - entry.outOfSightSince >= FREEZE_AFTER_MS) freeze();
    };
    watch();
    enforceLiveBudget();
    const timer = window.setInterval(tick, CHECK_MS);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      observer?.disconnect();
      live.delete(key);
    };
  }, [key, freeze]);

  return useMemo(
    () =>
      MRNOTE_WORKSPACE_ENABLED && frozen
        ? {
            frozenNotice: (
              <div data-testid="vibe-window-frozen" style={FROZEN_STYLE}>
                {t("mrnoteWorkspace.workspace.vibeFrozen")}
              </div>
            ),
          }
        : {},
    [frozen, t],
  );
}

const FROZEN_STYLE: CSSProperties = {
  display: "flex",
  height: "100%",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
  textAlign: "center",
  color: "var(--console-text-secondary)",
  fontSize: 13,
};
