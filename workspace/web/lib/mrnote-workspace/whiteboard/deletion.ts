/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { BoardElement, BoardOp } from "./model";
import { wireOf } from "./ppt/canvas-connectors";

interface BoardRead {
  get(id: string): BoardElement | undefined;
  order(): string[];
}

/** The ids a deletion of `chosen` removes: the chosen, their groups' members, the connectors to any of them. */
export function deletionIds(board: BoardRead, chosen: Iterable<string>): string[] {
  const out: string[] = [];
  const taken = new Set<string>();
  const take = (id: string) => {
    if (taken.has(id) || !board.get(id)) return;
    taken.add(id);
    out.push(id);
  };
  for (const id of chosen) take(id);
  const all = board.order();
  // a group's members, at any depth
  for (let index = 0; index < out.length; index += 1) {
    const at = out[index] as string;
    if (board.get(at)?.kind !== "group") continue;
    for (const id of all) if (board.get(id)?.group_id === at) take(id);
  }
  // the connectors with an end on something deleted (an older wire or the deck's connector, read as the wire it is)
  for (const id of all) {
    const element = wireOf(board.get(id));
    if (!element || taken.has(id)) continue;
    if (endsOn(element, "from", taken) || endsOn(element, "to", taken)) take(id);
  }
  return out;
}

export function deletionOps(board: BoardRead, chosen: Iterable<string>): BoardOp[] {
  return deletionIds(board, chosen).map((id) => ({ op: "delete", id }));
}

function endsOn(connector: BoardElement, side: "from" | "to", ids: Set<string>): boolean {
  const end = connector.data[side];
  if (!end || typeof end !== "object") return false;
  const element = (end as { element?: unknown }).element;
  return typeof element === "string" && ids.has(element);
}

/** Elements whose keys are their own: a field, an editor, an object's body, a window, a menu, a dialog. */
const OWNED_ELSEWHERE =
  "input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox'], .ProseMirror, .cm-editor, .mr-object__body, [data-mr-active], .wm-window, [role='menu'], [role='menuitem'], [role='dialog'], [role='alertdialog'], [role='listbox'], [data-mr-side-panel]";

/** Where a resting focus leaves the board its keys: the canvas, the board's bar, the canvas's own bars, its ribbons,
 *  context bar and their popovers (portalled to the page's body). */
const THE_CANVAS =
  "[data-testid='notebook-canvas-viewport'], [data-testid='whiteboard-layer'], [data-board-above], [data-whiteboard-toolbar], [data-whiteboard-popups], [data-testid='canvas-dock'], [data-testid='canvas-topbar'], .wm-canvas-zoom-chrome";

/** Whether a key press belongs to the board (see the file's note). */
export function boardOwnsKey(target: EventTarget | null, active: Element | null): boolean {
  for (const node of [target, active]) {
    if (!node || typeof (node as Element).closest !== "function") continue;
    const element = node as Element;
    if ((element as HTMLElement).isContentEditable) return false;
    if (element.closest(OWNED_ELSEWHERE)) return false;
  }
  // the focus resting elsewhere on the page (the sidebar, a menu bar) keeps its own keys
  const resting = active ?? (typeof document !== "undefined" ? document.activeElement : null);
  if (!resting || resting === resting.ownerDocument?.body || resting === resting.ownerDocument?.documentElement) return true;
  return Boolean(resting.closest(THE_CANVAS));
}








export function pressTakesBoardKeys(target: EventTarget | null): boolean {
  const element = target as Element | null;
  if (!element || typeof element.closest !== "function") return false;
  if (!element.closest("[data-testid='notebook-canvas-viewport'], [data-testid='whiteboard-layer'], [data-board-above]")) return false;
  if ((element as HTMLElement).isContentEditable || element.closest(CANVAS_CONTROLS)) return false;
  // a thing of the board (a card's resting body is pressed to select it), unless its words are being written or its
  // object is active
  if (element.closest("[data-board-id]")) return !element.closest(WRITING);
  return !element.closest(OWNED_ELSEWHERE);
}

/** Words being written, or an object being edited, inside one of the board's things. */
const WRITING =
  "input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox'], .ProseMirror, .cm-editor, [data-mr-active], .wm-window";

/** The canvas's own controls (a press there keeps its own focus). */
const CANVAS_CONTROLS =
  "[data-whiteboard-toolbar], [data-whiteboard-popups], [data-testid='canvas-dock'], [data-testid='canvas-topbar'], .wm-canvas-zoom-chrome, .wm-titlebar";

/** Whether the focus now held must move to the board for its keys to reach it (see pressTakesBoardKeys). */
export function focusKeepsBoardKeys(active: Element | null): boolean {
  if (!active || active === active.ownerDocument?.body || active === active.ownerDocument?.documentElement) return true;
  return boardOwnsKey(active, active);
}
