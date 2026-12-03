/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { DEFAULT_SMARTART_STYLE, type SmartArtStyle } from "@/lib/office-smartart/model";

import type { BoardElement } from "./model";

const HEX = /^#[0-9a-f]{6}$/i;

/** Its colours: the board's own pick over the default (the gallery's Colorful / Accent picks write all four). */
export function smartArtPaint(element: BoardElement): SmartArtStyle {
  const paint = (element.data.paint ?? {}) as Record<string, unknown>;
  const pick = (key: string, fallback: string) => (typeof paint[key] === "string" && HEX.test(paint[key] as string) ? (paint[key] as string) : fallback);
  return {
    ...DEFAULT_SMARTART_STYLE,
    nodeFill: pick("node_fill", DEFAULT_SMARTART_STYLE.nodeFill),
    nodeStroke: pick("node_stroke", DEFAULT_SMARTART_STYLE.nodeStroke),
    connector: pick("connector", DEFAULT_SMARTART_STYLE.connector),
    textColor: pick("text_color", DEFAULT_SMARTART_STYLE.textColor),
  };
}

/** Change Colors: a gallery pick as the board keeps it (its id and its four colours). */
export function smartArtColorsPatch(colors: SmartArtStyle, colorsId: string | null): Record<string, unknown> {
  return {
    colors: colorsId,
    paint: { node_fill: colors.nodeFill, node_stroke: colors.nodeStroke, connector: colors.connector, text_color: colors.textColor },
  };
}

/** The text pane's Promote / Demote, asked of the line being written (WhiteboardLayer's ItemText listens). */
export const SMARTART_INDENT_EVENT = "mrai:mrnote-workspace:smartart-indent";

export function requestSmartArtIndent(delta: 1 | -1): void {
  window.dispatchEvent(new CustomEvent(SMARTART_INDENT_EVENT, { detail: { delta } }));
}

/** A SmartArt's text tree node as the board keeps it (validate.py `_smartart_nodes`). */
export interface SmartArtTreeNode {
  text: string;
  id?: string;
  /** One shape's own paint (SmartArt Format > Shape Fill / Shape Outline on a selected shape). */
  fill?: string;
  stroke?: string;
  children?: SmartArtTreeNode[];
}

/** What a selected shape's commands do to the tree (Add Shape After / Before / Above / Below, Promote, Demote). */
export type SmartArtNodeOp = "after" | "before" | "above" | "below" | "promote" | "demote";

interface Place {
  node: SmartArtTreeNode;
  siblings: SmartArtTreeNode[];
  index: number;
  depth: number;
  parent: SmartArtTreeNode | null;
  parentPlace: Place | null;
}

function clone(nodes: unknown): SmartArtTreeNode[] {
  return JSON.parse(JSON.stringify(Array.isArray(nodes) ? nodes : [])) as SmartArtTreeNode[];
}

/** The tree's nodes in outline order (depth first: the order flattenSmartArt gives its items). */
function places(roots: SmartArtTreeNode[]): Place[] {
  const out: Place[] = [];
  const walk = (list: SmartArtTreeNode[], depth: number, parent: SmartArtTreeNode | null, parentPlace: Place | null) => {
    list.forEach((node, index) => {
      const place: Place = { node, siblings: list, index, depth, parent, parentPlace };
      out.push(place);
      if (node.children?.length) walk(node.children, depth + 1, node, place);
    });
  };
  walk(roots, 0, null, null);
  return out;
}

/** Whether `op` applies to the shape at `item` (Promote needs a parent, Demote an earlier sibling, Above a level up). */
export function smartArtNodeOpApplies(nodes: unknown, item: number, op: SmartArtNodeOp): boolean {
  const place = places(clone(nodes))[item];
  if (!place) return false;
  if (op === "promote" || op === "above") return place.depth > 0 || op === "above";
  if (op === "demote") return place.index > 0;
  return true;
}

/**
 * The tree after `op` on the shape at `item` (Office's SmartArt Design > Create Graphic): After / Before add a
 * sibling; Above adds a shape the selected one goes under; Below adds a shape under it; Promote moves it a level up
 * (the siblings after it go under it); Demote puts it under the sibling before it. Null: the op does not apply.
 */
export function smartArtNodesAfter(nodes: unknown, item: number, op: SmartArtNodeOp): SmartArtTreeNode[] | null {
  const roots = clone(nodes);
  const place = places(roots)[item];
  if (!place) return null;
  const { node, siblings, index } = place;
  switch (op) {
    case "after":
      siblings.splice(index + 1, 0, { text: "" });
      return roots;
    case "before":
      siblings.splice(index, 0, { text: "" });
      return roots;
    case "above":
      siblings.splice(index, 1, { text: "", children: [node] });
      return roots;
    case "below":
      node.children = [...(node.children ?? []), { text: "" }];
      return roots;
    case "demote": {
      if (index === 0) return null;
      const previous = siblings[index - 1]!;
      siblings.splice(index, 1);
      previous.children = [...(previous.children ?? []), node];
      return roots;
    }
    case "promote": {
      if (!place.parentPlace) return null;
      const after = siblings.splice(index);
      after.shift();
      if (after.length) node.children = [...(node.children ?? []), ...after];
      if (place.parent && !place.parent.children?.length) delete place.parent.children;
      const up = place.parentPlace;
      up.siblings.splice(up.index + 1, 0, node);
      return roots;
    }
  }
}

/** One shape's own fill / line (null removes it), the tree otherwise as it is. */
export function smartArtNodePainted(nodes: unknown, item: number, paint: { fill?: string | null; stroke?: string | null }): SmartArtTreeNode[] | null {
  const roots = clone(nodes);
  const place = places(roots)[item];
  if (!place) return null;
  for (const key of ["fill", "stroke"] as const) {
    if (paint[key] === null) delete place.node[key];
    else if (typeof paint[key] === "string") place.node[key] = paint[key] as string;
  }
  return roots;
}

/** Each shape's own paint by its outline item (what the renderer draws over the style's). */
export function smartArtItemPaints(nodes: unknown): Array<{ fill?: string; stroke?: string } | undefined> {
  return places(clone(nodes)).map((place) => (place.node.fill || place.node.stroke ? { ...(place.node.fill ? { fill: place.node.fill } : {}), ...(place.node.stroke ? { stroke: place.node.stroke } : {}) } : undefined));
}
