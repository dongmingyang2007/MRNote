"use client";










/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { emptyMeetingNotes } from "@/components/mrnote-workspace/meetings/meetingBlockJson";
import { requestMeetingTranscription } from "@/components/mrnote-workspace/meetings/meetingIntent";
import { meetingLabels } from "@/lib/mrnote-workspace/meetings/pages";
import { meetingNoteKey, meetingNotesFor, meetingNotesWords, openMeetingNotes, type MeetingEvent } from "@/lib/mrnote-workspace/workspace/meeting-notes";

export interface MeetingNotesState {
  readonly pages: ReadonlyMap<string, string>;
  readonly busy: string | null;
  

  readonly open: (event: MeetingEvent, transcribe?: boolean, cadence?: string | null) => void;
}


const TRANSCRIBE_LEAD_MS = 15 * 60_000;

export function transcribable(event: MeetingEvent, now: number): boolean {
  if (event.all_day || process.env.NEXT_PUBLIC_MRNOTE_WORKSPACE !== "1") return false;
  const start = Date.parse(event.start_at);
  const end = event.end_at ? Date.parse(event.end_at) : start + 60 * 60_000;
  return Number.isFinite(start) && now >= start - TRANSCRIBE_LEAD_MS && now <= end;
}

/** Which of the shown events already have notes pages in this notebook, and the press that opens or makes one. */
export function useMeetingNotes(
  notebookId: string | undefined,
  events: readonly MeetingEvent[] | null,
  limit = Number.POSITIVE_INFINITY,
): MeetingNotesState {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const [pages, setPages] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const shown = events?.slice(0, limit) ?? [];
  const keys = shown.map(meetingNoteKey).join("\n");
  useEffect(() => {
    if (!notebookId || !shown.length) return;
    let live = true;
    meetingNotesFor(notebookId, shown)
      .then((found) => live && setPages(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // the shown events, by their keys
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebookId, keys]);
  const open = useCallback(
    (event: MeetingEvent, transcribe?: boolean, cadence?: string | null) => {
      if (!notebookId || busy) return;
      const key = meetingNoteKey(event);
      setBusy(key);
      openMeetingNotes({
        transcribe: transcribe ? { block: emptyMeetingNotes(event.title || ""), request: requestMeetingTranscription } : undefined,
        notebookId,
        event,
        existingPageId: pages.get(key) ?? null,
        
        labels: meetingLabels((name, values) => t(name as never, values as never), locale) as Record<string, string>,
        untitled: t("common.untitled"),
        locale,
        cadence,
        words: meetingNotesWords((key) => t(key as never)),
      })
        .then((pageId) => setPages((now) => new Map(now).set(key, pageId)))
        .catch(() => undefined)
        .finally(() => setBusy(null));
    },
    [busy, locale, notebookId, pages, t],
  );
  return { pages, busy, open };
}
