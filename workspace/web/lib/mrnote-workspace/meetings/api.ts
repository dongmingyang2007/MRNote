/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiDelete, apiGet, apiPatch, apiPost, apiPostFormData, apiPut } from "@/lib/api";

export type RecordingStatus = "recording" | "processing" | "done" | "failed" | "stopped";
export type SummaryStatus = "none" | "pending" | "running" | "done" | "failed" | "too_short";

export interface TranscriptSegment {
  index: number;
  start_ms: number;
  end_ms: number;
  speaker: string | null;
  text: string;
}

export interface SummaryPoint {
   
  text: string;
  cites: number[];
  assignee?: string;
  /** The assignee's account, when the meeting knows it: written as a person mention. */
  assignee_id?: string;
  /** A to-do's deadline, YYYY-MM-DD: written as a date mention. */
  due?: string;
  /** A second level of points. */
  children?: SummaryPoint[];
}

export interface SummaryTable {
  columns: string[];
  rows: { cells: string[]; cites: number[] }[];
}

export interface SummaryQuote {
  text: string;
  speaker: string;
  cites: number[];
}

export interface MeetingSummary {
  overview: SummaryPoint[];
  /** The placeholder speakers the summary named (说话人 2 → 刘总); a sure one already names the transcript's speaker. */
  speakers?: { label: string; name: string; sure: boolean }[];
  sections: {
    kind: "key_points" | "decisions" | "action_items" | "follow_ups" | "other";
    title: string;
    items: SummaryPoint[];
    emoji?: string;
    table?: SummaryTable;
    quotes?: SummaryQuote[];
    /** What the section says when nothing was said for it ("无待办事项"). */
    note?: string;
  }[];
  template?: string;
  transcript_source?: string;
  generated_at?: string;
   
  partial?: boolean;
}

export interface MeetingAttendee {
  user_id: string;
  name: string;
  email: string;
}

export interface MeetingRecording {
  id: string;
  page_id: string;
  notebook_id: string;
  source: "live" | "upload";
  capture: "" | "mic" | "mic_system";
  language: string;
  status: RecordingStatus;
  summary_status: SummaryStatus;
  error_code: string | null;
  summary_error: string | null;
  started_at: string | null;
  stopped_at: string | null;
  live_ms: number;
  audio_ms: number;
  transcript_source: "live" | "batch";
  segments_from: number;
  segment_count: number;
  segments: TranscriptSegment[];
  transcript_chars: number;
  speakers: Record<string, { name: string; user_id?: string }>;
  summary: MeetingSummary | null;
  summary_version: number;
  applied_version: number;
  template: string;
  template_page_id: string | null;
  keep_audio: boolean;
  audio_available: boolean;
  /** Where the kept recording is read (its attachment), while it is kept; null once deleted. */
  audio_url?: string | null;
   
  audio_delete_after?: string | null;
  can_retranscribe?: boolean;
   
  coverage_gaps?: { start_ms: number; end_ms: number }[];
  is_recorder: boolean;
  can_edit: boolean;
  event: { title: string; start_at: string | null; end_at: string | null; attendees: MeetingAttendee[] } | null;
  limits: { daily_cap_ms: number; remaining_today_ms: number; min_summary_chars: number };
}

 
export interface MeetingSummaryDraft {
  summary_status: SummaryStatus;
  summary_version: number;
  seq: number;
  state: "streaming" | "failed" | null;
  changed: boolean;
  summary: Pick<MeetingSummary, "overview" | "sections"> | null;
}

export interface MeetingSettings {
  require_consent: boolean;
  consent_message: string;
  keep_audio: boolean;
  can_change: boolean;
}

const BASE = "/api/v1/mrnote-workspace/meetings";
const at = (id: string, tail = "") => `${BASE}/${encodeURIComponent(id)}${tail}`;

export interface AgendaItem {
  title: string;
  minutes: number;
  owner: string | null;
  /** Clock times from the meeting's start, when it has one ("10:00"). */
  from?: string;
  to?: string;
}

export const meetingApi = {
  start: (body: { page_id: string; source: "live" | "upload"; capture?: "" | "mic" | "mic_system"; language?: string; consent_acknowledged?: boolean; template?: string }) =>
    apiPost<MeetingRecording>(BASE, body),
  get: (id: string, since?: number, signal?: AbortSignal) =>
    apiGet<MeetingRecording>(at(id, since !== undefined ? `?since=${since}` : ""), signal ? { signal } : undefined),
  liveTicket: (id: string) => apiPost<{ ticket: string; expires_in_seconds: number }>(at(id, "/live-ticket"), {}),
  transcribe: (id: string, attachmentId: string) => apiPost<MeetingRecording>(at(id, "/transcribe"), { attachment_id: attachmentId, privacy_acknowledged: true }),
  finish: (id: string) => apiPost<MeetingRecording>(at(id, "/finish"), {}),
   
  unlinked: (pageId: string) =>
    apiGet<{ recordings: { id: string; status: string; source: string; started_at: string | null; audio_ms: number; live_ms: number }[] }>(
      `/api/v1/mrnote-workspace/meetings?page_id=${encodeURIComponent(pageId)}`,
    ).then((answer) => answer.recordings),
   
  retry: (id: string) => apiPost<MeetingRecording>(at(id, "/retry"), {}),
   
  retranscribe: (id: string) => apiPost<MeetingRecording>(at(id, "/retranscribe"), {}),
  speakers: (id: string, speakers: Record<string, { name: string; user_id?: string } | null>) => apiPatch<MeetingRecording>(at(id, "/speakers"), { speakers }),
  summaryDraft: (id: string, since: number, signal?: AbortSignal) =>
    apiGet<MeetingSummaryDraft>(at(id, `/summary-draft?since=${since}`), signal ? { signal } : undefined),
  /** Whether a summary is being made again (another window's 重新生成), the state alone. */
  summaryPeek: (id: string) => apiGet<MeetingSummaryDraft>(at(id, "/summary-draft?peek=true")),
  summary: (id: string, template: string, templatePageId?: string | null) =>
    apiPost<MeetingRecording>(at(id, "/summary"), { template, template_page_id: templatePageId ?? null }),
  applyClaim: (id: string, window: string, version: number) => apiPost<{ granted: boolean }>(at(id, "/apply-claim"), { window, version }),
  applied: (id: string, window: string, version: number) => apiPost<{ applied_version: number }>(at(id, "/applied"), { window, version }),
  /** 加入我的任务: the summary's to-dos that name nobody become the caller's (how many). */
  claimActions: (id: string) => apiPost<{ count: number }>(at(id, "/claim-actions"), {}),
  /** 让 AI 起草议程: the agenda of the page's meeting, drafted in one short call (no chat conversation). */
  draftAgenda: (pageId: string) => apiPost<{ items: AgendaItem[] }>("/api/v1/mrnote-workspace/meeting-agenda", { page_id: pageId }),
  /** 删除录音和转写: the audio and the transcript deleted now (the summary and the notes stay in the page). */
  deleteMedia: (id: string) => apiDelete<MeetingRecording>(at(id, "/media")),
  keepAudio: (id: string, keep: boolean) => apiPatch<MeetingRecording>(at(id), { keep_audio: keep }),
  settings: (pageId: string) => apiGet<MeetingSettings>(`/api/v1/mrnote-workspace/meeting-settings?page_id=${encodeURIComponent(pageId)}`),
  saveSettings: (pageId: string, values: Partial<Omit<MeetingSettings, "can_change">>) =>
    apiPut<MeetingSettings>(`/api/v1/mrnote-workspace/meeting-settings?page_id=${encodeURIComponent(pageId)}`, values),
  /** The recording as an ordinary attachment of the page (the existing upload route). */
  upload: async (pageId: string, file: File, signal?: AbortSignal): Promise<string> => {
    const form = new FormData();
    form.append("file", file);
    form.append("title", file.name);
    const made = await apiPostFormData<{ attachment_id?: string; id?: string }>(
      `/api/v1/pages/${encodeURIComponent(pageId)}/attachments/upload`,
      form,
      signal ? { signal } : undefined,
    );
    const id = made.attachment_id ?? made.id;
    if (!id) throw new Error("meeting_upload_invalid");
    return id;
  },
};

 

export const MEETING_UPLOAD_ACCEPT = ".aac,.m4a,.mp3,.wav,.mp4,.mov,.webm,audio/aac,audio/mp4,audio/x-m4a,audio/mpeg,audio/wav,audio/x-wav,video/mp4,video/quicktime,video/webm";

export function uploadableMeetingFile(file: Pick<File, "name" | "type">): boolean {
  const name = file.name.toLowerCase();
  return /\.(aac|m4a|mp3|wav|mp4|mov|webm)$/u.test(name) || ["audio/aac", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/vnd.wave", "video/mp4", "video/quicktime", "video/webm"].includes(file.type);
}

/** The error code an API failure carries (for the block's message). */
export function meetingErrorCode(error: unknown): string {
  const record = error as { code?: unknown; status?: unknown } | null;
  if (record && typeof record.code === "string" && record.code) return record.code;
  return "unknown";
}
