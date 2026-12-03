"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useLocale, useTranslations } from "next-intl";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWindowManagerActionsOptional } from "@/components/notebook/WindowManager";

import AutomationsPanel from "./AutomationsPanel";
import styles from "./AutomationsDialog.module.css";
import type { DatabaseProperty } from "@/lib/databases/types";

export default function AutomationsDialog({ databaseId, notebookId, viewId, title, properties, onClose }: {
  readonly databaseId: string;
  /** The window's reading of the properties (AutomationsPanel `properties`). */
  readonly properties?: readonly DatabaseProperty[] | null;
  readonly notebookId?: string | null;
  readonly viewId?: string | null;
  readonly title?: string | null;
  readonly onClose: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const windows = useWindowManagerActionsOptional();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={styles.dialog} data-testid="workspace-automations">
        <DialogHeader>
          <DialogTitle>{t("mrnoteWorkspace.workspace.auto.title")}</DialogTitle>
          <DialogDescription>{title ?? ""}</DialogDescription>
        </DialogHeader>
        <AutomationsPanel databaseId={databaseId} notebookId={notebookId} viewId={viewId} locale={locale} properties={properties}
          onOpenAgent={windows ? (agent) => { windows.openWindow({ type: "agent", title: agent.name, meta: { notebookId: notebookId ?? "", agentId: agent.id } }); onClose(); } : undefined} />
      </DialogContent>
    </Dialog>
  );
}
