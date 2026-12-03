"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

import { reducedMotionNow } from "@/lib/reduce-motion";

export const ASSISTANT_EXIT_MS = 200;

function ms(value: string, fallback: number): number {
  const text = value.trim();
  if (!text) return fallback;
  const number = parseFloat(text);
  if (!Number.isFinite(number)) return fallback;
  return text.endsWith("ms") ? number : text.endsWith("s") ? number * 1000 : number;
}

export function assistantMotion(element: Element, opening: boolean): { duration: number; easing: string } {
  const css = getComputedStyle(element);
  return {
    duration: ms(css.getPropertyValue("--duration-slow"), 350),
    easing: css.getPropertyValue(opening ? "--enter-ease" : "--exit-ease").trim() || (opening ? "cubic-bezier(0.22, 1, 0.36, 1)" : "cubic-bezier(0.4, 0, 1, 1)"),
  };
}

export function useAssistantFlip(
  layout: RefObject<HTMLElement | null>,
  open: boolean,
  page: (root: HTMLElement) => HTMLElement | null,
  dock: (root: HTMLElement) => HTMLElement | null,
): void {
  const seen = useRef(open);
  const first = useRef<{ page: DOMRect; dock: DOMRect | null; root: DOMRect } | null>(null);
  const running = useRef<Animation | null>(null);
  // read during render, before React changes the DOM: where the page (and the leaving assistant) are drawn now
  // eslint-disable-next-line react-hooks/refs -- the DOM before the commit is read on purpose (see above)
  if (seen.current !== open) {
    const root = layout.current;
    const pageElement = root ? page(root) : null;
    // eslint-disable-next-line react-hooks/refs
    first.current = root && pageElement
      ? { page: pageElement.getBoundingClientRect(), dock: dock(root)?.getBoundingClientRect() ?? null, root: root.getBoundingClientRect() }
      : null;
    // eslint-disable-next-line react-hooks/refs
    seen.current = open;
  }
  useLayoutEffect(() => {
    const root = layout.current;
    const from = first.current;
    first.current = null;
    if (!open) {

      // 1-2 s on a busy machine): the assistant is gone and the page stands at its full width, no move
      running.current?.cancel();
      running.current = null;
      return;
    }
    if (!root || !from) return;
    const pageElement = page(root);
    const leaving = dock(root);
    if (leaving) {
      for (const key of ["position", "top", "left", "width", "height", "zIndex"] as const) leaving.style[key] = "";
    }
    if (!pageElement) return;
    running.current?.cancel();
    running.current = null;
    const to = pageElement.getBoundingClientRect();
    const dx = from.page.left - to.left;
    if (Math.abs(dx) < 0.5 || reducedMotionNow() || typeof pageElement.animate !== "function") return;
    const { duration, easing } = assistantMotion(root, open);
    const animation = pageElement.animate([{ transform: `translateX(${dx}px)` }, { transform: "translateX(0)" }], { duration, easing });
    running.current = animation;
    animation.onfinish = () => {
      if (running.current === animation) running.current = null;
    };
  }, [dock, layout, open, page]);
}
