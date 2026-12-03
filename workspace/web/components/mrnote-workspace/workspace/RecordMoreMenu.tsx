"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";

import { MoreHorizontal } from "@/components/office-ribbon/icons/houseIcons";
import { PointerContextMenu, type PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import { notifyMeEntry, recordNotifyKey, useNotifyLevel } from "@/lib/mrnote-workspace/workspace/page-notify";

export default function RecordMoreMenu({ databaseId, recordId, className, iconClassName, entries = [] }: {
  readonly databaseId: string;
  readonly recordId: string;
  readonly className?: string;
  readonly iconClassName?: string;
  readonly entries?: readonly PointerContextMenuEntry[];
}) {
  const t = useTranslations("console-notebooks");
  const key = recordNotifyKey(databaseId, recordId);
  const level = useNotifyLevel(key);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const label = t("mrnoteWorkspace.workspace.notify.recordMore");
  return (
    <>
      <button type="button" className={className} aria-label={label} aria-haspopup="menu" aria-expanded={at !== null} data-testid="db-peek-more"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom + 4 });
        }}>
        <MoreHorizontal className={iconClassName} aria-hidden />
      </button>
      {at ? (
        <PointerContextMenu x={at.x} y={at.y} label={label} testId="db-peek-more-menu" onClose={() => setAt(null)}
          entries={[...entries, notifyMeEntry(t, key, level, { record: true, testId: "db-peek-notify" })]} />
      ) : null}
    </>
  );
}
