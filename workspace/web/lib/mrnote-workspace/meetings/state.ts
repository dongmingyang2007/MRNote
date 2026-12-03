/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { MeetingRecording } from "./api";
import type { RecorderSnapshot } from "./recorder";

export type MeetingView =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "stopping"
  | "uploading"
  | "transcribing"
  | "summarizing"
  | "done"
  | "failed"
  | "stopped";

export type MeetingTab = "summary" | "notes" | "transcript";

export interface MeetingBlockState {
  readonly view: MeetingView;
  /** Recording in progress somewhere (this window or another). */
  readonly live: boolean;
  /** This window holds the microphone. */
  readonly recordingHere: boolean;
  readonly canStart: boolean;
  readonly canStop: boolean;
  readonly canRetrySummary: boolean;
  readonly elapsedMs: number;
  /** The summary on the server is newer than the one the page holds. */
  readonly summaryToApply: number | null;
}

export function meetingBlockState(input: {
  status: string;
  meetingId: string;
  summaryVersion: number;
  recording: MeetingRecording | null;
  recorder: RecorderSnapshot | null;
  editable: boolean;
  now?: number;
}): MeetingBlockState {
  const { recording, recorder } = input;
  const recorderActive = recorder && recorder.phase !== "finished" && recorder.phase !== "error" ? recorder : null;
  let view: MeetingView;
  if (recorderActive) {
    view = recorderActive.phase === "finished" || recorderActive.phase === "error" ? "transcribing" : recorderActive.phase;
  } else if (!input.meetingId) {
    view = "idle";
  } else if (!recording) {
    // not read yet: what the page last said
    view = input.status === "done" ? "done" : input.status === "failed" ? "failed" : input.status === "recording" ? "recording" : input.status === "processing" ? "transcribing" : "idle";
  } else if (recording.status === "recording") {
    view = "recording";
  } else if (recording.status === "stopped") {
    view = "stopped";
  } else if (recording.status === "processing") {
    view = recording.summary_status === "running" || recording.summary_status === "pending" ? "summarizing" : "transcribing";
  } else if (recording.status === "failed") {
    view = "failed";
  } else {
    view = recording.summary_status === "running" || recording.summary_status === "pending" ? "summarizing" : "done";
  }
  const live = view === "recording" || view === "paused" || view === "starting" || view === "stopping";
  const startedAt = recording?.started_at ? Date.parse(recording.started_at) : NaN;
  const elapsedMs = recorderActive
    ? recorderActive.elapsedMs
    : recording
      ? live && Number.isFinite(startedAt)
        ? Math.max(0, (input.now ?? Date.now()) - startedAt)
        : Math.max(recording.live_ms, recording.audio_ms)
      : 0;
  // whether this window may write it is the server's to say (apply-claim): one window writes each version
  const summaryToApply = recording && recording.summary_version > input.summaryVersion && recording.applied_version < recording.summary_version ? recording.summary_version : null;
  return {
    view,
    live,
    recordingHere: !!recorderActive,
    canStart: input.editable && (view === "idle" || view === "failed"),
    canStop: !!recorderActive && (view === "recording" || view === "paused"),
    
    // old rule, or nothing said but notes written since -- is offered 生成摘要; the server says when there is nothing
    canRetrySummary: input.editable && !!recording && recording.status === "done" && recording.summary_status !== "running" && recording.summary_status !== "pending",
    elapsedMs,
    summaryToApply,
  };
}

 
export function defaultMeetingTab(view: MeetingView, hasSummary: boolean): MeetingTab {
  if (view === "done" && hasSummary) return "summary";
  return "notes";
}

/** How often to read the recording again (ms), or null when nothing changes by itself any more. */
export function meetingPollInterval(state: MeetingBlockState, recording: MeetingRecording | null): number | null {
  if (state.recordingHere) return null; // this window hears it as it is said
  switch (state.view) {
    case "recording":
    case "paused":
      return 2_000;
    case "transcribing":
    case "summarizing":
    case "uploading":
    case "stopping":
      return 3_000;
    case "done":
      return recording && recording.summary_version > recording.applied_version ? 3_000 : null;
    default:
      return null;
  }
}

/** "Speaker 2" for an unnamed speaker id "1"; a named one by its name. */
export function speakerName(recording: Pick<MeetingRecording, "speakers">, speaker: string | null, word: string): string {
  if (speaker === null || speaker === "") return "";
  const named = recording.speakers[speaker]?.name;
  if (named) return named;
  const number = Number(speaker);
  return Number.isInteger(number) ? `${word} ${number + 1}` : `${word} ${speaker}`;
}

/** Live polling keeps what was read: the lines from `segments_from` replace the tail. */
export function mergeSegments(known: MeetingRecording | null, fresh: MeetingRecording): MeetingRecording {
  if (!known || fresh.segments_from === 0 || known.transcript_source !== fresh.transcript_source) return fresh;
  const head = known.segments.slice(0, fresh.segments_from);
  return { ...fresh, segments: [...head, ...fresh.segments], segments_from: 0 };
}
