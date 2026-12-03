/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { DocumentInkPreset } from "@/lib/document-ink";
import { inkStrokePathData } from "@/lib/office-ink-smooth";
import { readOfficeInkStrokes, type OfficeInkReadingOutcome } from "@/lib/office-ink-recognition";
import { WetInkLayer } from "@/lib/office-wet-ink-layer";

import { serializeObjectAddress, type ObjectAddress, type ObjectEditorKind } from "./address";

export interface InkLayerPoint {
  x: number;
  y: number;
  /** 0..1 when the pen reports pressure. */
  p?: number;
  /** ms since the stroke began. */
  t?: number;
}

export interface InkLayerStroke {
  /** Assigned by the host on commit; absent while wet. */
  id?: string;
  points: InkLayerPoint[];
  tool: "pen" | "pencil" | "highlighter";
  color: string;
  /** In the host's units. */
  width: number;
  opacity: number;
}

export interface InkStrokeGroup {
  /** The id an `i:<groupId>` address names. */
  id: string;
  strokeIds: string[];
  bounds: { x: number; y: number; width: number; height: number };
  /** What recognition last read, kept beside the ink (the ink itself stays). */
  recognized?: { kind: "text" | "math" | "shape"; value: string } | null;
}

/**
 * The eraser takes whole strokes (Office's Stroke Eraser, `radius` in host units), or -- `cut`, with a host that can
 * `cut` -- rubs out only the ink under it (the Small and Medium Erasers, `radius` in screen px).
 */
export type InkLayerTool =
  | { kind: "pen"; pen: Pick<DocumentInkPreset, "tool" | "color" | "widthPt"> }
  | { kind: "eraser"; radius: number; cut?: boolean }
  | { kind: "off" };

/** What the editor provides to host a layer. */
export interface InkLayerHost {
  /** The page (and, for per-page surfaces, the object) the ink belongs to. */
  address: ObjectAddress;
  /** The element the layer covers; the overlay is appended to it. */
  surface: HTMLElement;
  /** Client px -> host units; null when the point is outside any inkable area. */
  toHost(clientX: number, clientY: number): { x: number; y: number } | null;
  /** Host units -> px inside `surface` (for drawing wet and landed ink). */
  toSurface(x: number, y: number): { x: number; y: number };
  /** Screen px per host unit at (x, y): stroke widths scale with zoom. */
  scale(): number;
  /** Store finished strokes through the host's own save path; answers their group id. */
  commit(strokes: InkLayerStroke[]): Promise<string | null> | string | null;
  /** Ink already in the host (eraser, lasso, recognition, mirrors). */
  groups(): InkStrokeGroup[];
  strokes(groupId?: string): InkLayerStroke[];
  /** Remove strokes; false when the host is read-only. */
  erase(strokeIds: string[]): boolean;
  /**
   * Rub out the ink within `radiusPx` (screen px) of the eraser's `path` (host units), keeping the pieces either side
   * (the shared cut, documentInkEraserCut); true when anything changed. Without it a cutting eraser takes whole strokes.
   */
  cut?(path: Array<{ x: number; y: number }>, radiusPx: number): boolean;
  /** Fingers pan and only the pen writes when true (iPad), as the Draw tabs decide. */
  penOnly?(): boolean;
  /** False: read-only; the layer shows ink and takes no input. */
  editable(): boolean;
}

export interface InkLayerController {
  setTool(tool: InkLayerTool): void;
  tool(): InkLayerTool;
  /** Redraw from the host (zoom, scroll, ink changed elsewhere). */
  refresh(): void;
  /** Land any wet strokes now (before a save, a mode switch). */
  flush(): Promise<void>;
  /** Read a group as text or a formula (LaTeX); the ink is kept. */
  recognize(groupId: string, mode: "text" | "math", options?: { language?: string | null; signal?: AbortSignal }): Promise<OfficeInkReadingOutcome>;
  groups(): InkStrokeGroup[];
  destroy(): void;
}

/** An editor's own ink surface, exposed through the same controller. */
export type InkLayerBinding = (address: ObjectAddress) => InkLayerController | null;

const bindings = new Map<ObjectEditorKind, InkLayerBinding>();
const mounted = new Map<string, InkLayerController>();

export function registerInkLayerBinding(editor: ObjectEditorKind, binding: InkLayerBinding): () => void {
  bindings.set(editor, binding);
  return () => {
    if (bindings.get(editor) === binding) bindings.delete(editor);
  };
}

/** The ink controller of an open page: its editor's own surface, or a mounted overlay. */
export function inkLayerFor(address: ObjectAddress, editor: ObjectEditorKind): InkLayerController | null {
  return mounted.get(serializeObjectAddress(address)) ?? bindings.get(editor)?.(address) ?? null;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const SETTLE_MS = 900;

function strokeElement(stroke: InkLayerStroke, host: InkLayerHost, ownerDocument: Document): SVGPathElement {
  const path = ownerDocument.createElementNS(SVG_NS, "path");
  const points = stroke.points.map((point) => host.toSurface(point.x, point.y));
  path.setAttribute("d", inkStrokePathData(points));
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", stroke.color);
  path.setAttribute("stroke-width", String(Math.max(0.5, stroke.width * host.scale())));
  path.setAttribute("stroke-linecap", stroke.tool === "highlighter" ? "butt" : "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("stroke-opacity", String(stroke.opacity));
  if (stroke.id) path.setAttribute("data-ink-stroke", stroke.id);
  return path;
}

function boundsOf(strokes: readonly InkLayerStroke[]): { x: number; y: number; width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const point of stroke.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Group strokes that were written together: close in time order and in space. */
export function groupInkStrokes(strokes: readonly InkLayerStroke[], gap: number): InkLayerStroke[][] {
  const groups: InkLayerStroke[][] = [];
  for (const stroke of strokes) {
    const box = boundsOf([stroke]);
    const home = groups.find((group) => {
      const g = boundsOf(group);
      return box.x <= g.x + g.width + gap && box.x + box.width >= g.x - gap && box.y <= g.y + g.height + gap && box.y + box.height >= g.y - gap;
    });
    if (home) home.push(stroke);
    else groups.push([stroke]);
  }
  return groups;
}

/**
 * Mount the shared ink overlay on a host surface. Pointer capture, wet ink,
 * the eraser and recognition are the layer's; storage is the host's.
 */
export function mountInkLayer(host: InkLayerHost): InkLayerController {
  const ownerDocument = host.surface.ownerDocument;
  const svg = ownerDocument.createElementNS(SVG_NS, "svg");
  svg.setAttribute("data-mr-ink-layer", "");
  svg.setAttribute("aria-hidden", "true");
  Object.assign(svg.style, { position: "absolute", inset: "0", width: "100%", height: "100%", overflow: "visible", pointerEvents: "none", touchAction: "none", zIndex: "5" });
  const landed = ownerDocument.createElementNS(SVG_NS, "g");
  const wetGroup = ownerDocument.createElementNS(SVG_NS, "g");
  const live = ownerDocument.createElementNS(SVG_NS, "path");
  live.setAttribute("fill", "none");
  live.setAttribute("stroke-linecap", "round");
  live.setAttribute("stroke-linejoin", "round");
  svg.append(landed, wetGroup, live);
  if (getComputedStyle(host.surface).position === "static") host.surface.style.position = "relative";
  host.surface.appendChild(svg);

  const wetLayer = new WetInkLayer<InkLayerStroke>((stroke, doc) => strokeElement(stroke, host, doc));
  wetLayer.mount(wetGroup);
  let wet: InkLayerStroke[] = [];
  let tool: InkLayerTool = { kind: "off" };
  let current: InkLayerStroke | null = null;
  let pointerId: number | null = null;
  let startedAt = 0;
  let settle: ReturnType<typeof setTimeout> | null = null;
  let landing: Promise<void> = Promise.resolve();
  let destroyed = false;

  const paintLanded = () => {
    landed.replaceChildren(...host.strokes().map((stroke) => strokeElement(stroke, host, ownerDocument)));
  };

  const arm = () => {
    const on = tool.kind !== "off" && host.editable();
    svg.style.pointerEvents = on ? "auto" : "none";
    svg.style.cursor = !on ? "" : tool.kind === "eraser" ? "cell" : "crosshair";
  };

  const land = (): Promise<void> => {
    if (settle) clearTimeout(settle);
    settle = null;
    if (wet.length === 0) return landing;
    const batch = wet;
    wet = [];
    landing = landing
      .then(async () => {
        await host.commit(batch);
      })
      .catch(() => {
        // The host refused (read-only, offline save failed): the strokes stay wet.
        wet = [...batch, ...wet];
      })
      .then(() => {
        if (destroyed) return;
        wetLayer.sync(wet);
        paintLanded();
      });
    return landing;
  };

  let eraserFrom: { x: number; y: number } | null = null;
  const eraseAt = (clientX: number, clientY: number) => {
    if (tool.kind !== "eraser") return;
    const at = host.toHost(clientX, clientY);
    if (!at) return;
    if (tool.cut && host.cut) {
      // the path since the last sample: a quick stroke of the eraser misses nothing between two samples
      const path = eraserFrom ? [eraserFrom, at] : [at];
      eraserFrom = at;
      if (host.cut(path, tool.radius)) paintLanded();
      return;
    }
    const radius = tool.radius;
    const hit = host
      .strokes()
      .filter((stroke) => stroke.id && stroke.points.some((point) => Math.hypot(point.x - at.x, point.y - at.y) <= radius + stroke.width / 2))
      .map((stroke) => stroke.id as string);
    if (hit.length > 0 && host.erase(hit)) paintLanded();
    const before = wet.length;
    wet = wet.filter((stroke) => !stroke.points.some((point) => Math.hypot(point.x - at.x, point.y - at.y) <= radius + stroke.width / 2));
    if (wet.length !== before) wetLayer.sync(wet);
  };

  const onDown = (event: PointerEvent) => {
    if (tool.kind === "off" || !host.editable() || pointerId !== null) return;
    if (event.pointerType === "touch" && host.penOnly?.()) return; // fingers pan
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const at = host.toHost(event.clientX, event.clientY);
    if (!at) return;
    event.preventDefault();
    pointerId = event.pointerId;
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      // a synthetic pointer: no capture, the move/up listeners still run
    }
    if (settle) clearTimeout(settle);
    if (tool.kind === "eraser") {
      eraserFrom = null;
      eraseAt(event.clientX, event.clientY);
      return;
    }
    startedAt = event.timeStamp;
    const pen = tool.pen;
    current = {
      points: [{ ...at, p: event.pointerType === "pen" ? event.pressure : undefined, t: 0 }],
      tool: pen.tool === "highlighter" ? "highlighter" : pen.tool === "pencil" ? "pencil" : "pen",
      color: pen.color,
      width: pen.widthPt,
      opacity: pen.tool === "highlighter" ? 0.5 : 1,
    };
    live.setAttribute("stroke", current.color);
    live.setAttribute("stroke-opacity", String(current.opacity));
    live.setAttribute("stroke-width", String(Math.max(0.5, current.width * host.scale())));
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    if (tool.kind === "eraser") {
      eraseAt(event.clientX, event.clientY);
      return;
    }
    if (!current) return;
    const samples = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
    for (const sample of samples.length > 0 ? samples : [event]) {
      const at = host.toHost(sample.clientX, sample.clientY);
      if (!at) continue;
      current.points.push({ ...at, p: sample.pointerType === "pen" ? sample.pressure : undefined, t: sample.timeStamp - startedAt });
    }
    live.setAttribute("d", inkStrokePathData(current.points.map((point) => host.toSurface(point.x, point.y))));
  };

  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    try {
      svg.releasePointerCapture(event.pointerId);
    } catch {
      // not captured
    }
    live.removeAttribute("d");
    if (!current) return;
    const stroke = current;
    current = null;
    if (event.type === "pointercancel") return;
    wet = [...wet, stroke];
    wetLayer.sync(wet);
    settle = setTimeout(() => void land(), SETTLE_MS);
  };

  svg.addEventListener("pointerdown", onDown);
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerup", onUp);
  svg.addEventListener("pointercancel", onUp);
  paintLanded();
  arm();

  const controller: InkLayerController = {
    setTool(next) {
      const leaving = tool.kind !== next.kind;
      tool = next;
      arm();
      if (leaving && next.kind !== "pen") void land();
    },
    tool: () => tool,
    refresh() {
      paintLanded();
      const again = wet;
      wetLayer.sync([]);
      wetLayer.sync(again);
      arm();
    },
    flush: () => land(),
    groups: () => host.groups(),
    async recognize(groupId, mode, options = {}) {
      const strokes = host.strokes(groupId);
      if (strokes.length === 0) return { kind: "unread" };
      return readOfficeInkStrokes(
        host.address.pageId,
        mode,
        strokes.map((stroke) => stroke.points.map((point) => ({ x: point.x, y: point.y }))),
        { language: options.language, signal: options.signal },
      );
    },
    destroy() {
      destroyed = true;
      if (settle) clearTimeout(settle);
      void land();
      svg.removeEventListener("pointerdown", onDown);
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", onUp);
      svg.removeEventListener("pointercancel", onUp);
      wetLayer.mount(null);
      svg.remove();
      mounted.delete(serializeObjectAddress(host.address));
    },
  };
  mounted.set(serializeObjectAddress(host.address), controller);
  return controller;
}

export { boundsOf as inkStrokeBounds };
