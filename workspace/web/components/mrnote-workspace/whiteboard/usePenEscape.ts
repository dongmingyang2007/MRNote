"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect } from "react";

import { setBoardTool } from "@/lib/mrnote-workspace/whiteboard/events";

/** What takes its own Esc first, while it is open: a menu, a list, a dialog. */
const OWN_ESCAPE = "[role='menu'], [role='listbox'], [role='dialog'][data-state='open'], [role='alertdialog']";







export function usePenEscape(inking: boolean): void {
  useEffect(() => {
    if (!inking) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (document.querySelector(OWN_ESCAPE)) return;
      event.preventDefault();
      event.stopPropagation();
      setBoardTool({ tool: "select", locked: false });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [inking]);
}
