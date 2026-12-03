"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { OfficeHomeAiSummary } from "@/components/notebook/office-shell/OfficeHomeLab";
import { ExternalLink, Sparkles } from "@/components/office-ribbon/icons/houseIcons";
import PointerContextMenu from "@/components/ui/PointerContextMenu";
import { listFileLibrary } from "@/lib/file-library";

export default function HomeFileMenu({
  notebookId,
  pageId,
  title,
  at,
  onOpen,
  onClose,
}: {
  readonly notebookId: string;
  readonly pageId: string;
  readonly title: string;
  readonly at: { x: number; y: number };
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const [entryId, setEntryId] = useState<string | null | undefined>(undefined);
  const [summarize, setSummarize] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listFileLibrary(notebookId)
      .then((answer) => {
        const entry = (answer.entries ?? []).find((item) => !item.restricted && item.page_id === pageId);
        if (live) setEntryId(entry && !entry.restricted ? entry.id : null);
      })
      .catch(() => live && setEntryId(null));
    return () => {
      live = false;
    };
  }, [notebookId, pageId]);
  if (summarize) {
    return <OfficeHomeAiSummary notebookId={notebookId} entryIds={[summarize]} onClose={onClose} />;
  }
  return (
    <PointerContextMenu
      x={at.x}
      y={at.y}
      label={title}
      onClose={onClose}
      testId="office-home-file-menu"
      entries={[
        { id: "open", label: t("mrnoteWorkspace.workspace.library.open"), icon: <ExternalLink size={16} aria-hidden="true" />, onSelect: onOpen },
        { id: "sep", separator: true },
        {
          id: "ai",
          label: t("mrnoteWorkspace.office.ai.action"),
          icon: <Sparkles size={16} aria-hidden="true" />,
          disabled: !entryId,
          busy: entryId === undefined,
          disabledReason: entryId === null ? t("mrnoteWorkspace.workspace.library.notAFile") : undefined,
          keepOpen: true,
          onSelect: () => {
            if (entryId) setSummarize(entryId);
          },
          testId: "office-home-file-ai",
        },
      ]}
    />
  );
}
