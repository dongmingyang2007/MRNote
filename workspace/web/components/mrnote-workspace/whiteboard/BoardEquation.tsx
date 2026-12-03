"use client";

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
