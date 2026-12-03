"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * Objects edited beside the canvas (CONTRACTS 11.6b item 6) are mounted in the canvas's side panel. An adapter that
 * draws its editor with React (a PDF page's editor, which needs the notebook's providers) asks the page's React tree
 * to draw it (lib/workspace-objects/react-snapshots); a document draws those in its own editor and window, nothing
 * drew those in the canvas's panel -- the panel stayed empty. The canvas draws them here, in its own tree.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { reactSnapshotPortals, subscribeReactSnapshots } from "@/lib/workspace-objects/react-snapshots";

/** The host page the canvas's object picker is opened for (WhiteboardLayer `pickObject`). */
export const CANVAS_PICKER_HOST_PAGE = "canvas";







export function canvasOwnsSnapshotHost(shell: Element | null, host: Element): boolean {
  if (!shell) return false;
  const panel = host.closest("[data-mr-side-panel]");
  if (panel) return panel.parentElement === shell;
  const picker = host.closest("[data-mr-picker-host-page]");
  if (picker) return picker.getAttribute("data-mr-picker-host-page") === CANVAS_PICKER_HOST_PAGE;
  return shell.contains(host) && !host.closest(".wm-window");
}

export function CanvasSnapshotPortals() {
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [shell, setShell] = useState<HTMLElement | null>(null);
  useEffect(() => setShell(anchor.current?.closest<HTMLElement>(".wm-canvas-shell") ?? null), []);
  const portals = useSyncExternalStore(subscribeReactSnapshots, reactSnapshotPortals, reactSnapshotPortals);
  const own = portals.filter((portal) => canvasOwnsSnapshotHost(shell, portal.host));
  return (
    <span ref={anchor} style={{ display: "contents" }}>
      {own.map((portal) => createPortal(portal.render(), portal.host, String(portal.id)))}
    </span>
  );
}
