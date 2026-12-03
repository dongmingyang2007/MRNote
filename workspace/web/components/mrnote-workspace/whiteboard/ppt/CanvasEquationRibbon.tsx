"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * The canvas's Equation tab (CANVAS-PPT-PORT P1): PowerPoint's own (`PresentationEquationContextRibbon`, the shared
 * Office equation ribbon) in the canvas's single-frame ribbon, at the bottom over the dock -- shown while an equation
 * is being written, or an equation box is selected, as PowerPoint shows its Equation tab.
 */

import type { CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";

import { PresentationEquationContextRibbon } from "@/components/notebook/contents/presentation/PresentationEquationContextRibbon";

import type { useCanvasEquations } from "./useCanvasEquations";
import styles from "../whiteboard.module.css";

export function CanvasEquationRibbon(props: {
  equations: ReturnType<typeof useCanvasEquations>;
  editable: boolean;
  anchor: { left: number; offset: number; bottom: number; width: number } | null;
}) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const { equations, anchor } = props;
  const place: CSSProperties | undefined = anchor
    ? { left: anchor.left, bottom: anchor.bottom, ["--ribbon-offset" as string]: `${anchor.offset}px`, maxWidth: `${Math.max(240, anchor.width - 32)}px` }
    : undefined;
  return (
    <div
      className={`${styles.ribbon} office-ribbon-skin`}
      data-whiteboard-toolbar=""
      role="toolbar"
      aria-label={t("toolbar.equationTabLabel")}
      data-testid="whiteboard-ribbon"
      data-ribbon-kind="equation"
      style={place}
      // the keyboard stays in the equation being written (the ribbon's buttons act on it)
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        if (!(event.target as Element).closest("input, select, textarea")) event.preventDefault();
      }}
    >
      <PresentationEquationContextRibbon
        t={t as unknown as (key: string, values?: Record<string, string>) => string}
        locale={locale}
        disabled={!props.editable}
        layoutMode={equations.layoutMode}
        inputMode={equations.inputMode}
        onInputMode={equations.setEditorInputMode}
        onRefocusDraft={equations.focusDraft}
        selectedEquationLatex={equations.selectedEquationLatex}
        onInsertEquation={equations.insertEquation}
        onInsertNewEquation={equations.insertNewEquation}
        onLayoutMode={equations.setEditorLayoutMode}
        normalText={equations.normalText}
        onToggleNormalText={equations.toggleNormalText}
        runInEditor={equations.runInEditor}
      />
    </div>
  );
}
