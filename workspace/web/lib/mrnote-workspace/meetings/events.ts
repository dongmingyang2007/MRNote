/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiPut } from "@/lib/api";
import { listFirstClassCalendarEvents } from "@/lib/calendar-api";
import { meetingNoteTarget, type MeetingEvent } from "@/lib/mrnote-workspace/workspace/meeting-notes";

import { localNow, meetingPagesApi, type MeetingLabels, type MeetingPageInfo } from "./pages";

/** Kill switch (on): the calendar's "Join and transcribe" makes a meeting page (off: a notes page with a block, as before). */
export const JOIN_MAKES_MEETING_PAGE = true;

/** What an inline block keeps of its event (its `event` attribute, JSON). */
export interface MeetingEventLink {
  id: string;
  occurrence: string;
  title: string;
  start: string | null;
  end: string | null;
  attendees: string[];
   
  people?: { userId?: string; email?: string; name: string }[];
  /** Guests by address alone, kept here (the calendar invites MR accounts only). */
  guests?: { email?: string; name: string }[];
  allDay?: boolean;
}

/** Whose an event is: a calendar event's attendees (display_name) or a meeting page's event (name, from the server's
 *  event_context) -- both carry who the person is. */
export interface EventPeople {
  attendees?: readonly { user_id?: string | null; email?: string | null; display_name?: string | null; name?: string | null }[] | null;
}

export function attendeeNames(event: EventPeople): string[] {
  return Array.from(new Set((event.attendees ?? []).map((person) => (person.display_name || person.name || person.email || "").trim()).filter(Boolean)));
}

/** The event's people with who they are (an account, an address), not their names alone. */
export function peopleOfEvent(event: EventPeople): { userId?: string; email?: string; name: string }[] {
  const seen = new Set<string>();
  const out: { userId?: string; email?: string; name: string }[] = [];
  for (const person of event.attendees ?? []) {
    const key = person.user_id || person.email || "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ userId: person.user_id || undefined, email: person.email || undefined, name: (person.display_name || person.name || person.email || "").trim() || key });
  }
  return out;
}

export function eventLinkOf(event: MeetingEvent): MeetingEventLink {
  const target = meetingNoteTarget(event);
  return {
    id: target.eventId, occurrence: target.occurrence, title: event.title || "", start: event.start_at || null, end: event.end_at || null,
    attendees: attendeeNames(event), people: peopleOfEvent(event),
  };
}

export function readEventLink(raw: unknown): MeetingEventLink | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<MeetingEventLink>;
    if (!value || typeof value.id !== "string" || !value.id) return null;
    return {
      id: value.id, occurrence: String(value.occurrence ?? ""), title: String(value.title ?? ""),
      start: typeof value.start === "string" ? value.start : null, end: typeof value.end === "string" ? value.end : null,
      attendees: Array.isArray(value.attendees) ? value.attendees.map(String) : [],
      people: Array.isArray(value.people)
        ? value.people.filter((person) => person && typeof person.name === "string").map((person) => ({
          ...(person.userId ? { userId: String(person.userId) } : {}), ...(person.email ? { email: String(person.email) } : {}), name: String(person.name),
        }))
        : undefined,
      guests: Array.isArray(value.guests)
        ? value.guests.filter((person) => person && typeof person.email === "string").map((person) => ({ email: String(person.email), name: String(person.name || person.email) }))
        : undefined,
      allDay: value.allDay === true,
    };
  } catch {
    return null;
  }
}

/** An instant as the reader's own wall time ("YYYY-MM-DDTHH:MM"): a meeting's date. */
export function localStamp(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? undefined : localNow(at);
}

/** The events to link: two weeks either side of now, soonest to now first. */
export async function linkableEvents(): Promise<MeetingEvent[]> {
  const now = Date.now();
  const day = 86_400_000;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const events = await listFirstClassCalendarEvents({ rangeStart: new Date(now - 14 * day).toISOString(), rangeEnd: new Date(now + 14 * day).toISOString(), displayTimezone: zone });
  return events
    .filter((event) => !event.all_day && event.status !== "cancelled" && event.status !== "superseded")
    .sort((a, b) => Math.abs(Date.parse(a.start_at) - now) - Math.abs(Date.parse(b.start_at) - now))
    .slice(0, 30);
}

/** A meeting page's event (null: let go), its date and attendees then the event's. */
export function linkPageEvent(pageId: string, event: MeetingEvent | null): Promise<MeetingPageInfo> {
  if (!event) return apiPut<MeetingPageInfo>(`/api/v1/mrnote-workspace/meeting-pages/${encodeURIComponent(pageId)}/event`, { event_id: null });
  const target = meetingNoteTarget(event);
  return apiPut<MeetingPageInfo>(`/api/v1/mrnote-workspace/meeting-pages/${encodeURIComponent(pageId)}/event`, {
    event_id: target.eventId, occurrence_start: target.occurrence || null, date: localStamp(event.start_at), attendees: attendeeNames(event).join(", "),
  });
}

/** "Join and transcribe": a meeting page for the event, filed in "My meetings", linked to it (its date, attendees). */
export async function meetingPageForEvent(
  notebookId: string,
  event: MeetingEvent,
  labels?: MeetingLabels,
  block?: Record<string, unknown>,
): Promise<string> {
  const made = await meetingPagesApi.create({ notebook_id: notebookId, title: (event.title || "").trim(), when: localStamp(event.start_at), labels, block });
  await linkPageEvent(made.page_id, event).catch(() => undefined);
  return made.page_id;
}
