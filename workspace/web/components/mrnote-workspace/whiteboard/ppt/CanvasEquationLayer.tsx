"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * Equations on the canvas, PowerPoint's way (CANVAS-PPT-PORT P1): the deck's equation hook run on the canvas as one
 * slide (useCanvasEquations), its box editor drawn in the board's layer at the box's world place, and the Equation tab
 * at the bottom while an equation is written or an equation box is selected. Loaded on its own (next/dynamic) with the
 * switch on; the layer reaches it through `canvasEquationCommands` (a double click on an equation box, the dock's
 * Equation).
 */

import { useEffect, useMemo, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { toast } from "@/hooks/use-toast";
import { presentationEquationBoxSpan } from "@/lib/presentation-equation-buttons";
import type { BoardStore } from "@/lib/mrnote-workspace/whiteboard/store";
import { placedBlock, type CanvasView } from "@/lib/mrnote-workspace/whiteboard/ppt/canvas-deck-host";
import { provideCanvasEquationCommands, setCanvasEquationState } from "@/lib/mrnote-workspace/whiteboard/ppt/block-element";
import { PortalLayerProvider } from "@/components/ui/portal-host";

import { CanvasEquationRibbon } from "./CanvasEquationRibbon";
import styles from "../whiteboard.module.css";
import { useCanvasEquations } from "./useCanvasEquations";

export default function CanvasEquationLayer(props: {
  store: BoardStore;
  rootRef: RefObject<HTMLElement | null>;
  selection: ReadonlySet<string>;
  select: (id: string) => void;
  topKey: () => string;
  view: () => CanvasView;
  anchor: { left: number; offset: number; bottom: number; width: number } | null;
  popups: HTMLElement | null;
  /** The board's own ribbon or bar stands at the bottom (the Equation tab then waits for the writing). */
  otherRibbon: boolean;
}) {
  const t = useTranslations("console-notebooks");
  const equations = useCanvasEquations({
    store: props.store,
    rootRef: props.rootRef,
    selection: props.selection,
    select: props.select,
    topKey: props.topKey,
    view: props.view,
    t: (key) => t(key as "presentation.equation.placeholder"),
    notify: (message, tone) => toast({ variant: tone === "error" ? "destructive" : "default", description: message }),
  });
  const { editEquation, insertNewEquation } = equations;
  useEffect(
    () =>
      provideCanvasEquationCommands({
        edit: (id) => {
          const element = props.store.get(id);
          const block = element ? placedBlock(element, props.view()) : null;
          const span = block ? presentationEquationBoxSpan(block) : null;
          if (!block || !span) return false;
          editEquation(id, span);
          return true;
        },
        insertNew: () => insertNewEquation(),
      }),
    [editEquation, insertNewEquation, props.store],
  );
  // an equation box selected (by itself) shows the tab, as PowerPoint's does
  const selectedBox = useMemo(() => {
    if (props.selection.size !== 1) return false;
    const element = props.store.get([...props.selection][0] as string);
    const block = element ? placedBlock(element) : null;
    return Boolean(block && presentationEquationBoxSpan(block));
  }, [props.selection, props.store]);
  // the editor stands on the slide it was opened on: a box at that part of the canvas (world px), the frame inside it
  const root = props.rootRef.current;
  const at = equations.slideView();
  const host = root && equations.inPlaceEditor && at ? (
    <div className={styles.equationSlide} data-canvas-equation-slide="" style={{ left: at.x, top: at.y, width: at.width, height: at.height }}>
      {equations.inPlaceEditor}
    </div>
  ) : null;
  const showTab = equations.editorOpen || (selectedBox && !props.otherRibbon);
  // the box being written is drawn by its editor alone; the Equation tab takes the bottom from the context bar
  const editingId = equations.editorOpen ? (equations.activeEquation?.blockId ?? null) : null;
  useEffect(() => {
    setCanvasEquationState({ editing: editingId, tab: showTab });
  }, [editingId, showTab]);
  useEffect(() => () => setCanvasEquationState({ editing: null, tab: false }), []);
  return (
    <>
      {root && host ? createPortal(host, root) : null}
      {equations.dialog}
      {showTab
        ? createPortal(
            <PortalLayerProvider layer={props.popups}>
              <CanvasEquationRibbon equations={equations} editable={props.store.editable} anchor={props.anchor} />
            </PortalLayerProvider>,
            document.body,
          )
        : null}
    </>
  );
}
