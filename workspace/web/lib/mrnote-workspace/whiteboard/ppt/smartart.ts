/**
 * SmartArt on the canvas is the deck's (CANVAS-PPT-PORT P2). PURE.
 *
 * A SmartArt graphic is laid out by the shared engine (`smartArtEngine("presentation.build" | "presentation.rebuild" |
 * "presentation.restyle")`), whose answer is the deck's own members: shapes and text boxes carrying the SmartArt marker
 * (`groupId`, `smartArtKind`, `smartArtRole`, `smartArtItemId`, ...), in EMU on the slide. On the canvas the graphic is
 * a board `group` element (its id the members' `groupId`; `data.smartart`: its kind, layout alias, colours and style)
 * and each member a block element in that group -- so a shape of it is selected, written in and formatted as any deck
 * shape, the whole moves as one, and the outline operations (lib/office-smartart/outline.ts) and a relayout read and
 * write the members as the deck does.
 */

import type { PresentationBlock } from "@/components/console/editor/native-document/documentCommands";

import type { BoardElement, BoardOp, XYWH } from "../model";
import { EMU_PER_PX, type CanvasView } from "./canvas-deck-host";

/** What the canvas keeps on a SmartArt graphic's group (the members say the rest). */
export interface CanvasSmartArt {
  readonly kind: string;
  readonly layoutUrn?: string | null;
  readonly colorsId?: string | null;
  readonly styleId?: string | null;
}

function memberBox(block: PresentationBlock, view: CanvasView): XYWH {
  const record = block as unknown as Record<string, unknown>;
  const n = (key: string) => (typeof record[key] === "number" && Number.isFinite(record[key]) ? (record[key] as number) / EMU_PER_PX : 0);
  return [Math.round(n("left") + view.x), Math.round(n("top") + view.y), Math.max(1, Math.round(n("width"))), Math.max(1, Math.round(n("height")))];
}

function stored(block: PresentationBlock): Record<string, unknown> {
  const { left: _l, top: _t, width: _w, height: _h, rotation: _r, ...rest } = block as unknown as Record<string, unknown>;
  void _l;
  void _t;
  void _w;
  void _h;
  void _r;
  return rest;
}

function union(boxes: readonly XYWH[]): XYWH {
  const left = Math.min(...boxes.map((box) => box[0]));
  const top = Math.min(...boxes.map((box) => box[1]));
  const right = Math.max(...boxes.map((box) => box[0] + box[2]));
  const bottom = Math.max(...boxes.map((box) => box[1] + box[3]));
  return [left, top, Math.max(1, right - left), Math.max(1, bottom - top)];
}

/**
 * The ops that put a laid-out graphic on the canvas: its group, then its members in the engine's order (the order
 * keys from `nextKey`), each member's id its own block id. The members' `groupId` names the group.
 */
export function smartArtInsertOps(members: readonly PresentationBlock[], view: CanvasView, smartArt: CanvasSmartArt, nextKey: () => string): BoardOp[] {
  if (!members.length) return [];
  const groupId = String((members[0] as unknown as { groupId?: unknown }).groupId ?? "");
  if (!groupId) return [];
  const boxes = members.map((member) => memberBox(member, view));
  const ops: BoardOp[] = [
    { op: "put", id: groupId, kind: "group", xywh: union(boxes), z: nextKey(), data: { smartart: { ...smartArt } }, base_version: 0 },
  ];
  ops.push(...smartArtMemberOps(members, view, groupId, nextKey));
  return ops;
}

/** The puts of a graphic's members in the group `groupId` (their marker naming it), in the engine's order. */
export function smartArtMemberOps(members: readonly PresentationBlock[], view: CanvasView, groupId: string, nextKey: () => string): BoardOp[] {
  return members.map((member) => ({
    op: "put" as const,
    id: member.id,
    kind: "block",
    xywh: memberBox(member, view),
    z: nextKey(),
    group_id: groupId,
    data: { block: { ...stored(member), id: member.id, groupId } },
    base_version: 0,
  }));
}

/** The members of a graphic on the board (its group's block elements), in the board's order. */
export function smartArtMembers(board: { get(id: string): BoardElement | undefined; order(): readonly string[] }, groupId: string): BoardElement[] {
  return board
    .order()
    .map((id) => board.get(id))
    .filter((element): element is BoardElement => Boolean(element) && element!.kind === "block" && element!.group_id === groupId);
}

/** The deck SmartArt the selected ids belong to (all of them members of one graphic, or the graphic itself). */
export function deckSmartArtOf(board: { get(id: string): BoardElement | undefined; order(): readonly string[] }, ids: Iterable<string>): { group: BoardElement; members: BoardElement[] } | null {
  let groupId: string | null = null;
  for (const id of ids) {
    const element = board.get(id);
    const owner = element?.kind === "group" && element.data.smartart ? element.id : element?.kind === "block" ? element.group_id : null;
    if (!owner || (groupId !== null && owner !== groupId)) return null;
    groupId = owner;
  }
  const group = groupId ? board.get(groupId) : undefined;
  if (!group || group.kind !== "group" || !group.data.smartart) return null;
  return { group, members: smartArtMembers(board, group.id) };
}

/** Where a member stands when its graphic's frame `from` becomes `to` (each box scaled about the frame's corner). */
export function scaledMemberBox(member: XYWH, from: XYWH, to: XYWH): XYWH {
  const sx = from[2] > 0 ? to[2] / from[2] : 1;
  const sy = from[3] > 0 ? to[3] / from[3] : 1;
  return [
    Math.round(to[0] + (member[0] - from[0]) * sx),
    Math.round(to[1] + (member[1] - from[1]) * sy),
    Math.max(1, Math.round(member[2] * sx)),
    Math.max(1, Math.round(member[3] * sy)),
  ];
}

export function smartArtScaledOps(
  board: { get(id: string): BoardElement | undefined; order(): readonly string[] },
  groupId: string,
  to: XYWH,
  scaleFonts: (block: Record<string, unknown>, factor: number) => Record<string, unknown>,
): BoardOp[] {
  const group = board.get(groupId);
  if (!group) return [];
  const from = group.xywh;
  const factor = Math.min(from[2] > 0 ? to[2] / from[2] : 1, from[3] > 0 ? to[3] / from[3] : 1);
  const ops: BoardOp[] = [{ op: "patch", id: groupId, set: { xywh: to } }];
  for (const member of smartArtMembers(board, groupId)) {
    const block = (member.data.block ?? {}) as Record<string, unknown>;
    ops.push({ op: "patch", id: member.id, set: { xywh: scaledMemberBox(member.xywh, from, to), data: { block: scaleFonts(block, factor) } } });
  }
  return ops;
}

/** A graphic's members on its own slide: the group's frame (so the engine reads the graphic where it stands). */
export function graphicView(group: BoardElement): CanvasView {
  const [x, y, w, h] = group.xywh;
  return { x, y, width: Math.max(1, w), height: Math.max(1, h) };
}

interface OutlineRow {
  readonly id: string;
  readonly text: string;
  readonly level: number;
}

/** An outline (the deck's rows: text and level) as the canvas ribbon's node tree ({ text, children }). */
export function nodesFromOutline(outline: readonly OutlineRow[]): { text: string; children?: unknown[] }[] {
  const roots: { text: string; children?: unknown[] }[] = [];
  const stack: { level: number; node: { text: string; children?: unknown[] } }[] = [];
  for (const row of outline) {
    const node: { text: string; children?: unknown[] } = { text: row.text };
    while (stack.length && stack[stack.length - 1]!.level >= row.level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) (parent.node.children ??= []).push(node);
    else roots.push(node);
    stack.push({ level: row.level, node });
  }
  return roots;
}

/** The canvas ribbon's node tree back as the deck's outline rows, each row keeping the id of the row at its place. */
export function outlineFromNodes(nodes: unknown, before: readonly OutlineRow[], newId: () => string): OutlineRow[] {
  const rows: OutlineRow[] = [];
  const walk = (list: unknown, level: number) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      const node = raw as { text?: unknown; children?: unknown };
      rows.push({ id: before[rows.length]?.id ?? newId(), text: typeof node?.text === "string" ? node.text : "", level });
      walk(node?.children, level + 1);
    }
  };
  walk(nodes, 0);
  return rows;
}
