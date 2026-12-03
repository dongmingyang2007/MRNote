"use client";






/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "next-intl";

import styles from "@/components/databases/Database.module.css";
import { PeopleContext, useDatabasePeople, useRelationTitles } from "@/components/databases/cells";
import { useDbT } from "@/components/databases/ui";
import { useDatabase } from "@/components/databases/useDatabase";
import type { RowOpenMode } from "@/lib/databases/types";

const RecordPeek = dynamic(() => import("@/components/databases/RecordPeek"), { ssr: false });

export type CalendarPeekMode = Exclude<RowOpenMode, "canvas_window">;

export default function CalendarRecordPeek({ databaseId, recordId, mode, onMode, onClose, onDelete, onDuplicate, moveTargets, onMove }: {
  databaseId: string; recordId: string; mode: CalendarPeekMode; onMode(mode: CalendarPeekMode): void; onClose(): void;
  /** The calendar's own Delete / Duplicate of the event (the row), with its undo notice. */
  onDelete?(): void; onDuplicate?(): void;
   
  moveTargets?: readonly { id: string; title: string; color?: string }[]; onMove?(databaseId: string): void;
}) {
  const t = useDbT();
  const locale = useLocale();
  const model = useDatabase({ databaseId, onlyRecordIds: [recordId] });
  const people = useDatabasePeople(model.database?.id);
  const relationTitles = useRelationTitles(model.database?.id, model.schema, model.rows, model.revision);
  const record = model.rows.find((row) => row?.id === recordId) ?? null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector("[data-db-popover]:not([data-motion-ghost])")) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("[contenteditable], textarea, .ProseMirror, input, select")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  // gone (deleted, no longer readable): nothing to show
  // (only once the row has been asked for and answered: `revision` moves with each answer)
  useEffect(() => { if (model.state === "no_access" || (model.state === "ready" && model.revision > 0 && !model.querying && !record)) onClose(); },
    [model.state, model.querying, model.revision, record, onClose]);
  if (typeof document === "undefined" || !record || !model.database) return null;
  const peek = (
    <RecordPeek model={model} record={record} mode={mode} pageType={null} notebookId={model.database.notebook_id} windowId={`calendar-peek-${databaseId}`} locale={locale} t={t}
      relationTitles={relationTitles} databases={[]} floating canStep={false}
      onMode={(next) => onMode(next === "canvas_window" ? "side_peek" : next)} onClose={onClose} onStep={() => undefined} onPageMade={() => undefined} onDelete={onDelete} onDuplicate={onDuplicate} moveTargets={moveTargets} onMove={onMove} />
  );
  // The side peek stands in the calendar inspector's own place (MemoryCalendar `hostInspector`, inside its scaffold):
  
  // the full page cover the window as before.
  if (mode === "side_peek") {
    return (
      <PeopleContext.Provider value={people}>
        <div className={styles.peekLayer} data-lab-db="" data-testid="calendar-record-peek" style={{ display: "contents" }}>{peek}</div>
      </PeopleContext.Provider>
    );
  }
  return createPortal(
    <PeopleContext.Provider value={people}>
      <div className={styles.peekLayer} data-lab-db="" data-testid="calendar-record-peek" style={{ position: "fixed", top: 0, bottom: 0, zIndex: 1200 }}>{peek}</div>
    </PeopleContext.Provider>,
    document.body,
  );
}
