"use client";












/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { useTranslations } from "next-intl";

import { EmbeddedSavedWindow } from "./EmbeddedSavedWindow";
import { getObjectAdapter, type ObjectMount, type ObjectMountContext } from "@/lib/workspace-objects/adapters";
import { serializeObjectAddress, type ObjectAddress } from "@/lib/workspace-objects/address";
import { keepObjectPicture, peekObjectPicture, whenObjectPicturesLoaded } from "@/lib/workspace-objects/picture-store";
import { serverSnapshot } from "@/lib/workspace-objects/default-adapters";
import { OWN_WINDOW_INSTANCE } from "@/lib/vibe-window/embed-instance";

function instanceOf(address: ObjectAddress): string {
  return address.anchor?.kind === "window.instance" ? address.anchor.instanceId : OWN_WINDOW_INSTANCE;
}

/** At most this many AI windows run at once in one tab (CONTRACTS 17.2): a fourth started stops the one least recently used. */
export const MAX_LIVE_WINDOW_EMBEDS = 3;
const live: Array<{ id: number; stop: () => void }> = [];
let liveIds = 0;

function claimLiveSlot(stop: () => void): () => void {
  const id = (liveIds += 1);
  live.push({ id, stop });
  while (live.length > MAX_LIVE_WINDOW_EMBEDS) live.shift()?.stop();
  return () => {
    const at = live.findIndex((entry) => entry.id === id);
    if (at >= 0) live.splice(at, 1);
  };
}

/** The window was used again: it is the last to be stopped. */
function touchLiveSlot(release: (() => void) | null, stop: () => void): () => void {
  release?.();
  return claimLiveSlot(stop);
}

export function liveWindowEmbedCount(): number {
  return live.length;
}

/** The host's settings an embed follows while it is mounted (CONTRACTS 17.4, 17.8). */
interface EmbedSettings {
  readonly locked: boolean;
}

function settingsStore(initial: EmbedSettings) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: Partial<EmbedSettings>) {
      const merged = { ...value, ...next };
      if (merged.locked === value.locked) return;
      value = merged;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
type SettingsStore = ReturnType<typeof settingsStore>;

/** Lowest and highest a document embed fits its content to (17.4: at least 120 px, never taller than about a screen). */
export const WINDOW_EMBED_MIN_HEIGHT = 120;
const maxHeight = () => Math.max(WINDOW_EMBED_MIN_HEIGHT, Math.round((typeof window === "undefined" ? 900 : window.innerHeight) * 0.85));

/** Kill switch (on): a live window in a paged document is never taller than the page's body (its content scrolls inside). */
const WINDOW_FITS_THE_PAGE = true;






function pageRoom(root: HTMLElement): number {
  if (!WINDOW_FITS_THE_PAGE) return Number.POSITIVE_INFINITY;
  const style = getComputedStyle(root);
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(name));
  const page = px("--page-height-px");
  if (!(page > 0)) return Number.POSITIVE_INFINITY;
  const margins = (px("--page-margin-top") || 0) + (px("--page-margin-bottom") || 0);
  const block = root.closest<HTMLElement>(".mr-object");
  const chrome = block ? Math.max(0, block.getBoundingClientRect().height - root.getBoundingClientRect().height) : 48;
  // (a line's breath kept below it, so the next paragraph's caret still fits on the page)
  return Math.max(WINDOW_EMBED_MIN_HEIGHT, Math.floor(page - margins - chrome - 8));
}

/**
 * The live box's height in a document (17.4 "fit to content"): the window's frame says how tall its content is
 * (`mrai_widget_health.height`), the box is the window's own chrome plus that, within the bounds. Only an
 * overflowing or a clearly shorter content changes it: a window that fills its frame (100% high layouts)
 * reports the frame's own height and keeps the box it has.
 */
function useFitHeight(box: React.RefObject<HTMLDivElement | null>, enabled: boolean, onResize?: ObjectMountContext["onResize"]): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; height?: unknown } | null;
      if (data?.type !== "mrai_widget_health" || typeof data.height !== "number" || !Number.isFinite(data.height)) return;
      const root = box.current;
      if (!root) return;
      const iframe = Array.from(root.querySelectorAll("iframe")).find((item) => item.contentWindow === event.source);
      if (!iframe) return;
      const content = Math.ceil(data.height);
      const inner = iframe.clientHeight;
      if (Math.abs(content - inner) <= 2) return;
      const chrome = Math.max(0, root.clientHeight - inner);
      const next = Math.min(maxHeight(), pageRoom(root), Math.max(WINDOW_EMBED_MIN_HEIGHT, chrome + content));
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setHeight((current) => (current !== null && Math.abs(current - next) <= 2 ? current : next));
      });
    };
    window.addEventListener("message", onMessage);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("message", onMessage);
    };
  }, [box, enabled]);
  useEffect(() => {
    if (height !== null && box.current) onResize?.({ width: box.current.clientWidth, height });
  }, [box, height, onResize]);
  return enabled ? height : null;
}

 
const WINDOW_POSTER_WHILE_STARTING = true;
/** The longest the picture is kept over a window that never says it is ready. */
const POSTER_LONGEST_MS = 8000;

/**
 * The window's picture shown in its box while it starts -- the one this browser kept of it, or the server's drawing
 * of it (CONTRACTS 17.7, the export's), fetched once and kept for the next time -- and gone once the running window
 * tells it is up (its first `mrai_widget_health` message) or after POSTER_LONGEST_MS. A window was an empty box for
 * the seconds its code took to load and run.
 */
function useStartingPoster(box: React.RefObject<HTMLDivElement | null>, address: ObjectAddress, running: boolean, title: string): string | null {
  const key = serializeObjectAddress(address);
  const [src, setSrc] = useState<string | null>(null);
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!WINDOW_POSTER_WHILE_STARTING || !running) return;
    setUp(false);
    let gone = false;
    void whenObjectPicturesLoaded().then(async () => {
      if (gone) return;
      const kept = peekObjectPicture(key);
      if (kept) { setSrc(kept.src); return; }
      const width = Math.max(240, Math.round(box.current?.clientWidth || 640));
      const drawn = await serverSnapshot(address, width).catch(() => null);
      if (drawn?.type !== "image" || !drawn.src.startsWith("data:image/") || !(drawn.intrinsic.width > 0)) return;
      keepObjectPicture(key, { src: drawn.src, width: drawn.intrinsic.width, height: drawn.intrinsic.height, alt: title, version: "" });
      if (!gone) setSrc(drawn.src);
    });
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown } | null;
      if (data?.type !== "mrai_widget_health") return;
      const root = box.current;
      if (root && Array.from(root.querySelectorAll("iframe")).some((frame) => frame.contentWindow === event.source)) setUp(true);
    };
    window.addEventListener("message", onMessage);
    const longest = setTimeout(() => setUp(true), POSTER_LONGEST_MS);
    return () => {
      gone = true;
      window.removeEventListener("message", onMessage);
      clearTimeout(longest);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one address per mount
  }, [key, running]);
  return running && !up ? src : null;
}

function WindowEmbed({
  address,
  onStatus,
  onResize,
  title,
  settings,
  fitContent,
  autoStart = false,
}: {
  address: ObjectAddress;
  onStatus?: ObjectMountContext["onStatus"];
  onResize?: ObjectMountContext["onResize"];
  title: string;
  settings: SettingsStore;
  fitContent: boolean;
  /** Start at once, without the card (a slide's overlay: the person double-clicked, or the show reached it). */
  autoStart?: boolean;
}) {
  const t = useTranslations("console-notebooks");
  const { locked } = useSyncExternalStore(settings.subscribe, settings.get, settings.get);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(autoStart);
  const [hint, setHint] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const fitted = useFitHeight(box, fitContent && running, onResize);
  const poster = useStartingPoster(box, address, running, title);
  // the document this embed is in (its page): a block copied here gets this document's page grant
  const [hostPageId, setHostPageId] = useState<string | null>(null);
  useEffect(() => {
    setHostPageId(box.current?.closest("[data-page-id]")?.getAttribute("data-page-id") ?? null);
  }, [running]);
  const slot = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    slot.current = null;
    setRunning(false);
  }, []);
  useEffect(() => () => slot.current?.(), []);
  useEffect(() => {
    // started with the mount: it holds a live place as a clicked one does
    if (autoStart) slot.current = claimLiveSlot(stop);
  }, [autoStart, stop]);
  const unavailable = useCallback(() => {
    setFailed(true);
    onStatus?.("forbidden");
  }, [onStatus]);
  if (failed) {
    return (
      <div className="mr-window-embed-unavailable" role="status" data-testid="window-embed-unavailable">
        {t("vibeLibrary.sharedOpenFailed")}
      </div>
    );
  }
  if (!running) {
    // Not started yet (or stopped for another one): a single click on it starts it (CONTRACTS 17.2 a) --
    // locked, it starts as a picture of the running window that cannot be used (17.8).
    return (
      <button
        type="button"
        className="mr-window-embed-start"
        aria-label={`${t("vibeLibrary.open")}: ${title}`}
        title={t("vibeLibrary.open")}
        onClick={(event) => {
          event.stopPropagation();
          slot.current = claimLiveSlot(stop);
          setRunning(true);
        }}
        data-testid="window-embed-start"
      >
        <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="5" y="8" width="38" height="32" rx="5" />
          <path d="M5 16h38" />
          <path d="M21 23.5v9l8-4.5z" fill="currentColor" />
        </svg>
        <span className="mr-window-embed-start__title">{title || t("vibeLibrary.open")}</span>
      </button>
    );
  }
  return (
    <div
      ref={box}
      className="mr-window-embed-live"
      data-testid="window-embed-live"
      data-fit={fitted !== null ? "content" : undefined}
      data-locked={locked ? "" : undefined}
      style={fitted !== null ? { height: fitted, aspectRatio: "auto", maxHeight: "none", minHeight: WINDOW_EMBED_MIN_HEIGHT } : undefined}
      onPointerDownCapture={() => {
        slot.current = touchLiveSlot(slot.current, stop);
      }}
    >
      {/* Locked (17.8): the live window is shown, nothing in it can be reached -- no pointer, no focus, no keys. */}
      <div className="mr-window-embed-run" inert={locked}>
        <EmbeddedSavedWindow notebookId={address.notebookId} pageId={address.pageId} instance={instanceOf(address)} onUnavailable={unavailable} hostPageId={hostPageId} />
      </div>
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data URL kept in this browser, shown while the window starts
        <img className="mr-window-embed-poster" src={poster} alt="" aria-hidden="true" data-testid="window-embed-poster" />
      ) : null}
      {locked ? (
        <div
          className="mr-window-embed-shield"
          data-testid="window-embed-shield"
          onClick={(event) => {
            event.stopPropagation();
            setHint(true);
          }}
        >
          {hint ? (
            <div className="mr-window-embed-shield__hint" role="status" data-testid="window-embed-locked-hint">
              <span>{t("mrnoteWorkspace.object.lockedHint")}</span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void getObjectAdapter("window")?.reveal(address, { mode: "canvas" });
                }}
              >
                {t("mrnoteWorkspace.object.openOriginal")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function mountWindowEmbed(
  address: ObjectAddress,
  element: HTMLElement,
  context: ObjectMountContext,
  title = "",
  options: { autoStart?: boolean } = {},
): ObjectMount {
  const root = createRoot(element);
  const settings = settingsStore({ locked: context.locked === true });
  // a document fits the window's box to its content; a board card or a slide keeps its box (17.4)
  const fitContent = Boolean(element.closest(".ProseMirror"));
  const tree = (
    <WindowEmbed
      address={address}
      onStatus={context.onStatus}
      onResize={context.onResize}
      title={title}
      settings={settings}
      fitContent={fitContent}
      autoStart={options.autoStart === true}
    />
  );
  root.render(context.withPageContext ? context.withPageContext(tree) : tree);
  context.onStatus?.("ok");
  return {
    update: (next) => {
      if (typeof next.locked === "boolean") settings.set({ locked: next.locked });
    },
    destroy: () => {
      // unmounting inside the host's own update is not allowed by React: after it
      queueMicrotask(() => root.unmount());
    },
  };
}
