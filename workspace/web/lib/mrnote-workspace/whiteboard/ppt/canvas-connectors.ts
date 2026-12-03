

import type { BoardElement, XYWH } from "../model";

type CanvasRoute = "straight" | "elbow" | "curve";
type CanvasEnd = "none" | "arrow" | "triangle" | "triangle_hollow" | "dot" | "circle_hollow" | "diamond" | "diamond_hollow" | "bar" | "pin";
type DeckEnd = "none" | "triangle" | "stealth" | "diamond" | "oval" | "arrow";

const PRESET: Record<CanvasRoute, string> = { straight: "straightConnector1", elbow: "bentConnector3", curve: "curvedConnector3" };
const ROUTE_OF_PRESET: Record<string, CanvasRoute> = {
  line: "straight",
  straightConnector1: "straight",
  bentConnector2: "elbow",
  bentConnector3: "elbow",
  bentConnector4: "elbow",
  bentConnector5: "elbow",
  curvedConnector2: "curve",
  curvedConnector3: "curve",
  curvedConnector4: "curve",
  curvedConnector5: "curve",
};
/** A canvas end as DrawingML's nearest (`a:ST_LineEndType`); a hollow one, a bar or a pin is kept beside as well. */
const DECK_END: Record<CanvasEnd, DeckEnd> = {
  none: "none",
  arrow: "arrow",
  triangle: "triangle",
  triangle_hollow: "triangle",
  dot: "oval",
  circle_hollow: "oval",
  diamond: "diamond",
  diamond_hollow: "diamond",
  bar: "none",
  pin: "none",
};
const CANVAS_END: Record<DeckEnd, CanvasEnd> = { none: "none", arrow: "arrow", triangle: "triangle", stealth: "arrow", diamond: "diamond", oval: "dot" };
const SIDE: Record<string, string> = { n: "top", e: "right", s: "bottom", w: "left" };
const CANVAS_ENDS = new Set<string>(Object.keys(DECK_END));

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Where a connector is drawn between: its two ends' points (world units), as the canvas lays it. */
export interface ConnectorEnds {
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
}

/** Whether a block element is a connector (a deck connector shape). */
export function isConnectorBlock(element: BoardElement | undefined): boolean {
  if (!element || element.kind !== "block") return false;
  const block = record(element.data.block);
  return block.type === "shape" && typeof block.connectorPreset === "string" && block.connectorPreset in ROUTE_OF_PRESET;
}

/** A connector's box and mirrors between its drawn ends, as the deck's connector geometry states them. */
export function connectorBox(ends: ConnectorEnds): { xywh: XYWH; flipH: boolean; flipV: boolean } {
  const left = Math.min(ends.from.x, ends.to.x);
  const top = Math.min(ends.from.y, ends.to.y);
  return {
    xywh: [Math.round(left), Math.round(top), Math.max(1, Math.round(Math.abs(ends.to.x - ends.from.x))), Math.max(1, Math.round(Math.abs(ends.to.y - ends.from.y)))],
    flipH: ends.from.x > ends.to.x,
    flipV: ends.from.y > ends.to.y,
  };
}

function canvasEnd(value: unknown, fallback: CanvasEnd): CanvasEnd {
  return typeof value === "string" && CANVAS_ENDS.has(value) ? (value as CanvasEnd) : fallback;
}

/** The block's keys for a canvas connector's data (its ends, route, end shapes and line). */
function deckKeys(data: Record<string, unknown>, isBlock: (id: string) => boolean): { block: Record<string, unknown>; beside: Record<string, unknown> } {
  const style = record(data.style);
  const route: CanvasRoute = style.route === "elbow" || style.route === "curve" ? style.route : "straight";
  const start = canvasEnd(style.start_arrow, "none");
  const end = canvasEnd(style.end_arrow, "arrow");
  const stroke = record(style.stroke);
  const color = typeof style.color === "string" ? style.color : typeof stroke.color === "string" ? stroke.color : undefined;
  const width = typeof style.width === "number" ? style.width : typeof stroke.width === "number" ? stroke.width : undefined;
  const dash = typeof style.dash === "string" ? style.dash : typeof stroke.dash === "string" ? stroke.dash : undefined;
  const block: Record<string, unknown> = {
    type: "shape",
    shape: "line",
    connectorPreset: PRESET[route],
    ...(route === "straight" ? {} : { route: route === "curve" ? "curved" : "elbow" }),
    headEnd: DECK_END[start],
    tailEnd: DECK_END[end],
    ...(color ? { stroke: color } : {}),
    ...(typeof width === "number" ? { strokeWidth: width } : {}),
    ...(dash === "dash" ? { strokeStyle: "dashed" } : dash === "dot" ? { strokeStyle: "dotted" } : {}),
  };
  // an end on one of the board's blocks is glued to it as PowerPoint glues a connector (its side when it states one)
  for (const [which, key, anchorKey] of [["from", "startShapeId", "startAnchor"], ["to", "endShapeId", "endAnchor"]] as const) {
    const at = record(data[which]);
    if (typeof at.element === "string" && isBlock(at.element)) {
      block[key] = at.element;
      if (typeof at.anchor === "string" && SIDE[at.anchor]) block[anchorKey] = SIDE[at.anchor];
    }
  }
  const beside: Record<string, unknown> = { ends: { from: data.from, to: data.to } };
  if (typeof style.bend === "number") beside.bend = style.bend;

  if (Array.isArray(style.offsets) && style.offsets.length) beside.offsets = style.offsets;
  if (Array.isArray(style.controls) && style.controls.length) beside.controls = style.controls;
  if (typeof style.sag === "number" && style.sag > 0) beside.sag = style.sag;
  if (typeof data.label === "string" && data.label) beside.label = data.label;
  const own = { ...(CANVAS_END[DECK_END[start]] !== start ? { start } : {}), ...(CANVAS_END[DECK_END[end]] !== end ? { end } : {}) };
  if (Object.keys(own).length) beside.canvas_ends = own;
  return { block, beside };
}

/**
 * The deck's connector a canvas connector becomes: its block (box and mirrors from the ends it is drawn between) and
 * what stays beside it. `isBlock` says which board ids are blocks (an end on anything else -- a card, a window, a
 * sticky -- stays the canvas's own).
 */
export function connectorBlock(element: BoardElement, ends: ConnectorEnds, isBlock: (id: string) => boolean): { xywh: XYWH; data: Record<string, unknown> } {
  const { block, beside } = deckKeys(element.data, isBlock);
  const box = connectorBox(ends);
  if (box.flipH) block.flipH = true;
  if (box.flipV) block.flipV = true;
  return { xywh: box.xywh, data: { ...beside, block: { id: element.id, ...block } } };
}

/** A connector block read as the canvas connector its line layer, pins, words and ribbon work with. */
export function connectorView(element: BoardElement): BoardElement {
  const block = record(element.data.block);
  const ends = record(element.data.ends);
  const own = record(element.data.canvas_ends);
  const route = ROUTE_OF_PRESET[String(block.connectorPreset)] ?? "straight";
  const deckEnd = (value: unknown): CanvasEnd => CANVAS_END[(typeof value === "string" && value in CANVAS_END ? value : "none") as DeckEnd];
  const style: Record<string, unknown> = {
    route,
    start_arrow: typeof own.start === "string" ? own.start : deckEnd(block.headEnd),
    end_arrow: typeof own.end === "string" ? own.end : deckEnd(block.tailEnd),
    ...(typeof block.stroke === "string" ? { color: block.stroke } : {}),
    ...(typeof block.strokeWidth === "number" ? { width: block.strokeWidth } : {}),
    ...(block.strokeStyle === "dashed" ? { dash: "dash" } : block.strokeStyle === "dotted" ? { dash: "dot" } : {}),
    ...(typeof element.data.bend === "number" ? { bend: element.data.bend } : {}),
    ...(Array.isArray(element.data.offsets) ? { offsets: element.data.offsets } : {}),
    ...(Array.isArray(element.data.controls) ? { controls: element.data.controls } : {}),
    ...(typeof element.data.sag === "number" ? { sag: element.data.sag } : {}),
  };
  const data: Record<string, unknown> = {
    ...element.data,
    from: ends.from ?? (typeof block.startShapeId === "string" ? { element: block.startShapeId, anchor: "auto" } : undefined),
    to: ends.to ?? (typeof block.endShapeId === "string" ? { element: block.endShapeId, anchor: "auto" } : undefined),
    style,
    ...(typeof element.data.label === "string" ? { label: element.data.label } : {}),
  };
  for (const key of ["block", "legacy", "ends", "bend", "sag", "canvas_ends", "offsets", "controls"]) delete data[key];
  // (words taken away are stated as null by a patch: no words)
  if (typeof data.label !== "string" || !data.label) delete data.label;
  return { ...element, kind: "connector", data };
}

/**
 * A canvas connector patch (`from`, `to`, `style`, `label`: the line layer's and the ribbon's) written into the
 * connector block and what stays beside it; `ends`, when given, re-lays its box and mirrors.
 */
export function blockConnectorData(element: BoardElement, patch: Record<string, unknown>, isBlock: (id: string) => boolean, ends?: ConnectorEnds): { data: Record<string, unknown>; xywh?: XYWH } {
  const view = connectorView(element).data;
  const merged: Record<string, unknown> = { ...view, ...patch, style: { ...record(view.style), ...record(patch.style) } };
  if ("label" in patch && (patch.label === null || patch.label === "")) delete merged.label;
  const { block, beside } = deckKeys(merged, isBlock);
  const kept = record(element.data.block);
  // what the block says beyond the connector (its id, a shadow or effect set elsewhere) is kept
  const next: Record<string, unknown> = { ...kept, ...block, id: element.id };
  for (const key of ["route", "strokeStyle", "stroke", "strokeWidth", "startShapeId", "endShapeId", "startAnchor", "endAnchor"]) if (!(key in block)) delete next[key];
  let xywh: XYWH | undefined;
  if (ends) {
    const box = connectorBox(ends);
    xywh = box.xywh;
    if (box.flipH) next.flipH = true;
    else delete next.flipH;
    if (box.flipV) next.flipV = true;
    else delete next.flipV;
  }
  const data: Record<string, unknown> = {
    block: next,
    ends: beside.ends,
    bend: beside.bend ?? null,
    sag: beside.sag ?? null,
    offsets: beside.offsets ?? null,
    controls: beside.controls ?? null,
    label: beside.label ?? null,
    canvas_ends: beside.canvas_ends ?? null,
  };
  return { data, ...(xywh ? { xywh } : {}) };
}

/** A wire on the board as the canvas works with it: an older connector as it is, a connector block as its view. */
export function wireOf(element: BoardElement | undefined): BoardElement | null {
  if (!element) return null;
  if (element.kind === "connector") return element;
  return isConnectorBlock(element) ? connectorView(element) : null;
}

/** Whether an element is a wire (an older connector or a connector block). */
export function isWire(element: BoardElement | undefined): boolean {
  return Boolean(element) && (element!.kind === "connector" || isConnectorBlock(element));
}

/** Whether a wire has an end on a page window (its drawing depends on this person's windows: not re-laid in data). */
export function wireOnWindow(element: BoardElement): boolean {
  const view = wireOf(element);
  return Boolean(view) && ["from", "to"].some((side) => "window" in record(view!.data[side]));
}

/**
 * Where a wire's ends stand before its line is laid: an end on a board element at its middle, a free point where it is
 * (an end on a window, unknown here, at the other end). The canvas lays the line exactly when it is drawn.
 */
export function roughEnds(data: Record<string, unknown>, rectOf: (id: string) => XYWH | undefined): ConnectorEnds {
  const at = (side: "from" | "to"): { x: number; y: number } | null => {
    const end = record(data[side]);
    if (typeof end.element === "string") {
      const box = rectOf(end.element);
      return box ? { x: box[0] + box[2] / 2, y: box[1] + box[3] / 2 } : null;
    }
    if (Array.isArray(end.point) && typeof end.point[0] === "number" && typeof end.point[1] === "number") return { x: end.point[0], y: end.point[1] };
    return null;
  };
  const from = at("from");
  const to = at("to");
  return { from: from ?? to ?? { x: 0, y: 0 }, to: to ?? from ?? { x: 0, y: 0 } };
}

/**
 * A wire put as the board would make it (`kind: "connector"`, its canvas data) made as the deck's connector instead:
 * the same id, order and place in a group.
 */
export function connectorPutAsBlock<T extends { op: "put"; id: string; kind: string; xywh: XYWH; data: Record<string, unknown> }>(
  op: T,
  isBlock: (id: string) => boolean,
  rectOf: (id: string) => XYWH | undefined,
): T {
  const made = connectorBlock({ id: op.id, kind: "connector", xywh: op.xywh, z: "", group_id: null, version: 0, data: op.data } as BoardElement, roughEnds(op.data, rectOf), isBlock);
  return { ...op, kind: "block", xywh: made.xywh, data: made.data };
}
