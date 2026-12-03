"use client";

import { useCallback } from "react";

import { useWindowManagerActions } from "@/components/notebook/WindowManager";
import { extractNotebookIdFromPath } from "@/lib/NotebookScopeContext";
import { localizedAppHref } from "@/lib/chat-memory";

export interface AgentPageTarget { notebookId: string; pageId: string; title?: string; pageType?: string }

export function useOpenAgentPage(): (target: AgentPageTarget) => void {
  const { openWindow } = useWindowManagerActions();
  return useCallback((target: AgentPageTarget) => {
    const desk = typeof window === "undefined" ? "" : extractNotebookIdFromPath(window.location.pathname);
    if (!desk || target.notebookId === desk) {
      openWindow({ type: "note", title: target.title || "", meta: { notebookId: target.notebookId, pageId: target.pageId, pageType: target.pageType || "document" } });
      return;
    }
    window.location.assign(localizedAppHref(`/app/notebooks/${encodeURIComponent(target.notebookId)}?openPage=${encodeURIComponent(target.pageId)}`));
  }, [openWindow]);
}
