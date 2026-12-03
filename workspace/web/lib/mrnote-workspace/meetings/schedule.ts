/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { ApiRequestError, apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { FirstClassCalendarEvent } from "@/lib/calendar-api";
import { listNotebookMembers, type NotebookMemberRecord } from "@/lib/collaboration-sdk";

import { attendeeNames, localStamp, peopleOfEvent, type EventPeople, type MeetingEventLink } from "./events";

export { peopleOfEvent };

/** Kill switch: a meeting's time and attendees set on it make and change its calendar event. */
export const MEETING_SCHEDULE_TO_CALENDAR = true;

export interface MeetingPerson {
  userId?: string;
  email?: string;
  name: string;
}

export interface MeetingScheduleInput {
  title: string;
  /** The reader's own wall time, "YYYY-MM-DDTHH:MM" ("YYYY-MM-DD" for a day). */
  start: string;
  end: string;
  people: readonly MeetingPerson[];
  /** A whole day (or days): the dates of `start` and `end`, both included. */
  allDay?: boolean;
}

const DAY_MS = 86_400_000;
const pad = (value: number) => String(value).padStart(2, "0");
const dayOf = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

/** The date after `day` ("YYYY-MM-DD"), on the calendar (a day of 23 or 25 hours included). */
export function nextDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return dayOf(new Date(year, month - 1, date + 1));
}






export function meetingRange(day: string, from: string, to: string, endDay?: string): { start: string; end: string; nextDay: boolean } {
  const start = `${day}T${from}`;
  let endDate = endDay && endDay >= day ? endDay : day;
  let end = `${endDate}T${to || from}`;
  if (end <= start) {
    endDate = nextDay(day);
    end = `${endDate}T${to || from}`;
    if (end <= start) end = `${endDate}T${from}`;
  }
  return { start, end, nextDay: endDate !== day };
}

/** Whole days apart, start to end (for "+1 天"). */
export function daysApart(start: string, end: string): number {
  if (!start || !end) return 0;
  const a = new Date(`${start.slice(0, 10)}T00:00`);
  const b = new Date(`${end.slice(0, 10)}T00:00`);
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

 
export function scheduleFailureKey(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const code = String((error as { code?: string }).code ?? "");
    if (code === "invalid_time_range" || error.status === 422) return "error.scheduleTime";
    if (error.status === 403) return "error.scheduleForbidden";
    if (error.status === 409) return "error.scheduleConflict";
    if (error.status === 404 || error.status === 503) return "error.scheduleUnavailable";
  }
  return "error.scheduleNetwork";
}

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const instant = (local: string) => new Date(local).toISOString();

/** The calendar event (null: gone, or no longer the reader's to see). */
export async function readCalendarEvent(id: string): Promise<FirstClassCalendarEvent | null> {
  try {
    return await apiGet<FirstClassCalendarEvent>(`/api/v1/calendar/events/${encodeURIComponent(id)}`);
  } catch (error) {
    if (!(error instanceof ApiRequestError) || (error.status !== 404 && error.status !== 403)) throw error;
  }
  // a calendar row is an immutable version: an event moved (or its people changed) in the calendar is a new row,
  
  try {
    return await apiGet<FirstClassCalendarEvent>(`/api/v1/mrnote-workspace/meeting-event/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

/** The meeting's event made (no `eventId`) or changed to this time and these people. */
export async function writeMeetingEvent(eventId: string | null, input: MeetingScheduleInput, self: string | null): Promise<FirstClassCalendarEvent> {
  const ids = Array.from(new Set(input.people.map((person) => person.userId).filter((id): id is string => !!id && id !== self)));
  // the calendar invites MR accounts only (an unknown address is 404 user_not_found): a guest by address alone is
  // kept on the meeting itself (meetingGuests), not sent here
  const emails: string[] = [];
  const body = input.allDay
    ? {
      title: input.title.trim() || "—", timezone: zone(), all_day: true, start_date: input.start.slice(0, 10),
      end_date: (input.end || input.start).slice(0, 10) >= input.start.slice(0, 10) ? (input.end || input.start).slice(0, 10) : input.start.slice(0, 10),
      attendee_user_ids: ids, attendee_emails: emails,
    }
    : {
      title: input.title.trim() || "—", timezone: zone(), all_day: false, start_at: instant(input.start), end_at: instant(input.end),
      attendee_user_ids: ids, attendee_emails: emails,
    };
  if (eventId) {
    const held = await readCalendarEvent(eventId);
    if (held) return apiPatch<FirstClassCalendarEvent>(`/api/v1/calendar/events/${encodeURIComponent(eventId)}`, { ...body, expected_version: held.version });
  }
  return apiPost<FirstClassCalendarEvent>("/api/v1/calendar/events", body);
}

/** The people the calendar cannot hold: guests by address alone (no MR account). */
export function meetingGuests(people: readonly MeetingPerson[]): MeetingPerson[] {
  return people.filter((person) => !person.userId && !!person.email).map((person) => ({ email: person.email, name: person.name || (person.email as string) }));
}

/** The guests a meeting page's attendee list names by address (its row keeps them; the event cannot). */
export function guestsOfNames(names: readonly string[]): MeetingPerson[] {
  return names.filter((name) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(name.trim())).map((name) => ({ email: name.trim(), name: name.trim() }));
}

/** The event deleted from the calendar (the meeting's own delete, when the person chose so). */
export async function deleteCalendarEvent(id: string): Promise<void> {
  const held = await readCalendarEvent(id);
  if (held) await apiDelete(`/api/v1/calendar/events/${encodeURIComponent(id)}`, { expected_version: held.version });
}

/** What an inline block keeps of its event, read from the event itself. */
export function linkOfEvent(event: FirstClassCalendarEvent, occurrence = ""): MeetingEventLink {
  return {
    id: event.id, occurrence, title: event.title || "",
    // a day's event keeps its dates (its instants are midnights in some zone)
    start: event.all_day ? event.all_day_start_date || event.start_date || null : event.start_at || null,
    end: event.all_day ? event.all_day_end_date || event.end_date || null : event.end_at || null,
    attendees: attendeeNames(event), people: peopleOfEvent(event), allDay: !!event.all_day,
  };
}


/** The local wall time of an instant ("YYYY-MM-DDTHH:MM"), "" for none. */
export function wallTime(iso: string | null | undefined): string {
  return localStamp(iso) ?? "";
}

const members = new Map<string, Promise<NotebookMemberRecord[]>>();

/** The notebook's members, the people a meeting's attendees are picked from (asked once a notebook). */
export function meetingMembers(notebookId: string): Promise<NotebookMemberRecord[]> {
  let held = members.get(notebookId);
  if (!held) {
    held = listNotebookMembers(notebookId).catch(() => {
      members.delete(notebookId);
      return [];
    });
    members.set(notebookId, held);
  }
  return held;
}

/** The people a list of names stands for: a member by name or e-mail, an address as itself, else a name alone. */
export function peopleOfNames(names: readonly string[], known: readonly NotebookMemberRecord[]): MeetingPerson[] {
  return names.map((raw) => {
    const name = raw.trim();
    const member = known.find((person) => (person.displayName || "").trim() === name || person.email.toLowerCase() === name.toLowerCase());
    if (member) return { userId: member.userId, email: member.email, name: member.displayName || member.email };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(name)) return { email: name, name };
    return { name };
  }).filter((person) => person.name);
}

/** A meeting page's people: its event's (who they are), and the guests its row names by address. */
export function meetingPeopleOf(meeting: { attendees: string; event: EventPeople | null } | null | undefined): MeetingPerson[] {
  if (!meeting) return [];
  const names = meeting.attendees.split(",").map((name) => name.trim()).filter(Boolean);
  if (!meeting.event) return names.map((name) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(name) ? { email: name, name } : { name }));
  const people = peopleOfEvent(meeting.event);
  const known = new Set(people.map((person) => (person.email ?? "").toLowerCase()));
  return [...people, ...guestsOfNames(names).filter((guest) => !known.has((guest.email ?? "").toLowerCase()))];
}
