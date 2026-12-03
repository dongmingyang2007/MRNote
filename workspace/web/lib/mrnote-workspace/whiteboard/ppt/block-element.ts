

import type { PresentationBlock } from "@/components/console/editor/native-document/documentCommands";

import { mergeRuns, runsFromText, textFromRuns, type TextRun } from "@/lib/presentation-runs";

import type { BoardElement } from "../model";

const SWITCH_KEY = "mr-board-ppt";

function searchFlag(name: string): string | null {
  try {
    return typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(name);
  } catch {
    return null;
  }
}

/** Whether the canvas draws (and its editor upgrades) the deck's own objects. */
export function boardPptObjects(): boolean {
  const flag = searchFlag("board-ppt");
  if (flag === "1" || flag === "0") return flag === "1";
  try {
    return typeof window === "undefined" || window.localStorage.getItem(SWITCH_KEY) !== "0";
  } catch {
    return true;
  }
}

/** Whether an upgraded board is drawn as it was (the revert switch: reads `data.legacy`, writes nothing). */
export function boardLegacyView(): boolean {
  return searchFlag("board-legacy") === "1";
}

export function boardConnectorUpgrade(): boolean {
  return searchFlag("board-connector-upgrade") !== "0";
}

export function boardPictureUpgrade(): boolean {
  return searchFlag("board-picture-upgrade") !== "0";
}

export function boardSmartArtUpgrade(): boolean {
  return searchFlag("board-smartart-upgrade") !== "0";
}

export function isBlockElement(element: BoardElement | undefined): boolean {
  return Boolean(element) && element!.kind === "block" && Boolean(element!.data.block) && typeof element!.data.block === "object";
}

/** The block an element holds, its id the element's. */
export function elementBlock(element: BoardElement): PresentationBlock | null {
  const block = element.data.block as Record<string, unknown> | undefined;
  if (!block || typeof block !== "object" || !["text", "shape", "image"].includes(String(block.type))) return null;
  return { ...block, id: element.id } as unknown as PresentationBlock;
}

/** What an upgraded element was (its original kind and data), for the revert view. */
export function legacyElement(element: BoardElement): BoardElement | null {
  const legacy = element.data.legacy as { kind?: unknown; data?: unknown } | undefined;
  if (!legacy || typeof legacy.kind !== "string" || !legacy.data || typeof legacy.data !== "object") return null;
  return { ...element, kind: legacy.kind as BoardElement["kind"], data: legacy.data as Record<string, unknown> };
}

/** What an element of kind `kind` is when drawn: an upgraded element as it was while the revert view is on. */
export function drawnAs(element: BoardElement, legacyView: boolean): BoardElement {
  // (an upgraded SmartArt's group is drawn as the SmartArt it was: P2)
  return legacyView && (element.kind === "block" || element.kind === "group") ? (legacyElement(element) ?? element) : element;
}

/**
 * Whether the revert view hides this element: a member the upgrade laid out for an older SmartArt (its group keeps
 * what the SmartArt was, which the view draws in its place) -- a member with its own record of what it was stays.
 */
export function hiddenInLegacyView(element: BoardElement, groupOf: (id: string) => BoardElement | undefined): boolean {
  if (element.kind !== "block" || !element.group_id || element.data.legacy) return false;
  const group = groupOf(element.group_id);
  return group?.kind === "group" && (group.data.legacy as { kind?: unknown } | undefined)?.kind === "smartart";
}

/** What the canvas's equation layer (CanvasEquationLayer, loaded with the switch on) offers the board. */
export interface CanvasEquationCommands {
  /** Open the equation box `id` in its editor (false: it is no equation box). */
  edit(id: string): boolean;
  /** Insert > Equation: a new equation box, as PowerPoint places it. */
  insertNew(): void;
}

let equationCommands: CanvasEquationCommands | null = null;

/** The equation layer's commands while it is mounted (returns the release). */
export function provideCanvasEquationCommands(commands: CanvasEquationCommands): () => void {
  equationCommands = commands;
  return () => {
    if (equationCommands === commands) equationCommands = null;
  };
}

export function canvasEquationCommands(): CanvasEquationCommands | null {
  return equationCommands;
}

/** Whether a block element is an equation box: a text box whose words are math alone (the read's rule, read.py). */
export function isEquationBox(element: BoardElement | undefined): boolean {
  if (!element || element.kind !== "block") return false;
  const block = element.data.block as { type?: unknown; runs?: unknown; paragraphs?: unknown } | undefined;
  if (block?.type !== "text") return false;
  const runs: { text?: unknown; math?: unknown }[] = [];
  if (Array.isArray(block.runs)) runs.push(...(block.runs as { text?: unknown; math?: unknown }[]));
  if (Array.isArray(block.paragraphs)) for (const paragraph of block.paragraphs as { runs?: unknown }[]) if (Array.isArray(paragraph?.runs)) runs.push(...(paragraph.runs as { text?: unknown; math?: unknown }[]));
  return runs.some((run) => run && typeof run.math === "object") && runs.every((run) => (run && typeof run.math === "object") || !String(run?.text ?? "").trim());
}

/** A text or shape block's words as runs (its own, or its text as one run), for writing them on the canvas. */
export function blockRuns(element: BoardElement): TextRun[] {
  const block = (element.data.block ?? {}) as { text?: unknown; runs?: unknown; paragraphs?: unknown };
  if (Array.isArray(block.runs) && block.runs.length) return mergeRuns((block.runs as TextRun[]).filter((run) => run && typeof run.text === "string"));
  if (Array.isArray(block.paragraphs) && block.paragraphs.length) {
    const lines = (block.paragraphs as { text?: unknown; runs?: unknown }[]).map((paragraph) =>
      Array.isArray(paragraph?.runs) ? (paragraph.runs as TextRun[]).filter((run) => run && typeof run.text === "string") : runsFromText(String(paragraph?.text ?? "")),
    );
    return mergeRuns(lines.flatMap((line, index) => (index ? [{ text: "\n" }, ...line] : line)));
  }
  return typeof block.text === "string" && block.text ? runsFromText(block.text) : [];
}

/** The patch that writes `runs` as a block's words (its text the runs' text, its paragraphs read from them again). */
export function blockWordsPatch(element: BoardElement, runs: readonly TextRun[]): Record<string, unknown> {
  const { paragraphs: _paragraphs, ...block } = (element.data.block ?? {}) as Record<string, unknown>;
  void _paragraphs;
  return { block: { ...block, id: element.id, text: textFromRuns([...runs]), runs: [...runs] } };
}

/** The block drawn without its words (while they are written over it). */
export function withoutWords(element: BoardElement): BoardElement {
  const { text: _text, runs: _runs, paragraphs: _paragraphs, ...block } = (element.data.block ?? {}) as Record<string, unknown>;
  void _text;
  void _runs;
  void _paragraphs;
  return { ...element, data: { ...element.data, block: { ...block, text: "" } } };
}

/** The size its words are written at, CSS px (a block states points with `textFontSizeUnit: "point"`, else design px;
 *  none stated: the renderer's 24 px). */
export function blockFontPx(element: BoardElement): number {
  const block = (element.data.block ?? {}) as { style?: { fontSize?: unknown }; textFontSizeUnit?: unknown; type?: unknown };
  if (typeof block.style?.fontSize !== "number") return 24;
  return block.textFontSizeUnit === "point" ? Math.round((block.style.fontSize * 4) / 3) : block.style.fontSize;
}

/** The element-level keys a block keeps beside its block (turn, mirror, lock, words for a reader, window, backdrop). */
const ELEMENT_LEVEL = ["rotation", "flip_h", "flip_v", "lock", "alt_text", "decorative", "lock_aspect", "over_window", "layer"] as const;

/**
 * A shape block as the canvas's Shape Format ribbon reads a shape (its fill, its line, its words' colour): the ribbon's
 * reading adapter for the deck's shape (CANVAS-PPT-PORT P1); its writes come back through `blockShapeData`.
 */
export function shapeView(element: BoardElement): BoardElement {
  const block = (element.data.block ?? {}) as Record<string, unknown>;
  const style = (block.style ?? {}) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  for (const key of ELEMENT_LEVEL) if (element.data[key] !== undefined) data[key] = element.data[key];
  return {
    ...element,
    kind: "shape",
    data: {
      ...data,
      preset: block.shape,
      fill: typeof block.fill === "string" ? block.fill : null,
      stroke: {
        color: typeof block.stroke === "string" ? block.stroke : "#3b5bdb",
        width: typeof block.strokeWidth === "number" ? block.strokeWidth : 2,
        dash: block.strokeStyle === "dashed" ? "dash" : block.strokeStyle === "dotted" ? "dot" : "solid",
      },
      ...(typeof style.color === "string" ? { text_color: style.color } : {}),
    },
  };
}

/** Whether a block element is the deck's text box (what the canvas ribbon's Font and Paragraph groups format; not an
 *  equation box, which has its own tab). */
export function isTextBlock(element: BoardElement | undefined): boolean {
  return Boolean(element) && element!.kind === "block" && (element!.data.block as { type?: unknown } | undefined)?.type === "text" && !isEquationBox(element);
}

/** Whether a block element is the deck's shape (what the Shape Format ribbon formats). */
export function isShapeBlock(element: BoardElement | undefined): boolean {
  return Boolean(element) && element!.kind === "block" && (element!.data.block as { type?: unknown } | undefined)?.type === "shape";
}

/** A Shape Format ribbon's patch (the canvas shape's keys) written into a shape block (the deck's keys). */
export function blockShapeData(element: BoardElement, patch: Record<string, unknown>): Record<string, unknown> {
  const block: Record<string, unknown> = { ...((element.data.block ?? {}) as Record<string, unknown>), id: element.id };
  const out: Record<string, unknown> = {};
  if ("fill" in patch) {
    if (patch.fill === null) block.fill = "transparent";
    else if (typeof patch.fill === "string") block.fill = patch.fill;
  }
  const stroke = patch.stroke as { color?: unknown; width?: unknown; dash?: unknown } | undefined;
  if (stroke && typeof stroke === "object") {
    if (typeof stroke.color === "string") block.stroke = stroke.color;
    if (typeof stroke.width === "number") block.strokeWidth = stroke.width;
    if (stroke.dash === "dash") block.strokeStyle = "dashed";
    else if (stroke.dash === "dot") block.strokeStyle = "dotted";
    else if (stroke.dash === "solid") delete block.strokeStyle;
  }
  if ("text_color" in patch) {
    const style = { ...((block.style ?? {}) as Record<string, unknown>) };
    if (typeof patch.text_color === "string") style.color = patch.text_color;
    else delete style.color;
    block.style = style;
  }
  // the element's own keys (lock, turn, ...) stay the element's
  for (const key of ELEMENT_LEVEL) if (key in patch) out[key] = patch[key];
  out.block = block;
  return out;
}

/** Which block's equation is being written (its own drawing hidden under the editor, as PowerPoint's
 *  `hiddenBlockId`), and whether the Equation tab stands at the bottom (the board's context bar gives way to it). */
let equationState: { editing: string | null; tab: boolean } = { editing: null, tab: false };
const equationListeners = new Set<() => void>();

export function setCanvasEquationState(next: { editing: string | null; tab: boolean }): void {
  if (next.editing === equationState.editing && next.tab === equationState.tab) return;
  equationState = next;
  equationListeners.forEach((listener) => listener());
}

export function canvasEquationState(): { editing: string | null; tab: boolean } {
  return equationState;
}

export function subscribeCanvasEquationState(listener: () => void): () => void {
  equationListeners.add(listener);
  return () => equationListeners.delete(listener);
}

/**
 * The canvas kind a thing reads as where the board names its things (the Selection Pane): a block as what it is in the
 * deck -- an equation box an equation, a SmartArt member (or the graphic's group) SmartArt, a picture a picture, a
 * text box text, any other block a shape; an element of an older kind as its own kind.
 */
export function canvasKindOf(element: BoardElement): string {
  if (element.kind === "group") return element.data.smartart ? "smartart" : "group";
  if (element.kind !== "block") return element.kind;
  const block = (element.data.block ?? {}) as Record<string, unknown>;
  if (typeof block.smartArtKind === "string" && typeof block.groupId === "string") return "smartart";
  if (isEquationBox(element)) return "equation";
  if (block.type === "image") return block.officeGraphicKind === "svg" ? "icon" : "image";
  if (block.type === "text") return "text";
  return "shape";
}

/** A block's words as plain text (its runs' or paragraphs' text; an equation's line text). */
export function blockWords(element: BoardElement): string {
  const block = (element.data.block ?? {}) as { text?: unknown; runs?: unknown; paragraphs?: unknown };
  const runText = (runs: unknown) => (Array.isArray(runs) ? runs.map((run) => (typeof (run as { text?: unknown })?.text === "string" ? (run as { text: string }).text : "")).join("") : "");
  if (Array.isArray(block.paragraphs)) {
    const words = block.paragraphs.map((paragraph) => runText((paragraph as { runs?: unknown })?.runs) || (typeof (paragraph as { text?: unknown })?.text === "string" ? (paragraph as { text: string }).text : "")).join(" ").trim();
    if (words) return words;
  }
  return runText(block.runs).trim() || (typeof block.text === "string" ? block.text.trim() : "");
}
