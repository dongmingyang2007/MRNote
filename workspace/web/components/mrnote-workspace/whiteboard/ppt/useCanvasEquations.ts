"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * Equations on the canvas are the deck's (CANVAS-PPT-PORT P1): PowerPoint's equation hook (`usePresentationEquations`)
 * run with the canvas as its one slide (`canvas-deck-host`). Insert > Equation, editing an equation box in place (its
 * box editor and the Equation tab), Ink to Math, an equation joining a text box's words -- the hook's own behaviour;
 * the canvas gives it the board's blocks and takes its commits as one batch of board ops.
 */

import { useCallback, useLayoutEffect, useMemo, useState, type MutableRefObject, type RefObject } from "react";

import { usePresentationEquations } from "@/components/notebook/contents/presentation/usePresentationEquations";

import { newElementId } from "@/lib/mrnote-workspace/whiteboard/model";
import type { BoardStore } from "@/lib/mrnote-workspace/whiteboard/store";
import { CANVAS_SLIDE_ID, canvasSlide, slideCommitOps, type CanvasSlide, type CanvasView } from "@/lib/mrnote-workspace/whiteboard/ppt/canvas-deck-host";
import type { BoardOp } from "@/lib/mrnote-workspace/whiteboard/model";
import { scaleSlideSizeBlockContent } from "@/lib/presentation-slide-size";
import { newItemScale } from "@/lib/mrnote-workspace/whiteboard/new-item-scale";






function readableWhenZoomedOut(ops: BoardOp[], at: CanvasView): BoardOp[] {
  const viewport = typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-testid='notebook-canvas-viewport']");
  const factor = newItemScale(viewport && at.width > 0 ? viewport.getBoundingClientRect().width / at.width : 1);
  if (factor === 1) return ops;
  return ops.map((op) => {
    if (op.op !== "put" || op.kind !== "block") return op;
    const [x, y, w, h] = op.xywh;
    const block = (op.data as { block?: Record<string, unknown> }).block;
    return {
      ...op,
      xywh: [Math.round(x + w / 2 - (w * factor) / 2), Math.round(y + h / 2 - (h * factor) / 2), Math.round(w * factor), Math.round(h * factor)],
      data: { ...op.data, ...(block ? { block: scaleSlideSizeBlockContent(block, factor, 18) } : {}) },
    } as BoardOp;
  });
}

/** A ref whose value is read fresh from the board each time (the hook reads `slidesRef.current` when it acts). */
function liveRef<T>(read: () => T): MutableRefObject<T> {
  const ref = {} as MutableRefObject<T>;
  Object.defineProperty(ref, "current", { get: read, set: () => undefined, enumerable: true });
  return ref;
}

export function useCanvasEquations(args: {
  store: BoardStore;
  rootRef: RefObject<HTMLElement | null>;
  selection: ReadonlySet<string>;
  select: (id: string) => void;
  topKey: () => string;
  /** The part of the canvas in view (world px): the slide the deck's hook works on. */
  view: () => CanvasView;
  t: (key: string) => string;
  notify: (message: string, tone: "error" | "info") => void;
}) {
  const { store, rootRef, selection, select, topKey, view, t, notify } = args;
  // the slide the hook last read (an open editor's frame is on it: it stays while the editor is open)
  const [slideView] = useState(() => ({ last: null as CanvasView | null, frozen: null as CanvasView | null }));
  const currentView = useCallback(() => {
    const now = slideView.frozen ?? view();
    slideView.last = now;
    return now;
  }, [slideView, view]);
  // the selection as of the last render, read when the hook acts (a box, not a React ref: read only in callbacks)
  const [selectionBox] = useState(() => ({ current: selection }));
  useLayoutEffect(() => {
    selectionBox.current = selection;
  }, [selection, selectionBox]);
  const slidesRef = useMemo(() => liveRef<CanvasSlide[]>(() => [canvasSlide(store, currentView())]), [currentView, store]);
  const activeIndexRef = useMemo(() => ({ current: 0 }), []);
  const selectedBlockIdsRef = useMemo(
    () => liveRef<ReadonlySet<string>>(() => new Set([...selectionBox.current].filter((id) => store.get(id)?.kind === "block"))),
    [selectionBox, store],
  );
  const textSelectionRef = useMemo(() => ({ current: null as { blockId: string; start: number; end: number } | null }), []);
  const commitSlides = useCallback(
    (slides: CanvasSlide[]) => {
      const after = slides.find((slide) => slide.id === CANVAS_SLIDE_ID) ?? slides[0];
      if (!after) return;
      const at = (after.view as CanvasView | undefined) ?? currentView();
      const ops = readableWhenZoomedOut(slideCommitOps(store, canvasSlide(store, at), after, topKey, at), at);
      if (ops.length) store.perform(ops);
    },
    [currentView, store, topKey],
  );
  const equations = usePresentationEquations<CanvasSlide>({
    readOnly: !store.editable,
    t,
    notify,
    rootRef,
    slideCanvasRef: rootRef,
    slidesRef,
    activeIndexRef,
    selectedBlockIdsRef,
    textSelectionRef,
    textSelection: null,
    commitSlides,
    selectBlock: select,
    restoreCaret: () => undefined,
    newId: newElementId,
    maxBlocksPerSlide: 10_000,
  });
  // while an editor is open its slide stays where it was opened (a pan moves the canvas, not the frame)
  const { editorOpen } = equations;
  useLayoutEffect(() => {
    slideView.frozen = editorOpen ? slideView.last : null;
  }, [editorOpen, slideView]);
  return { ...equations, slideView: () => slideView.frozen ?? slideView.last };
}
