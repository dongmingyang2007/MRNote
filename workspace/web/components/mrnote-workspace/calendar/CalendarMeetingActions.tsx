"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { useMeetingNotes } from "@/components/mrnote-workspace/meetings/useMeetingNotes";
import { Mic, NotebookPen } from "@/components/office-ribbon/icons/houseIcons";
import type { MemoryCalendarItem } from "@/lib/memory-calendar";
import { recurrenceCadence } from "@/lib/calendar/recurrence-cadence";
import { isMeetingEvent, joinableMeetingUrl, meetingNoteKey, type MeetingEvent } from "@/lib/mrnote-workspace/workspace/meeting-notes";

import styles from "./CalendarMeetingActions.module.css";

 
export function meetingEventOf(item: MemoryCalendarItem): MeetingEvent | null {
  if (item.source !== "plan" || !item.eventGroupId || !item.platformEventId) return null;
  const id = item.id.replace(/^calendar:/, "");
  return {
    id,
    event_group_id: item.eventGroupId,
    title: item.title,
    start_at: item.startAt ?? `${item.date}T00:00:00Z`,
    end_at: item.endAt ?? item.startAt ?? `${item.endDate}T00:00:00Z`,
    all_day: item.allDay,
    meeting_url: item.meetingUrl ?? null,
    attendees: (item.attendees ?? []).map((person) => ({
      user_id: person.userId,
      email: person.email ?? null,
      display_name: person.displayName ?? null,
      role: person.role,
      response_status: person.responseStatus,
    })),
    series_master_id: item.isOccurrence ? item.platformEventId : null,
    is_occurrence: Boolean(item.isOccurrence),
    occurrence_original_start: item.occurrenceOriginalStart ?? null,
    description: item.notes ?? null,
    location_name: item.locationName ?? null,
    location_address: item.locationAddress ?? null,
    recurrence_rule: (item.recurrenceRule ?? null) as MeetingEvent["recurrence_rule"],
    organizer_user_id: item.organizerUserId ?? null,
  };
}

export function CalendarMeetingActions({ item, notebookId }: { readonly item: MemoryCalendarItem; readonly notebookId: string }) {
  const t = useTranslations("console-notebooks");
  const tc = useTranslations("console");
  
  const event = useMemo(() => {
    const candidate = meetingEventOf(item);
    return candidate && isMeetingEvent(candidate) ? candidate : null;
  }, [item]);
  const events = useMemo(() => (event ? [event] : null), [event]);
  const notes = useMeetingNotes(notebookId || undefined, events);
  if (!event || !notebookId) return null;
  const key = meetingNoteKey(event);
  const has = notes.pages.has(key);
  const join = joinableMeetingUrl(event);
  // a repeating meeting's page says how it repeats (as the sidebar's Upcoming does)
  const cadence = item.recurrenceRule ? recurrenceCadence(item.recurrenceRule, (key, values) => tc(key as never, values as never)) : null;
  return (
    <div className={styles.actions} data-testid="calendar-meeting-actions">
      <button
        type="button"
        className={styles.action}
        aria-busy={notes.busy === key || undefined}
        disabled={notes.busy !== null}
        onClick={() => notes.open(event, false, cadence)}
        data-testid="calendar-meeting-notes"
        data-has-notes={has || undefined}
      >
        <NotebookPen size={15} aria-hidden="true" />
        {has ? t("mrnoteWorkspace.workspace.meetingNotes.open") : t("mrnoteWorkspace.workspace.meetingNotes.take")}
      </button>
      {join ? (
        <button
          type="button"
          className={styles.action}
          disabled={notes.busy !== null}
          onClick={() => {
            window.open(join, "_blank", "noopener,noreferrer");
            notes.open(event, true, cadence);
          }}
          data-testid="calendar-meeting-transcribe"
        >
          <Mic size={15} aria-hidden="true" />
          {t("mrnoteWorkspace.meeting.upcoming.transcribe")}
        </button>
      ) : null}
    </div>
  );
}
