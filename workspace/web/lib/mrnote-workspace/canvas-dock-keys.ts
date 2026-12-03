/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { holdCanvasHand, setCanvasPointerTool } from "@/lib/canvas-pointer-tool";
import {
  CONNECTOR_ROUTES,
  announceCanvasCreating,
  boardTakesTyping,
  boardToolState,
  requestBoardInsert,
  setBoardShown,
  setBoardTool,
  setWhiteboardToolsOpen,
  whiteboardToolsOpen,
  type BoardTool,
  type ConnectorRoute,
} from "@/lib/mrnote-workspace/whiteboard/events";
import { SHAPE_TYPES, type BoardShapeType } from "@/lib/mrnote-workspace/whiteboard/model";

/** A press or a key that belongs to something else: an editor, a field, a menu, a dialog, a window. */
export function ownedElsewhere(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  if (!element) return false;
  return Boolean(
    element.closest(
      "input, textarea, select, button, [contenteditable=''], [contenteditable='true'], [role='menu'], [role='menuitem'], [role='dialog'], [role='alertdialog'], [role='listbox'], [role='textbox'], .wm-window, .ProseMirror, .cm-editor, [data-mr-active]",
    ),
  );
}

/** A button of the canvas's own bars (the dock, the top bar, the zoom bar). */
export function canvasChromeButton(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  return Boolean(element?.closest("button") && element.closest("[data-testid='canvas-dock'], [data-testid='canvas-topbar'], .wm-canvas-zoom-chrome"));
}

/** A board tool chosen (the dock's buttons and its keys): the board shown, the tool armed, Select's pointer. */
export function chooseCanvasBoardTool(next: BoardTool, extra: { shapeType?: string; route?: ConnectorRoute } | undefined, boardAvailable: boolean): void {
  if (!boardAvailable) return;
  // making something: the notebook's home card steps back
  if (next !== "select") announceCanvasCreating();
  setCanvasPointerTool("select");
  setBoardShown(true);
  setBoardTool({ tool: next, ...extra });
  setWhiteboardToolsOpen(true);
}

/**
 * The dock's keys, heard from now on: `boardAvailable` (a guest's canvas has no board), `active` (the dock would be
 * shown: not under a maximized window). Returns the release.
 */
export function installCanvasDockKeys(options: { boardAvailable(): boolean; active(): boolean }): () => void {
  if (typeof document === "undefined") return () => undefined;
  const choose = (next: BoardTool, extra?: { shapeType?: string; route?: ConnectorRoute }) => chooseCanvasBoardTool(next, extra, options.boardAvailable());
  let spaceHeld = false;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !options.active()) return;
    // the canvas's own buttons (a tool just chosen on the dock keeps the focus) leave the canvas its keys,
    // but their own Space and Enter
    const chromeButton = canvasChromeButton(event.target);
    if (!chromeButton && ownedElsewhere(event.target)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (chromeButton && (event.key === " " || event.code === "Space" || event.key === "Enter")) return;
    if (event.key === " " || event.code === "Space") {
      if (!event.repeat && !spaceHeld) {
        spaceHeld = true;
        holdCanvasHand(true);
      }
      event.preventDefault();
      return;
    }
    
    // instead of writing "c" in the selected shape); the board writes it
    if (event.key.length === 1 && boardTakesTyping()) return;
    const now = { toolState: boardToolState(), toolsOpen: whiteboardToolsOpen(), boardAvailable: options.boardAvailable() };
    const key = event.key.toLowerCase();
    const board = now.boardAvailable;
    let handled = true;
    if (key === "escape") {
      
      if (!now.toolsOpen || (now.toolState.tool === "select" && !now.toolState.locked)) return;
      setBoardTool({ tool: "select", locked: false });
      return;
    }
    if (key === "v") {
      setCanvasPointerTool("select");
      setBoardTool({ tool: "select" });
    } else if (key === "h") {
      setCanvasPointerTool("pan");
      setWhiteboardToolsOpen(false);
    } else if (board && key === "n") choose("sticky");
    else if (board && key === "s") {
      const current = SHAPE_TYPES.indexOf(now.toolState.shapeType as BoardShapeType);
      const cycling = now.toolsOpen && now.toolState.tool === "shape";
      const step = event.shiftKey ? -1 : 1;
      const shapeType = cycling ? SHAPE_TYPES[(current + step + SHAPE_TYPES.length) % SHAPE_TYPES.length] : (now.toolState.shapeType as BoardShapeType);
      choose("shape", { shapeType });
    } else if (board && key === "c") {
      const cycling = now.toolsOpen && now.toolState.tool === "connector";
      const index = CONNECTOR_ROUTES.indexOf(now.toolState.route);
      choose("connector", { route: cycling ? CONNECTOR_ROUTES[(index + 1) % CONNECTOR_ROUTES.length] : now.toolState.route });
    } else if (board && key === "p") choose("pen");
    else if (board && key === "t") {
      setBoardTool({ wordart: null });
      choose("text");
    }
    else if (board && key === "e") choose("eraser");
    else if (board && event.key === "@") {
      setBoardShown(true);
      requestBoardInsert();
    } else handled = false;
    if (handled) event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if ((event.key === " " || event.code === "Space") && spaceHeld) {
      spaceHeld = false;
      holdCanvasHand(false);
    }
  };
  const onBlur = () => {
    if (!spaceHeld) return;
    spaceHeld = false;
    holdCanvasHand(false);
  };
  // (heard before the board layer's own keys, which see the press as taken)
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", onBlur);
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", onBlur);
    holdCanvasHand(false);
  };
}
