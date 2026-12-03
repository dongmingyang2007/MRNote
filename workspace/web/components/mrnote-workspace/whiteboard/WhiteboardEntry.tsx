"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

import { canvasPointerTool } from "@/lib/canvas-pointer-tool";
import { afterFirstScreen } from "@/lib/mrnote-workspace/after-first-screen";
import {
  PLACE_ON_CANVAS_EVENT,
  boardOccupied,
  boardShown,
  hasPendingPlacements,
  queueBoardCreate,
  subscribeBoardOccupied,
  queuePlacement,
  queueSubpages,
  type SubpagesRequest,
  setWhiteboardToolsOpen,
  subscribeWhiteboardTools,
  whiteboardToolsOpen,
  type PlaceOnCanvasDetail,
} from "@/lib/mrnote-workspace/whiteboard/events";
import { SUBPAGES_EVENT } from "@/lib/mrnote-workspace/workspace/page-children";
import { fitStarterCanvasOnce } from "@/lib/mrnote-workspace/onboarding/starter";

// when a picture is dropped, not on the first screen; telling a picture from another file needs nothing)
import { isCanvasPicture } from "@/lib/mrnote-workspace/whiteboard/picture-types";

/** CONTRACTS §3: what a copied or dragged object carries (`references.ts`, MR_OBJECT_MIME). */
const OBJECT_MIME = "application/x-mroffice-object";

/** A drop on the canvas's own surface (not on a window, whose editor takes its drops). */
function onCanvasSurface(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  return Boolean(element?.closest("[data-testid='notebook-canvas-viewport']")) && !element?.closest(".wm-window, [data-window-id]");
}

const WhiteboardLayer = dynamic(() => import("./WhiteboardLayer"), { ssr: false, loading: () => null });

function useToolsOpen(): boolean {
  return useSyncExternalStore(subscribeWhiteboardTools, whiteboardToolsOpen, () => false);
}

export function WhiteboardEntry({ notebookId }: { notebookId: string }) {
  const toolsOpen = useToolsOpen();
  // an object placed while the notebook showed its tabs waits for the canvas: the layer loads for it
  const [hasElements, setHasElements] = useState(hasPendingPlacements);
  // after the first screen the layer is there for an empty board too: it reads the board and joins its room, so what
  
  // blank while 55-60 elements were written to it, until a reload -- no layer, no room)
  useEffect(() => {
    let live = true;
    const cancel = afterFirstScreen(() => {
      if (live) setHasElements(true);
    });
    return () => {
      live = false;
      cancel();
    };
  }, [notebookId]);
  useEffect(() => () => setWhiteboardToolsOpen(false), [notebookId]);
  // a new account's starter board: the first time this device shows it, the view takes in all of it
  useEffect(() => fitStarterCanvasOnce(notebookId), [notebookId]);
  // a board that came to hold elements here keeps its layer when the tools close
  const occupied = useSyncExternalStore(subscribeBoardOccupied, boardOccupied, () => false);
  if (occupied && !hasElements) setHasElements(true);

  // a page window's Expand / Collapse sub-pages: the layer loads for it (SUBPAGES-ON-CANVAS-DESIGN)
  useEffect(() => {
    const onSubpages = (event: Event) => {
      const detail = (event as CustomEvent<SubpagesRequest>).detail;
      if (!detail?.pageId) return;
      queueSubpages({ pageId: detail.pageId, action: detail.action, all: Boolean(detail.all) });
      setHasElements(true);
    };
    // (sub-page cards kept on this device are drawn by the layer, which comes after the first screen like any other
    
    
    window.addEventListener(SUBPAGES_EVENT, onSubpages);
    return () => window.removeEventListener(SUBPAGES_EVENT, onSubpages);
  }, [notebookId]);

  // a double click on the canvas's own empty surface puts a sticky note there (D; the canvas had no double click)
  useEffect(() => {
    const onDoubleClick = (event: MouseEvent) => {
      if (event.button !== 0 || !onCanvasSurface(event.target)) return;
      const target = event.target as Element;
      
      if (target.closest("[data-board-id], [data-board-connector], .wm-connection, [data-whiteboard-toolbar], .wm-canvas-home, [data-testid='canvas-dock'], [data-testid='canvas-topbar'], .wm-canvas-zoom-chrome, [role='menu'], [role='dialog']")) return;
      if (!boardShown() || canvasPointerTool() === "pan") return;
      queueBoardCreate({ kind: "sticky", clientX: event.clientX, clientY: event.clientY });
      setHasElements(true);
    };
    document.addEventListener("dblclick", onDoubleClick);
    return () => document.removeEventListener("dblclick", onDoubleClick);
  }, []);

  // an object placed on the canvas -- by an editor's "Place on canvas", or dropped on the canvas's
  // own surface -- waits for the layer, which is loaded for it
  useEffect(() => {
    const onPlace = (event: Event) => {
      const detail = (event as CustomEvent<PlaceOnCanvasDetail>).detail;
      if (!detail?.address) return;
      event.preventDefault();
      queuePlacement({ address: detail.address, title: detail.title });
      setHasElements(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!onCanvasSurface(event.target)) return;
      // picture files dropped on the canvas's own surface become pictures on it
      if (event.dataTransfer?.types.includes("Files") && [...(event.dataTransfer.items ?? [])].some((item) => item.kind === "file" && item.type.startsWith("image/"))) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        return;
      }
      if (!event.dataTransfer?.types.includes(OBJECT_MIME)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    };
    const onDrop = (event: DragEvent) => {
      if (!onCanvasSurface(event.target)) return;
      const files = [...(event.dataTransfer?.files ?? [])].filter(isCanvasPicture);
      if (files.length && !event.dataTransfer?.types.includes(OBJECT_MIME)) {
        event.preventDefault();
        event.stopPropagation();
        setHasElements(true);
        const at = { clientX: event.clientX, clientY: event.clientY };
        void import("@/lib/mrnote-workspace/whiteboard/pictures").then(({ putPicturesOnCanvas }) => putPicturesOnCanvas(notebookId, files, at)).catch(() => undefined);
        return;
      }
      if (!event.dataTransfer?.types.includes(OBJECT_MIME)) return;
      let address = "";
      let title: string | undefined;
      try {
        const payload = JSON.parse(event.dataTransfer.getData(OBJECT_MIME) || "{}") as { address?: unknown; title?: unknown };
        address = typeof payload.address === "string" ? payload.address : "";
        title = typeof payload.title === "string" ? payload.title : undefined;
      } catch {
        address = "";
      }
      if (!address) return;
      event.preventDefault();
      event.stopPropagation();
      queuePlacement({ address, title, clientX: event.clientX, clientY: event.clientY });
      setHasElements(true);
    };
    window.addEventListener(PLACE_ON_CANVAS_EVENT, onPlace);
    document.addEventListener("dragover", onDragOver, true);
    document.addEventListener("drop", onDrop, true);
    return () => {
      window.removeEventListener(PLACE_ON_CANVAS_EVENT, onPlace);
      document.removeEventListener("dragover", onDragOver, true);
      document.removeEventListener("drop", onDrop, true);
    };
  }, [notebookId]);
  if (!hasElements && !toolsOpen) return null;
  return <WhiteboardLayer key={notebookId} notebookId={notebookId} />;
}

/** The canvas bar's button: open or close the whiteboard tools. */
export function WhiteboardToggle() {
  const t = useTranslations("console-notebooks");
  const open = useToolsOpen();
  const label = t(open ? "mrnoteWorkspace.whiteboard.toggleClose" : "mrnoteWorkspace.whiteboard.toggleOpen");
  return (
    <button
      type="button"
      className={`wm-canvas-expose-toggle${open ? " wm-canvas-expose-toggle--active" : ""}`}
      aria-pressed={open}
      aria-label={label}
      title={label}
      onClick={() => setWhiteboardToolsOpen(!open)}
      data-testid="whiteboard-toggle"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {/* a note and a shape on a board */}
        <path d="M4 5h9v9H4z" />
        <path d="M13 11l3-3 4 4-3 3" />
        <circle cx="16.5" cy="17.5" r="2.5" />
      </svg>
    </button>
  );
}
