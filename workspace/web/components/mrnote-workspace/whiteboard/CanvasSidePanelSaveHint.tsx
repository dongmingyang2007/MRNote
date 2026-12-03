"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { canvasCoveredTop } from "@/lib/canvas-covered-edge";
import { SIDE_PANEL_SAVE_EVENT, sidePanelSaveState, type SidePanelSaveEventDetail } from "@/lib/workspace-objects/side-panel-save";

export function CanvasSidePanelSaveHint() {
  const t = useTranslations("console-notebooks");
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [shell, setShell] = useState<HTMLElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const found = anchor.current?.closest<HTMLElement>(".wm-canvas-shell") ?? null;
    setShell(found);
    if (!found) return;
    const onSave = (event: Event) => setFailed((event as CustomEvent<SidePanelSaveEventDetail>).detail?.state?.save === "failed");
    setFailed(sidePanelSaveState(found)?.save === "failed");
    found.addEventListener(SIDE_PANEL_SAVE_EVENT, onSave);
    return () => found.removeEventListener(SIDE_PANEL_SAVE_EVENT, onSave);
  }, []);

  const top = shell ? canvasCoveredTop(shell.querySelector("[data-testid='notebook-canvas-viewport']")) + 8 : 8;
  return (
    <span ref={anchor} style={{ display: "contents" }}>
      {shell && failed
        ? createPortal(
            <button
              type="button"
              className="mr-side-panel-hint"
              data-mr-side-panel-hint=""
              data-mr-canvas-save-hint=""
              style={{ position: "absolute", top, left: "50%", transform: "translateX(-50%)", zIndex: 30 }}
              onMouseDown={(event) => {
                if (event.button === 0) event.preventDefault();
              }}
              onClick={() => {
                const panel = shell.querySelector<HTMLElement>(":scope > [data-mr-side-panel]");
                const target = panel?.querySelector<HTMLElement>("[data-mr-side-panel-action='retry']:not([hidden]), [data-mr-side-panel-action='close-anyway']:not([hidden])") ?? panel;
                target?.focus();
              }}
            >
              {t("mrnoteWorkspace.sidePanel.statusHint")}
            </button>,
            shell,
          )
        : null}
    </span>
  );
}
