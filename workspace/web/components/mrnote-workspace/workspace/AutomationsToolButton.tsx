"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslations } from "next-intl";

import { Zap } from "@/components/office-ribbon/icons/houseIcons";
import type { DatabaseProperty } from "@/lib/databases/types";

const AutomationsDialog = dynamic(() => import("./AutomationsDialog"), { ssr: false });

export default function AutomationsToolButton({ databaseId, notebookId, viewId, title, properties, className, iconClassName }: {
  readonly databaseId: string;
  /** The window's reading of the properties, handed to the panel (AutomationsPanel `properties`). */
  readonly properties?: readonly DatabaseProperty[] | null;
  readonly notebookId?: string | null;
  readonly viewId?: string | null;
  readonly title?: string | null;
  readonly className?: string;
  readonly iconClassName?: string;
}) {
  const t = useTranslations("console-notebooks");
  const [open, setOpen] = useState(false);
  const label = t("mrnoteWorkspace.workspace.auto.title");
  return (
    <>
      <button type="button" className={className} aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open}
        data-testid="db-tool-automations" onClick={() => setOpen(true)}>
        <Zap className={iconClassName} aria-hidden />
      </button>
      {open ? <AutomationsDialog databaseId={databaseId} notebookId={notebookId} viewId={viewId} title={title} properties={properties} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
