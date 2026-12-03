"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { inkStrokePathData } from "@/lib/office-ink-smooth";
import { installPenInkTouchGuard, loadDrawWithTouch, useDrawWithTouch } from "@/lib/draw-with-touch";
import { useInkTouchShield } from "@/lib/ink-touch-shield";
import { CANVAS_INK_HOLES, clipPathWithHoles } from "@/lib/mrnote-workspace/whiteboard/chrome";
import { cutBoardInk, inkBounds, inkElementStrokes } from "@/lib/mrnote-workspace/whiteboard/ink-erase";
import { inkToShapeOps } from "@/lib/mrnote-workspace/whiteboard/ink-convert";
import { deckMade } from "@/lib/mrnote-workspace/whiteboard/ppt/upgrade";
import { documentInkEraserRadiusPx, type DocumentInkEraser } from "@/lib/document-ink";
import { mountInkLayer, type InkLayerController, type InkLayerStroke, type InkStrokeGroup } from "@/lib/workspace-objects/ink-layer";
import { newElementId, type BoardElement, type BoardOp, type XYWH } from "@/lib/mrnote-workspace/whiteboard/model";
import type { BoardStore } from "@/lib/mrnote-workspace/whiteboard/store";

import styles from "./whiteboard.module.css";

export type BoardInkTool = "pen" | "highlighter" | "eraser";

interface Stored {
  points: { x: number; y: number; pressure?: number }[];
  tool: InkLayerStroke["tool"];
  color: string;
  width: number;
  opacity: number;
  id?: string;
}

// (in the element's box: a moved or resized ink element's strokes go with it -- ink-erase's placedInkStrokes)
const strokesOf = (element: BoardElement): Stored[] => inkElementStrokes<Stored>(element);
const strokeId = (element: BoardElement, index: number, stroke: Stored) => stroke.id ?? `${element.id}:${index}`;

const bounds = inkBounds;

/** How far from a stroke a press still takes the ink, screen px (a pen line is a pixel or two wide). */
export const INK_HIT_REACH_PX = 6;






export function InkArt({ element, reach = INK_HIT_REACH_PX }: { element: BoardElement; reach?: number }) {
  const [x, y, w, h] = element.xywh;
  const strokes = strokesOf(element);
  return (
    <svg className={styles.shapeArt} width={w} height={h} viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true">
      {strokes.map((stroke, index) => (
        <path
          key={`hit:${strokeId(element, index, stroke)}`}
          data-ink-hit=""
          d={inkStrokePathData(stroke.points)}
          fill="none"
          stroke="transparent"
          strokeWidth={stroke.width + 2 * Math.max(0, reach)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {strokes.map((stroke, index) => (
        <path
          key={strokeId(element, index, stroke)}
          d={inkStrokePathData(stroke.points)}
          fill="none"
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeOpacity={stroke.opacity}
          strokeLinecap={stroke.tool === "highlighter" ? "butt" : "round"}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

interface InkSurfaceProps {
  store: BoardStore;
  notebookId: string;
  tool: BoardInkTool;
  color: string;
  /** The pen box's pen (tool, colour, width); without it the board's default pen. */
  pen?: { tool: "pen" | "pencil" | "highlighter"; color: string; widthPt: number };
  /** The eraser's kind (the dock's pen box: Stroke, Small, Medium). */
  eraser?: DocumentInkEraser;
  /** Ink to Shape: a stroke that is a shape lands as that shape. */
  inkToShape?: boolean;
  /** Client px -> world, and the canvas zoom (screen px per world unit). */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  frame(): { left: number; top: number; scale: number };
  /** A key for the next element on top. */
  topKey(): string;
}

/** The writing surface over the canvas, while the pen or the eraser is the board's tool. */
export function InkSurface(props: InkSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<InkLayerController | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  
  // Surface Pen, pointerType "pen" -- always inks; a finger inks while Draw with Touch is on and otherwise pans the
  // canvas (the shield pans the canvas's own scroller for it), so the hand resting beside the pen marks nothing
  const drawWithTouch = useDrawWithTouch();
  const [surfaceNode, setSurfaceNode] = useState<HTMLDivElement | null>(null);
  const setSurface = useCallback((node: HTMLDivElement | null) => {
    surfaceRef.current = node;
    setSurfaceNode(node);
  }, []);
  const [panAnchor] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-testid='notebook-canvas-viewport'] .wm-canvas-zoom-layer"),
  );
  useInkTouchShield(panAnchor, !drawWithTouch, surfaceNode);
  useEffect(() => (surfaceNode ? installPenInkTouchGuard(surfaceNode) : undefined), [surfaceNode]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return undefined;
    const { store, notebookId } = latest.current;
    const inkElements = () => store.order().map((id) => store.get(id)).filter((element): element is BoardElement => element?.kind === "ink");
    const controller = mountInkLayer({
      address: { notebookId, pageId: "canvas" },
      surface,
      toHost: (clientX, clientY) => latest.current.toWorld(clientX, clientY),
      toSurface: (x, y) => {
        const { left, top, scale } = latest.current.frame();
        const rect = surface.getBoundingClientRect();
        return { x: left + x * scale - rect.left, y: top + y * scale - rect.top };
      },
      scale: () => latest.current.frame().scale,
      commit: (strokes) => {
        if (!store.editable || strokes.length === 0) return null;
        const id = newElementId();
        const kept = strokes.map((stroke, index) => ({ ...stroke, id: stroke.id ?? `${id}:${index}` }));
        const put: BoardOp = { op: "put", id, kind: "ink", xywh: bounds(kept), z: latest.current.topKey(), data: { strokes: kept }, base_version: 0 };
        // Ink to Shape (the Draw tab's mode): the stroke lands as the shape it is -- one step to undo -- or as ink
        if (latest.current.inkToShape) {
          const drawn = { id, kind: "ink", xywh: put.xywh, z: put.z, version: 0, data: put.data } as unknown as BoardElement;
          const shaped = inkToShapeOps([drawn], newElementId, latest.current.topKey);
          if (shaped) {
            // (the shape the stroke becomes is the deck's: CANVAS-PPT-PORT)
            store.perform(deckMade([put, ...shaped], store));
            return id;
          }
        }
        store.perform([put]);
        return id;
      },
      groups: (): InkStrokeGroup[] =>
        inkElements().map((element) => {
          const [x, y, w, h] = element.xywh;
          return { id: element.id, strokeIds: strokesOf(element).map((stroke, index) => strokeId(element, index, stroke)), bounds: { x, y, width: w, height: h } };
        }),
      strokes: (groupId) =>
        inkElements()
          .filter((element) => !groupId || element.id === groupId)
          .flatMap((element) => strokesOf(element).map((stroke, index) => ({ ...stroke, id: strokeId(element, index, stroke) }) as InkLayerStroke)),
      erase: (strokeIds) => {
        if (!store.editable) return false;
        const gone = new Set(strokeIds);
        const ops: BoardOp[] = [];
        for (const element of inkElements()) {
          const strokes = strokesOf(element);
          const kept = strokes.filter((stroke, index) => !gone.has(strokeId(element, index, stroke)));
          if (kept.length === strokes.length) continue;
          ops.push(
            kept.length
              ? { op: "patch", id: element.id, set: { xywh: bounds(kept), data: { strokes: kept.map((stroke, index) => ({ ...stroke, id: strokeId(element, index, stroke) })) } } }
              : { op: "delete", id: element.id },
          );
        }
        if (ops.length) store.perform(ops);
        return true;
      },
      editable: () => store.editable,
      penOnly: () => !loadDrawWithTouch(),
      // the Small and Medium Erasers: the ink under the eraser goes, the pieces either side stay
      cut: (path, radiusPx) => {
        if (!store.editable) return false;
        const ops = cutBoardInk(inkElements(), path, radiusPx / Math.max(0.01, latest.current.frame().scale), (elementId) => `${elementId}:${newElementId()}`);
        if (!ops) return false;
        store.perform(ops);
        return true;
      },
    });
    controllerRef.current = controller;
    // the landed ink the layer draws follows the canvas as it pans and zooms
    const refresh = () => controller.refresh();
    const viewport = document.querySelector<HTMLElement>("[data-testid='notebook-canvas-viewport']");
    viewport?.addEventListener("scroll", refresh, { passive: true });
    const offStore = store.subscribe(refresh);
    const timer = window.setInterval(refresh, 250);
    return () => {
      viewport?.removeEventListener("scroll", refresh);
      offStore();
      window.clearInterval(timer);
      void controller.flush().finally(() => controller.destroy());
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (props.tool === "eraser")
      controller.setTool(!props.eraser || props.eraser === "stroke" ? { kind: "eraser", radius: 10 } : { kind: "eraser", radius: documentInkEraserRadiusPx(props.eraser), cut: true });
    else if (props.pen) controller.setTool({ kind: "pen", pen: props.pen });
    else controller.setTool({ kind: "pen", pen: { tool: props.tool, color: props.tool === "highlighter" ? "#ffe066" : props.color, widthPt: props.tool === "highlighter" ? 14 : 2.5 } });
  }, [props.color, props.eraser, props.pen, props.tool]);

  
  // surface has holes where they are, kept as they move (the pointer over the surface, the window resized)
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return undefined;
    let frame = 0;
    const cut = () => {
      frame = 0;
      const box = surface.getBoundingClientRect();
      const holes = [...document.querySelectorAll(CANVAS_INK_HOLES)].filter((node) => node !== surface && !surface.contains(node)).map((node) => node.getBoundingClientRect());
      surface.style.clipPath = clipPathWithHoles(box, holes);
    };
    const soon = () => {
      if (!frame) frame = window.requestAnimationFrame(cut);
    };
    cut();
    window.addEventListener("resize", soon);
    surface.addEventListener("pointermove", soon);
    const timer = window.setInterval(soon, 500);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
      window.removeEventListener("resize", soon);
      surface.removeEventListener("pointermove", soon);
    };
  }, []);

  const viewport = typeof document !== "undefined" ? document.querySelector<HTMLElement>("[data-testid='notebook-canvas-viewport']")?.getBoundingClientRect() : null;
  return (
    <div
      ref={setSurface}
      className={styles.inkSurface}
      data-testid="whiteboard-ink-surface"
      style={viewport ? { left: viewport.left, top: viewport.top, width: viewport.width, height: viewport.height } : undefined}
    />
  );
}
