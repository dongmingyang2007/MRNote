/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { adapterForAddress, type ObjectMount, type ObjectSaveStatus } from "@/lib/workspace-objects/adapters";
import { parseObjectAddress, serializeObjectAddress, type ObjectAddress, type ObjectEditorKind } from "@/lib/workspace-objects/address";
import { withObjectMountContext, type HostPageContext } from "@/lib/workspace-objects/mount-context";
import { saveStatusOf, tellSidePanelSave } from "@/lib/workspace-objects/side-panel-save";

export { SIDE_PANEL_SAVE_EVENT, sidePanelSaveState, type SidePanelSaveEventDetail } from "@/lib/workspace-objects/side-panel-save";

export interface SidePanelRuntime {
  translate(key: string, values?: Record<string, string | number>): string;
  theme(): "light" | "dark";
  /** The page the container belongs to (the references table's source). */
  hostAddress(): ObjectAddress | null;
  /** The page-level context of the container, for editors mounted as React roots of their own (CONTRACTS §2 v1.2). */
  pageContext?(): HostPageContext | null;
  /** Open the object's own window ("Open in new window"). */
  reveal(address: ObjectAddress): void;
}

export interface SidePanelOptions {
  container: HTMLElement;
  /** The part of the container's top the panel leaves uncovered (a window's title bar and ribbon), in CSS px. */
  insetTop?: number;
  /** The part of its bottom the panel leaves uncovered (a window's status bar), in CSS px. */
  insetBottom?: number;
  runtime: SidePanelRuntime;
  /** May the object be changed here (the container's editability; a locked embed: false). */
  editable: boolean;
  /** The object's name and icon markup for the panel's head. */
  title?: string;
  icon?: string;
  /** Which editor's adapter: the resolved object's, when the address alone does not say it. */
  editor?: ObjectEditorKind | null;
  onClose?(): void;
}

export interface SidePanelHandle {
  readonly element: HTMLElement;
  /** The object shown now. */
  address(): string;
  /** The container's editability changed. */
  setEditable(editable: boolean): void;
  /** The editor's last save state (null: none reported). */
  saveState(): ObjectSaveStatus | null;
  /**
   * Close as the person asks it (Esc, Close): the editor first saves what is not saved; when it cannot, the panel
   * stays open, saying so. Resolves whether it closed.
   */
  requestClose(): Promise<boolean>;
  /** Close now (the container is going away; the editor's `destroy` saves what it can). */
  close(): void;
}


const MIN_WIDTH = 320;
const MIN_PANEL_HEIGHT = 240;

/**
 * How much of the container's bottom a floating bar over it covers (the canvas's creating dock, which floats above
 * every window): the panel keeps clear of it. 0 when the bar is not laid out or does not cross the container.
 */
export function coveredBottomBy(container: Element, bar: Element | null | undefined, gap = 8): number {
  if (!bar) return 0;
  const box = container.getBoundingClientRect();
  const over = bar.getBoundingClientRect();
  if (!(over.height > 0) || !(over.width > 0)) return 0;
  const crossesX = over.left < box.right && over.right > box.left;
  if (!crossesX || over.top >= box.bottom || over.bottom <= box.top) return 0;
  return Math.max(0, Math.round(box.bottom - over.top + gap));
}

/** The insets a panel takes in a container `height` tall: as asked, the bottom one given up first (then the top one) so the panel keeps MIN_PANEL_HEIGHT; a container too short keeps neither. */
export function sidePanelInsets(height: number, insetTop: number, insetBottom: number): { top: number; bottom: number } {
  const clean = (value: number) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
  let top = clean(insetTop);
  let bottom = clean(insetBottom);
  if (!(height > 0)) return { top, bottom };
  if (height - top - bottom < MIN_PANEL_HEIGHT) bottom = Math.max(0, height - top - MIN_PANEL_HEIGHT);
  if (height - top - bottom < MIN_PANEL_HEIGHT) top = Math.max(0, height - MIN_PANEL_HEIGHT);
  return { top, bottom };
}
const DEFAULT_WIDTH = 520;
const WIDTH_KEY = "mrai:side-panel-width";

/** shown: the object is in the panel (its editor, or the placeholder saying it cannot be); kept: the panel holds
 *  the object it had (its unsaved changes could not be saved); none: the object has no side-panel form. */
type ShowResult = "shown" | "kept" | "none";
interface Open {
  handle: SidePanelHandle;
  show(address: ObjectAddress, options: SidePanelOptions): Promise<ShowResult>;
}
const openPanels = new WeakMap<HTMLElement, Open>();









export const SIDE_PANEL_OPEN_EVENT = "mrai:side-panel-open";
export const DB_PEEK_OPEN_EVENT = "mrai:db-peek-open";
function windowOf(container: HTMLElement): HTMLElement {
  return container.closest<HTMLElement>("[data-window-id]") ?? container.closest<HTMLElement>(".wm-canvas-shell") ?? container;
}

function storedWidth(): number {
  try {
    const value = Number(globalThis.localStorage?.getItem(WIDTH_KEY));
    return Number.isFinite(value) && value >= MIN_WIDTH ? value : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function keepWidth(width: number): void {
  try {
    globalThis.localStorage?.setItem(WIDTH_KEY, String(Math.round(width)));
  } catch {
    // the width is this session's only
  }
}

 
function retryOf(mount: ObjectMount | null): (() => void) | null {
  const again = mount?.retry ?? mount?.retrySave;
  return again && mount ? again.bind(mount) : null;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  return element;
}

/** The side panel of `container`, if one is open. */
export function sidePanelOf(container: HTMLElement): SidePanelHandle | null {
  return openPanels.get(container)?.handle ?? null;
}


/**
 * Open the object at `address` in the side panel of `options.container` (opening the panel, or swapping what it
 * holds). Resolves the panel, or null when the object's editor has no side-panel form -- the caller then opens the
 * object's own window instead. An editor that fails to mount leaves the panel open with a placeholder saying so and
 * offering the object's window.
 */
/** Kill switch (on): Esc with the focus on the page's body closes the open side panel. */
const SIDE_PANEL_ESC_FROM_NOWHERE = true;

export async function openSidePanel(address: ObjectAddress | string, options: SidePanelOptions): Promise<SidePanelHandle | null> {
  const parsed = typeof address === "string" ? parseObjectAddress(address) : address;
  if (!parsed) return null;
  const adapter = adapterForAddress(parsed, options.editor ?? null);
  if (!adapter?.mountEditable) return null;
  const existing = openPanels.get(options.container);
  if (existing) return (await existing.show(parsed, options)) === "none" ? null : existing.handle;

  const container = options.container;
  const doc = container.ownerDocument;
  const t = options.runtime.translate;
  const panel = el(doc, "aside", "mr-side-panel");
  panel.setAttribute("role", "complementary");
  panel.setAttribute("aria-label", t("mrnoteWorkspace.sidePanel.label"));
  panel.setAttribute("data-mr-side-panel", "");
  panel.tabIndex = -1;
  let width = Math.min(storedWidth(), Math.max(MIN_WIDTH, container.clientWidth - 120 || DEFAULT_WIDTH));
  panel.style.width = `${width}px`;
  // The insets leave the container's bars uncovered, never the panel itself: whatever a container measured (a bar
  // hidden, a rect read before layout), the panel keeps at least MIN_PANEL_HEIGHT of the container's height
  // (3610 1187d9532b7: a status bar read as 0,0 made the bottom inset the window's whole bottom edge -- a 2 px panel).
  const { top, bottom } = sidePanelInsets(options.container.clientHeight, options.insetTop ?? 0, options.insetBottom ?? 0);
  if (top) panel.style.insetBlockStart = `${top}px`;
  if (bottom) panel.style.insetBlockEnd = `${bottom}px`;
  const edge = el(doc, "div", "mr-side-panel__edge");
  edge.setAttribute("role", "separator");
  edge.setAttribute("aria-orientation", "vertical");
  const head = el(doc, "div", "mr-side-panel__head");
  const icon = el(doc, "span", "mr-side-panel__icon");
  icon.setAttribute("aria-hidden", "true");
  const title = el(doc, "button", "mr-side-panel__title");
  title.type = "button";
  title.title = t("mrnoteWorkspace.object.openInNewWindow");
  const action = (key: string, glyph: string, id: string) => {
    const button = el(doc, "button", "mr-side-panel__action");
    button.type = "button";
    button.setAttribute("data-mr-side-panel-action", id);
    button.title = t(key);
    button.setAttribute("aria-label", t(key));
    button.textContent = glyph;
    return button;
  };
  const maximize = action("mrnoteWorkspace.sidePanel.maximize", "⤢", "maximize");
  const close = action("mrnoteWorkspace.sidePanel.close", "✕", "close");
  // saving: a small dot after the name
  const saving = el(doc, "span", "mr-side-panel__saving");
  saving.setAttribute("role", "status");
  saving.title = t("mrnoteWorkspace.sidePanel.saving");
  saving.setAttribute("aria-label", t("mrnoteWorkspace.sidePanel.saving"));
  saving.hidden = true;
  head.append(icon, title, saving, maximize, close);
  // a failed save: a banner under the head, never hidden by the compact form
  const banner = el(doc, "div", "mr-side-panel__banner");
  banner.setAttribute("role", "alert");
  banner.hidden = true;
  const bannerText = el(doc, "span", "mr-side-panel__banner-text");
  const bannerButton = (key: string, id: string) => {
    const button = el(doc, "button", "mr-side-panel__banner-action");
    button.type = "button";
    button.setAttribute("data-mr-side-panel-action", id);
    button.textContent = t(key);
    return button;
  };
  const retry = bannerButton("mrnoteWorkspace.sidePanel.retry", "retry");
  const openWindow = bannerButton("mrnoteWorkspace.object.openInNewWindow", "open-window");
  const closeAnyway = bannerButton("mrnoteWorkspace.sidePanel.closeAnyway", "close-anyway");
  banner.append(bannerText, retry, openWindow, closeAnyway);
  const body = el(doc, "div", "mr-side-panel__body");
  panel.append(edge, head, banner, body);
  container.append(panel);
  // slid in on the next frame (reduced motion: at once, by the stylesheet)
  const frame = doc.defaultView?.requestAnimationFrame ?? ((callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
  frame(() => panel.setAttribute("data-open", ""));

  let mount: ObjectMount | null = null;
  let shown: ObjectAddress = parsed;
  let current = options;
  let turn = 0;
  let closed = false;
  let save: ObjectSaveStatus | null = null;
  /** A close or a swap waits for the editor's save, then failed: the banner says so, with Close anyway. */
  let blocked = false;

  const paintSave = () => {
    saving.hidden = save?.save !== "saving";
    const failed = save?.save === "failed" || blocked;
    banner.hidden = !failed;
    panel.toggleAttribute("data-save-failed", failed);
    if (failed) {
      const reason = save?.save === "failed" ? save.reason : undefined;
      bannerText.textContent = blocked
        ? t("mrnoteWorkspace.sidePanel.closeBlocked")
        : reason ? t("mrnoteWorkspace.sidePanel.saveFailedReason", { reason }) : t("mrnoteWorkspace.sidePanel.saveFailed");
    }
    closeAnyway.hidden = !blocked;
    retry.hidden = !retryOf(mount) && !mount?.flush;
  };
  const tell = () => {
    tellSidePanelSave(container, { address: serializeObjectAddress(shown), state: closed ? null : save });
  };
  const setSave = (next: ObjectSaveStatus | null) => {
    save = next;
    if (next && next.save !== "failed" && next.save !== "unsaved") blocked = false;
    paintSave();
    tell();
  };
  /** Save what the editor has not saved; true when there is nothing left to save. */
  const flushed = async (): Promise<boolean> => {
    if (!mount?.flush || save?.save === "saved") return true;
    panel.setAttribute("aria-busy", "true");
    let ok = false;
    try {
      ok = await mount.flush();
    } catch {
      ok = false;
    }
    panel.removeAttribute("aria-busy");
    if (!ok) {
      blocked = true;
      if (save?.save !== "failed") save = { save: "failed", reason: save?.reason };
      paintSave();
      tell();
      (retry.hidden ? closeAnyway : retry).focus?.();
    }
    return ok;
  };

  const unmount = () => {
    try {
      mount?.destroy();
    } catch {
      // an editor that failed to tear down must not take the container with it
    }
    mount = null;
    body.replaceChildren();
  };

  const show = async (next: ObjectAddress, nextOptions: SidePanelOptions): Promise<ShowResult> => {
    const nextAdapter = adapterForAddress(next, nextOptions.editor ?? null);
    if (!nextAdapter?.mountEditable) return "none";
    // the object held now keeps the panel until its changes are saved
    if (mount && !(await flushed())) return "kept";
    if (closed) return "none";
    const mine = ++turn;
    blocked = false;
    save = null;
    current = nextOptions;
    shown = next;
    title.textContent = nextOptions.title ?? "";
    icon.innerHTML = nextOptions.icon ?? "";
    panel.setAttribute("data-mr-address", serializeObjectAddress(next));
    unmount();
    paintSave();
    tell();
    const host = el(doc, "div", "mr-side-panel__editor");
    const waiting = el(doc, "div", "mr-side-panel__placeholder");
    waiting.setAttribute("role", "status");
    waiting.textContent = t("mrnoteWorkspace.sidePanel.loading");
    body.append(waiting, host);
    panel.setAttribute("aria-busy", "true");
    let made: ObjectMount | null = null;
    try {
      made = await nextAdapter.mountEditable(next, host, {
        editable: nextOptions.editable,
        // a panel beside the page: the editor's compact form (no full ribbon, no host connection bar)
        surface: "side-panel",
        theme: nextOptions.runtime.theme(),
        hostAddress: nextOptions.runtime.hostAddress(),
        withPageContext: (children) => {
          const page = nextOptions.runtime.pageContext?.();
          return page ? withObjectMountContext(page, { notebookId: next.notebookId }, children) : children;
        },
        pageWorkspaceId: nextOptions.runtime.pageContext?.()?.workspaceId ?? null,
        // either form (an object, or a word with its detail: CONTRACTS 11.3, Word 01:5x / sheet order G)
        onStatus: (status, detail) => {
          const state = saveStatusOf(status, detail);
          if (closed || mine !== turn || !state) return;
          setSave(state);
        },
      });
    } catch {
      made = null;
    }
    if (closed || mine !== turn) {
      try {
        made?.destroy();
      } catch {
        // as above
      }
      return "none";
    }
    panel.removeAttribute("aria-busy");
    waiting.remove();
    mount = made;
    if (!made) {
      // said, with the way to the object's own window
      const failed = el(doc, "div", "mr-side-panel__placeholder mr-side-panel__placeholder--failed");
      failed.setAttribute("role", "status");
      const words = el(doc, "span", "");
      words.textContent = t("mrnoteWorkspace.sidePanel.failed");
      const open = el(doc, "button", "mr-side-panel__open");
      open.type = "button";
      open.textContent = t("mrnoteWorkspace.object.openInNewWindow");
      open.addEventListener("click", () => nextOptions.runtime.reveal(next));
      failed.append(words, open);
      host.replaceWith(failed);
      // the panel stays, saying so (the caller opens no window of its own)
      return "shown";
    }
    paintSave();
    made.focus?.();
    return "shown";
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    void handle.requestClose();
  };

  // Esc with the focus nowhere (the page's body: an editor in the panel rebuilt itself and dropped it) is the panel's
  
  const onStrayKey = (event: KeyboardEvent) => {
    if (!SIDE_PANEL_ESC_FROM_NOWHERE || event.key !== "Escape" || event.defaultPrevented) return;
    const active = doc.activeElement;
    if (active && active !== doc.body && active !== doc.documentElement) return;
    onKey(event);
  };

  // The container left the page (its window closed): the editor is torn down, saving what it can.
  const View = doc.defaultView;
  const gone = View?.MutationObserver ? new View.MutationObserver(() => {
    if (!container.isConnected) handle.close();
  }) : null;
  // A record peek opened in the same window's layer: the panel gives it the right of the page (one layer at a time).
  const layer = windowOf(container);
  const onPeekOpen = (event: Event) => {
    const other = (event as CustomEvent<{ window?: unknown }>).detail?.window;
    if (other instanceof Element && (other === layer || other.contains(layer) || layer.contains(other))) void handle.requestClose();
  };
  View?.addEventListener(DB_PEEK_OPEN_EVENT, onPeekOpen);
  gone?.observe(doc.body ?? doc.documentElement, { childList: true, subtree: true });

  // The edge: the panel's width, from MIN_WIDTH to the container less a strip of what it covers.
  const onEdgeDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = panel.getBoundingClientRect().width;
    const move = (moved: PointerEvent) => {
      const limit = Math.max(MIN_WIDTH, container.clientWidth - 80);
      width = Math.min(limit, Math.max(MIN_WIDTH, startWidth + (startX - moved.clientX)));
      panel.style.width = `${Math.round(width)}px`;
    };
    const up = () => {
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
      keepWidth(width);
    };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
  };

  const handle: SidePanelHandle = {
    element: panel,
    address: () => serializeObjectAddress(shown),
    setEditable(editable) {
      current = { ...current, editable };
      mount?.update?.({ editable });
    },
    saveState: () => save,
    requestClose() {
      if (closed) return Promise.resolve(true);
      // nothing to save: closed at once
      if (!mount?.flush || save?.save === "saved") {
        handle.close();
        return Promise.resolve(true);
      }
      return flushed().then((ok) => {
        if (ok) handle.close();
        return ok;
      });
    },
    close() {
      if (closed) return;
      closed = true;
      gone?.disconnect();
      View?.removeEventListener(DB_PEEK_OPEN_EVENT, onPeekOpen);
      openPanels.delete(container);
      panel.removeEventListener("keydown", onKey);
      doc.removeEventListener("keydown", onStrayKey);
      edge.removeEventListener("pointerdown", onEdgeDown);
      unmount();
      panel.remove();
      tell();
      current.onClose?.();
    },
  };

  panel.addEventListener("keydown", onKey);
  doc.addEventListener("keydown", onStrayKey);
  edge.addEventListener("pointerdown", onEdgeDown);
  title.addEventListener("click", () => current.runtime.reveal(shown));
  maximize.addEventListener("click", () => {
    const on = !panel.hasAttribute("data-maximized");
    panel.toggleAttribute("data-maximized", on);
    const key = on ? "mrnoteWorkspace.sidePanel.restore" : "mrnoteWorkspace.sidePanel.maximize";
    maximize.title = t(key);
    maximize.setAttribute("aria-label", t(key));
  });
  close.addEventListener("click", () => void handle.requestClose());
  retry.addEventListener("click", () => {
    blocked = false;
    const again = retryOf(mount);
    if (again) {
      setSave({ save: "saving" });
      again();
    } else void flushed().then((ok) => ok && setSave({ save: "saved" }));
  });
  openWindow.addEventListener("click", () => current.runtime.reveal(shown));
  closeAnyway.addEventListener("click", () => handle.close());
  openPanels.set(container, { handle, show });
  // (a record peek already over the page's right puts itself away: one layer at a time)
  try {
    View?.dispatchEvent(new CustomEvent(SIDE_PANEL_OPEN_EVENT, { detail: { container, window: layer } }));
  } catch {
    /* an event that cannot be sent changes nothing here */
  }

  if ((await show(parsed, options)) !== "shown") {
    handle.close();
    return null;
  }
  return handle;
}
