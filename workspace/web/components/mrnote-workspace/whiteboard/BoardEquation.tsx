"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import "katex/dist/katex.min.css";

import { useLayoutEffect, useRef } from "react";

import { renderKatexInto } from "@/lib/katex-render";

export default function BoardEquation({ latex, size, color }: { latex: string; size: number; color?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    try {
      renderKatexInto(node, latex, { displayMode: true, throwOnError: false });
    } catch {
      node.textContent = latex;
    }
  }, [latex]);
  return <span ref={ref} style={{ fontSize: size, color, display: "block", textAlign: "center", lineHeight: 1.2 }} data-board-equation="" />;
}
