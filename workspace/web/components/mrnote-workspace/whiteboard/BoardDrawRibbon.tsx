"use client";










/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useSyncExternalStore, type CSSProperties } from "react";
import { useTranslations } from "next-intl";

import { PdfDrawRibbonTab, type PdfDrawRibbonModel } from "@/components/notebook/contents/pdf/PdfDrawRibbonTab";
import { PdfRibbonCompactContext, PdfRibbonFitContext, usePdfRibbonFit } from "@/components/notebook/contents/pdf/pdfRibbonFit";
import { OfficeRibbonSurfaceStrip } from "@/components/office-ribbon/OfficeRibbonSurfaceStrip";
import { OfficeInkSwitch } from "@/components/office-ribbon/OfficeInkRibbon";
import { boardToolState, setBoardTool, subscribeBoardTool } from "@/lib/mrnote-workspace/whiteboard/events";
import { addBoardPen, removeBoardPen, updateBoardPen, useBoardPens } from "@/lib/mrnote-workspace/whiteboard/pens";

import styles from "./whiteboard.module.css";

/** The canvas shows the Draw ribbon while its tools are out on a board that can be written and a drawing tool is held. */
export function boardDrawRibbonShown(at: { toolsOpen: boolean; editable: boolean; shown: boolean; tool: string }): boolean {
  return at.toolsOpen && at.editable && at.shown && (at.tool === "pen" || at.tool === "eraser" || at.tool === "lasso");
}

export function BoardDrawRibbon(props: {
  anchor: { left: number; offset: number; bottom: number; width: number } | null;
  editable: boolean;
  /** Whether the board holds any ink (the erasers have something to take). */
  inkPresent: boolean;
}) {
  const t = useTranslations("console-notebooks");
  // the editors' fold: the band measured as the PDF ribbon measures its own (marker in the track, the body its scroller)
  const fit = usePdfRibbonFit("draw");
  const toolState = useSyncExternalStore(subscribeBoardTool, boardToolState, boardToolState);
  const profile = useBoardPens();
  const selectedId = profile.pens.some((pen) => pen.id === toolState.penId) ? toolState.penId : (profile.pens[0]?.id ?? toolState.penId);
  const model: PdfDrawRibbonModel = {
    writable: props.editable,
    tool: toolState.tool === "pen" ? "draw" : toolState.tool === "eraser" ? "eraser" : toolState.tool === "lasso" ? "lasso" : null,
    setTool: (next) => setBoardTool({ tool: next === "draw" ? "pen" : next === "eraser" ? "eraser" : next === "lasso" ? "lasso" : "select" }),
    eraserKind: toolState.eraser,
    chooseEraserKind: (kind) => setBoardTool({ eraser: kind, tool: "eraser" }),
    inkPresent: props.inkPresent,
    lasso: true,
    pens: {
      profile,
      selectedId,
      choosePen: (pen) => setBoardTool({ penId: pen.id, tool: "pen" }),
      updatePen: updateBoardPen,
      removePen: removeBoardPen,
      addPen: (tool) => setBoardTool({ penId: addBoardPen(tool), tool: "pen" }),
    },
    hideRibbon: null,
  };
  const place: CSSProperties | undefined = props.anchor
    ? {
        left: props.anchor.left,
        bottom: props.anchor.bottom,
        ["--ribbon-offset" as string]: `${props.anchor.offset}px`,
        maxWidth: `${Math.max(240, props.anchor.width - 32)}px`,
      }
    : undefined;
  return (
    <div
      className={styles.ribbon}
      data-whiteboard-toolbar=""
      role="toolbar"
      aria-label={t("toolbar.draw")}
      data-testid="whiteboard-ribbon"
      data-ribbon-kind="draw"
      style={place}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {

}
      <div className={`${styles.drawRibbonShell} pdf-office-ribbon-shell`}>
        <div className={`${styles.drawRibbonSkin} office-ribbon-skin`}>
          <PdfRibbonFitContext.Provider value={fit.collapsed}>
            <PdfRibbonCompactContext.Provider value={fit.compacted}>
              <OfficeRibbonSurfaceStrip
                surface="home"
                density="office"
                activeTab="draw"
                scrollLeftLabel={t("toolbar.ribbonScrollLeft")}
                scrollRightLabel={t("toolbar.ribbonScrollRight")}
                testIds={{ body: "canvas-draw-band", track: "canvas-draw-track", scrollLeft: "canvas-draw-scroll-left", scrollRight: "canvas-draw-scroll-right" }}
              >
                <span ref={fit.attachMarker} hidden aria-hidden="true" data-pdf-ribbon-fit-marker="" />
                <PdfDrawRibbonTab t={t} model={model} testIdPrefix="canvas-draw">
                  {/* the tab's slot for a host's own commands after the pens: Ink to Shape folds with them */}
                  <OfficeInkSwitch
                    on={toolState.inkToShape}
                    name={t("toolbar.drawInkToShape")}
                    disabled={!props.editable}
                    testId="canvas-draw-ink-to-shape"
                    onToggle={() => setBoardTool({ inkToShape: !toolState.inkToShape })}
                  />
                </PdfDrawRibbonTab>
              </OfficeRibbonSurfaceStrip>
            </PdfRibbonCompactContext.Provider>
          </PdfRibbonFitContext.Provider>
        </div>
      </div>
    </div>
  );
}
