"use client";










/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslations } from "next-intl";

import { useTitlebarMenuItems } from "@/components/notebook/WindowTitlebarMenu";
import { childPageCount, requestSubpages } from "@/lib/mrnote-workspace/workspace/page-children";
import { notifyMeEntry, pageNotifyKey, useNotifyLevel } from "@/lib/mrnote-workspace/workspace/page-notify";
import { usePublishingAvailable } from "@/lib/mrnote-workspace/workspace/publishing";

const PageAnalyticsDialog = dynamic(() => import("./PageAnalyticsDialog"), { ssr: false });
const PageVerifyDialog = dynamic(() => import("./PageVerifyDialog"), { ssr: false });
const PagePublishDialog = dynamic(() => import("./PagePublishDialog"), { ssr: false });

export function SubpagesTitleMenu({ pageId, windowId }: { readonly pageId: string; readonly windowId: string }) {
  const t = useTranslations("console-notebooks");
  useTitlebarMenuItems({
    id: `subpages:${windowId}`,
    group: "page",
    items: (context) => {
      if (context.windowId !== windowId) return null;
      const count = childPageCount(pageId);
      if (count === 0) return null;
      return [
        {
          id: "expand",
          label: t("mrnoteWorkspace.workspace.subpages.expand"),
          detail: String(count),
          onSelect: () => requestSubpages({ pageId, action: "expand", all: context.altKey() }),
          testId: "window-subpages-expand",
        },
        {
          id: "collapse",
          label: t("mrnoteWorkspace.workspace.subpages.collapse"),
          onSelect: () => requestSubpages({ pageId, action: "collapse", all: context.altKey() }),
          testId: "window-subpages-collapse",
        },
      ];
    },
  });
  const [analytics, setAnalytics] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const canPublish = usePublishingAvailable();
  const notifyLevel = useNotifyLevel(pageNotifyKey(pageId));
  useTitlebarMenuItems({
    id: `analytics:${windowId}`,
    group: "page",
    order: 10,
    items: (context) => (context.windowId !== windowId ? null : [
      { id: "analytics", label: t("mrnoteWorkspace.workspace.analytics.title"), onSelect: () => setAnalytics(true), testId: "window-page-analytics" },
      { id: "verify", label: t("mrnoteWorkspace.workspace.verify.menu"), onSelect: () => setVerifying(true), testId: "window-page-verify" },
      
      notifyMeEntry(t, pageNotifyKey(pageId), notifyLevel, { testId: "window-page-notify" }),
      
      ...(canPublish ? [{ id: "publish", label: t("mrnoteWorkspace.workspace.site.menu"), onSelect: () => setPublishing(true), testId: "window-page-publish" }] : []),
    ]),
  });
  return (
    <>
      {analytics ? <PageAnalyticsDialog pageId={pageId} onClose={() => setAnalytics(false)} /> : null}
      {verifying ? <PageVerifyDialog pageId={pageId} onClose={() => setVerifying(false)} /> : null}
      {publishing ? <PagePublishDialog pageId={pageId} onClose={() => setPublishing(false)} /> : null}
    </>
  );
}
