
import type { BoardElement, BoardOp } from "./model";
import { keyBetween } from "./z-key";
import { isWire } from "./ppt/canvas-connectors";

export type StackAction = "bringForward" | "bringToFront" | "sendBackward" | "sendToBack";

export interface StackWindow {
  readonly id: string;
  readonly zIndex: number;
}

interface Board {
  order(): readonly string[];
  get(id: string): BoardElement | undefined;
}

export type StackToken = { readonly kind: "window"; readonly id: string } | { readonly kind: "element"; readonly id: string };

/** Whether a board thing takes part in the order. */
export function stacksWithWindows(element: BoardElement | undefined): element is BoardElement {
  return Boolean(element) && !isWire(element) && element!.kind !== "group" && element!.data.layer !== "background";
}

/**
 * What a selection moves in the order: a group's members (the group itself is not in it), every other thing that takes
 * part, once each. (Round 7: a dangling else here took only groups' members -- Bring Forward on a text box did nothing.)
 */
export function selectionStackTokens(board: Board, selected: readonly string[]): StackToken[] {
  const ids = new Set<string>();
  for (const id of selected) {
    const element = board.get(id);
    if (element?.kind === "group") {
      for (const member of board.order()) if (board.get(member)?.group_id === id && stacksWithWindows(board.get(member))) ids.add(member);
    } else if (stacksWithWindows(element)) {
      ids.add(id);
    }
  }
  return [...ids].map((id) => ({ kind: "element" as const, id }));
}

/** The window a thing stands over, if that window is on the canvas now. */
export function overWindow(element: BoardElement, windows: readonly StackWindow[]): string | null {
  const over = element.data.over_window;
  return typeof over === "string" && windows.some((window) => window.id === over) ? over : null;
}

/** The order, from the back. */
export function stackOrder(board: Board, windows: readonly StackWindow[]): StackToken[] {
  const stacked = [...windows].sort((a, b) => a.zIndex - b.zIndex);
  const bands = new Map<string | null, string[]>([[null, []], ...stacked.map((window) => [window.id, []] as [string, string[]])]);
  for (const id of board.order()) {
    const element = board.get(id);
    if (!stacksWithWindows(element)) continue;
    bands.get(overWindow(element, stacked))!.push(id);
  }
  return [
    ...bands.get(null)!.map((id) => ({ kind: "element" as const, id })),
    ...stacked.flatMap((window) => [{ kind: "window" as const, id: window.id }, ...bands.get(window.id)!.map((id) => ({ kind: "element" as const, id }))]),
  ];
}

const same = (a: StackToken, b: StackToken) => a.kind === b.kind && a.id === b.id;

/** The order with the chosen moved (one place past the next one not chosen, or to an end). */
export function movedOrder(order: readonly StackToken[], chosen: readonly StackToken[], action: StackAction): StackToken[] {
  const picked = (token: StackToken) => chosen.some((each) => same(each, token));
  if (action === "bringToFront" || action === "sendToBack") {
    const mine = order.filter(picked);
    const rest = order.filter((token) => !picked(token));
    return action === "bringToFront" ? [...rest, ...mine] : [...mine, ...rest];
  }
  const working = [...order];
  const forward = action === "bringForward";
  for (const token of forward ? [...order].reverse() : [...order]) {
    if (!picked(token)) continue;
    const at = working.findIndex((each) => same(each, token));
    let next = forward ? at + 1 : at - 1;
    while (next >= 0 && next < working.length && picked(working[next]!)) next += forward ? 1 : -1;
    if (next < 0 || next >= working.length) continue;
    const past = working[next]!;
    working.splice(at, 1);
    working.splice(working.findIndex((each) => same(each, past)) + (forward ? 1 : 0), 0, token);
  }
  return working;
}

/**
 * What an order comes to: each thing over the window nearest under it, its `z` new only where it moved or changed
 * window (between its neighbours over the same window); and the windows' stacking, from the back, if it changed.
 */
export function settleOrder(
  board: Board,
  windows: readonly StackWindow[],
  before: readonly StackToken[],
  after: readonly StackToken[],
  moved: ReadonlySet<string>,
): { ops: BoardOp[]; windows: string[] | null } {
  const ops: BoardOp[] = [];
  const keys = new Map<string, string>();
  const keyOf = (id: string) => keys.get(id) ?? board.get(id)?.z ?? null;
  const visible = [...windows].sort((a, b) => a.zIndex - b.zIndex);
  // each band's things in the new order; a thing re-keyed when it moved or its window changed
  const bands = new Map<string | null, string[]>();
  let current: string | null = null;
  for (const token of after) {
    if (token.kind === "window") {
      current = token.id;
      continue;
    }
    bands.set(current, [...(bands.get(current) ?? []), token.id]);
  }
  for (const [band, ids] of bands) {
    const needs = (id: string) => {
      const element = board.get(id)!;
      return moved.has(id) || overWindow(element, visible) !== band;
    };
    for (let index = 0; index < ids.length; index += 1) {
      const id = ids[index]!;
      if (!needs(id)) continue;
      const element = board.get(id)!;
      const previous = index > 0 ? keyOf(ids[index - 1]!) : null;
      let nextIndex = index + 1;
      while (nextIndex < ids.length && needs(ids[nextIndex]!)) nextIndex += 1;
      const following = nextIndex < ids.length ? keyOf(ids[nextIndex]!) : null;
      const z = keyBetween(previous, following);
      keys.set(id, z);
      const was = typeof element.data.over_window === "string" ? element.data.over_window : null;
      ops.push({ op: "patch", id, set: { z, ...(band !== was ? { data: { over_window: band } } : {}) } });
    }
  }
  const windowsBefore = before.filter((token) => token.kind === "window").map((token) => token.id);
  const windowsAfter = after.filter((token) => token.kind === "window").map((token) => token.id);
  return { ops, windows: windowsBefore.join() === windowsAfter.join() ? null : windowsAfter };
}

/** A move of things (the ribbon's Arrange) or of one window (its menu, a click) in the one order. */
export function stackMove(
  board: Board,
  windows: readonly StackWindow[],
  chosen: readonly StackToken[],
  action: StackAction,
): { ops: BoardOp[]; windows: string[] | null } {
  const before = stackOrder(board, windows);
  const present = chosen.filter((token) => before.some((each) => same(each, token)));
  if (!present.length) return { ops: [], windows: null };
  const after = movedOrder(before, present, action);
  if (after.every((token, index) => same(token, before[index]!))) return { ops: [], windows: null };
  const moved = new Set(present.filter((token) => token.kind === "element").map((token) => token.id));
  return settleOrder(board, windows, before, after, moved);
}

/** Whether a move would change anything (the ribbon greys Bring Forward at the front, Send Backward at the back). */
export function stackAtEnd(board: Board, windows: readonly StackWindow[], chosen: readonly StackToken[], action: StackAction): boolean {
  const order = stackOrder(board, windows);
  const picked = order.map((token, index) => (chosen.some((each) => same(each, token)) ? index : -1)).filter((index) => index >= 0);
  if (!picked.length) return true;
  const forward = action === "bringForward" || action === "bringToFront";
  if (forward) return picked.every((index, at) => index === order.length - picked.length + at);
  return picked.every((index, at) => index === at);
}
