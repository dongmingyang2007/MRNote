"use client";

import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";

import { registerDockAction } from "@/lib/mrnote-workspace/canvas-dock-actions";

import { CanvasAiBar } from "./CanvasAiBar";

let open: { root: Root; host: HTMLElement; dispose: () => void } | null = null;

function close(): void {
  const current = open;
  open = null;
  if (!current) return;
  current.dispose();
  queueMicrotask(() => {
    current.root.unmount();
    current.host.remove();
  });
}

function sparkle() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
      <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
    </svg>
  );
}

export function installCanvasAiDock(input: { notebookId: string; label: string; locale: string; messages: () => AbstractIntlMessages; timeZone?: string }): () => void {
  const unregister = registerDockAction({
    id: "canvas-ai",
    icon: sparkle(),
    label: input.label,
    run(anchor: DOMRect) {
      if (open) {
        close();
        return;
      }
      const host = document.createElement("div");
      host.dataset.testid = "canvas-ai-popover";
      host.style.cssText = `position:fixed;z-index:2147481000;left:${Math.max(8, Math.min(window.innerWidth - 580, anchor.left + anchor.width / 2 - 280))}px;bottom:${Math.max(8, window.innerHeight - anchor.top + 10)}px`;
      document.body.appendChild(host);
      const root = createRoot(host);
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") close();
      };
      const onDown = (event: PointerEvent) => {
        if (event.target instanceof Node && !host.contains(event.target)) close();
      };
      document.addEventListener("keydown", onKey);
      // a press elsewhere closes it, once the press that opened it is over
      setTimeout(() => document.addEventListener("pointerdown", onDown, true), 0);
      open = {
        root,
        host,
        dispose: () => {
          document.removeEventListener("keydown", onKey);
          document.removeEventListener("pointerdown", onDown, true);
        },
      };
      root.render(
        <NextIntlClientProvider locale={input.locale} messages={input.messages()} timeZone={input.timeZone}>
          <CanvasAiBar notebookId={input.notebookId} onClose={close} />
        </NextIntlClientProvider>,
      );
    },
  });
  return () => {
    unregister();
    close();
  };
}
