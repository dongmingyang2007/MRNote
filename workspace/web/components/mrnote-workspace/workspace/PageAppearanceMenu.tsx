"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { useTitlebarMenuItems } from "@/components/notebook/WindowTitlebarMenu";
import type { PointerContextMenuAction } from "@/components/ui/PointerContextMenu";
import { toast } from "@/hooks/use-toast";
import {
  coverHidden,
  pageAppearanceNow,
  refreshPageAppearance,
  setCoverHidden,
  setPageCover,
} from "@/lib/mrnote-workspace/workspace/page-appearance";
import { randomGalleryCover } from "@/lib/mrnote-workspace/workspace/page-covers";

const PageAppearancePicker = dynamic(() => import("./PageAppearancePicker"), { ssr: false });

/** Where a picker opened from a menu stands: under the window's title bar, at its start (the icon's place). */
function windowAnchor(windowId: string): DOMRect {
  const root = document.querySelector<HTMLElement>(`[data-window-id="${CSS.escape(windowId)}"]`);
  const body = root?.querySelector<HTMLElement>(".wm-body") ?? root;
  const rect = body?.getBoundingClientRect();
  return rect ? new DOMRect(rect.left + 12, rect.top + 4, 0, 0) : new DOMRect(window.innerWidth / 2 - 170, 96, 0, 0);
}

export function PageAppearanceMenu({ pageId, windowId, canEdit }: { readonly pageId: string; readonly windowId: string; readonly canEdit: boolean }) {
  const t = useTranslations("console-notebooks");
  const [picking, setPicking] = useState<{ mode: "icon" | "cover"; anchor: DOMRect } | null>(null);
  useEffect(() => refreshPageAppearance(pageId), [pageId]);
  useTitlebarMenuItems({
    id: `appearance:${windowId}`,
    group: "page",
    order: 5,
    items: (context) => {
      if (context.windowId !== windowId) return null;
      const look = pageAppearanceNow(pageId);
      const cover = look?.cover ?? null;
      const failed = () => toast({ title: t("mrnoteWorkspace.workspace.appearance.failed") });
      const items: PointerContextMenuAction[] = [];
      if (canEdit) {
        items.push({
          id: "page-icon",
          label: t(look?.icon ? "db.form.changeIcon" : "db.form.addIcon"),
          onSelect: () => setPicking({ mode: "icon", anchor: windowAnchor(windowId) }),
          testId: "window-page-icon-menu",
        });
        if (!cover) {
          items.push({
            id: "page-cover-add",
            label: t("db.form.addCover"),
            onSelect: () => {
              setCoverHidden(pageId, false);
              const pick = randomGalleryCover();
              void setPageCover(pageId, { kind: "gallery", id: pick.id, position: 50 }).catch(failed);
            },
            testId: "window-page-cover-add",
          });
        } else {
          items.push(
            {
              id: "page-cover-change",
              label: t("db.form.changeCover"),
              onSelect: () => setPicking({ mode: "cover", anchor: windowAnchor(windowId) }),
              testId: "window-page-cover-change",
            },
            {
              id: "page-cover-remove",
              label: t("db.form.removeCover"),
              onSelect: () => void setPageCover(pageId, null).catch(failed),
              testId: "window-page-cover-remove",
            },
          );
        }
      }
      if (cover) {
        const hidden = coverHidden(pageId);
        items.push({
          id: "page-cover-hide",
          label: t(hidden ? "mrnoteWorkspace.workspace.appearance.showCover" : "mrnoteWorkspace.workspace.appearance.hideCover"),
          onSelect: () => setCoverHidden(pageId, !hidden),
          testId: "window-page-cover-hide",
        });
      }
      return items;
    },
  });
  return picking ? <PageAppearancePicker pageId={pageId} mode={picking.mode} anchor={picking.anchor} onClose={() => setPicking(null)} /> : null;
}

export default PageAppearanceMenu;
