/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { ApiRequestError, apiGet, apiPatch, apiPost } from "@/lib/api";

/** Meeting pages and "My meetings" (a meeting made on its own: "My meetings"' New, the calendar's Join and transcribe). */
export const MEETINGS_AS_PAGES = true;






export const MEETING_INSERT_MAKES_PAGE = false;





export const MEETING_INLINE_PROMOTES = false;

export const MEETING_PAGE_VARIANT = "meeting";

export interface MeetingEvent {
  /** The calendar event's own row, its version and zone (the server's event_context, 15.3.1: the meeting's two-way
      link with the calendar). */
  id?: string;
  version?: number;
  timezone?: string;
  /** An all-day event (no from-to time). */
  all_day?: boolean;
  title: string;
  start_at: string | null;
  end_at: string | null;
  attendees?: { user_id: string; name: string; email: string }[];
}

export interface MeetingPageInfo {
  page_id: string;
  notebook_id: string;
  title: string;
  can_edit: boolean;
  /** Where the meeting is filed ("已归档到"): the "My meetings" workbook, when the reader may see it. */
  filed: { page_id: string; title: string; table_id: string; row_id: string; database_id?: string } | null;
  /** "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" (the reader's local time when it was made), or null. */
  date: string | null;
  attendees: string;
  event: MeetingEvent | null;
  block: { block_id: string; meetingId: string; status: string; summaryVersion: number; template: string } | null;
}

export interface MeetingPageMade {
  page_id: string;
  notebook_id: string;
  block_id: string;
  address: string;
  collection_page_id: string;
  row_id: string;
}

export type MeetingLabels = Partial<Record<"collection" | "table" | "title" | "date" | "attendees" | "page" | "all" | "calendar" | "duration" | "event", string>>;

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** The words "My meetings" is made with, in the maker's language (its page column keeps a header the views read). */
export function meetingLabels(t: Translate, locale: string): MeetingLabels {
  const K = (key: string) => t(`mrnoteWorkspace.meeting.collection.${key}`);
  return {
    collection: K("name"), table: K("table"), title: K("colTitle"), date: K("colDate"), attendees: K("colAttendees"),
    page: locale.toLowerCase().startsWith("zh") ? "页面" : "Page", all: K("viewAll"), calendar: K("viewCalendar"),
    duration: K("colDuration"), event: K("colEvent"),
  };
}

/** Now, in the reader's own time, as the meeting's date ("YYYY-MM-DDTHH:MM"). */
export function localNow(at = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

const BASE = "/api/v1/mrnote-workspace/meeting-pages";

const infos = new Map<string, Promise<MeetingPageInfo | null>>();

export const meetingPagesApi = {
  create: (body: { notebook_id: string; title?: string; host_page_id?: string | null; labels?: MeetingLabels; when?: string; block?: Record<string, unknown> }) =>
    apiPost<MeetingPageMade>(BASE, { ...body, when: body.when ?? localNow() }),
  promote: (body: { host_page_id: string; block: Record<string, unknown>; labels?: MeetingLabels; when?: string }) =>
    apiPost<MeetingPageMade>(`${BASE}/promote`, { ...body, when: body.when ?? localNow() }),
  /** The meeting page's header; null when the page is not a meeting's (an inline block of an ordinary page). */
  info: (pageId: string, fresh = false): Promise<MeetingPageInfo | null> => {
    if (!fresh && infos.has(pageId)) return infos.get(pageId)!;
    const asked = apiGet<MeetingPageInfo>(`${BASE}/${encodeURIComponent(pageId)}`).catch((error: unknown) => {
      if (error instanceof ApiRequestError && error.status === 404) return null;
      infos.delete(pageId);
      throw error;
    });
    infos.set(pageId, asked);
    return asked;
  },
  update: async (pageId: string, patch: { title?: string; date?: string; attendees?: string }) => {
    const answer = await apiPatch<MeetingPageInfo>(`${BASE}/${encodeURIComponent(pageId)}`, patch);
    infos.set(pageId, Promise.resolve(answer));
    return answer;
  },
  collection: (notebookId: string) =>
    apiGet<{ collection: { page_id: string; table_id: string; database_id: string | null; title: string } | null }>(
      `/api/v1/mrnote-workspace/meeting-collection?notebook_id=${encodeURIComponent(notebookId)}`,
    ).then((answer) => answer.collection),
};
