/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
// The three nodes are main's (workspaceObjectNodes.ts: a page written with the switch on keeps its meeting notes when

import {
  MR_MEETING_CITE, MR_MEETING_NOTES, MR_MEETING_PART, MrMeetingCiteBase, MrMeetingNotesBase, MrMeetingPartBase,
} from "@/components/console/editor/native-document/workspaceObjectNodes";
export { MR_MEETING_CITE, MR_MEETING_NOTES, MR_MEETING_PART, citeRefs } from "@/components/console/editor/native-document/workspaceObjectNodes";
export const MR_MEETING_NODE_TYPES = [MR_MEETING_NOTES, MR_MEETING_PART, MR_MEETING_CITE] as const;

export type MeetingStatus = "idle" | "recording" | "processing" | "done" | "failed";
export type MeetingPartName = "summary" | "notes";
export const MEETING_TEMPLATES = ["auto", "standup", "sales", "interview", "custom"] as const;
export type MeetingTemplate = (typeof MEETING_TEMPLATES)[number];

export interface MrMeetingNotesAttrs {
  /** The recording's id; "" until the first recording starts. */
  meetingId: string;
  title: string;
  status: MeetingStatus;
  /** The summary version the Summary part holds (0: none written). */
  summaryVersion: number;
  template: MeetingTemplate;
   
  event?: string;
  block_id: string | null;
}

export const MrMeetingNotesSpec = MrMeetingNotesBase;
export const MrMeetingPartSpec = MrMeetingPartBase;
export const MrMeetingCiteSpec = MrMeetingCiteBase;

export const MR_MEETING_SPECS = [MrMeetingNotesSpec, MrMeetingPartSpec, MrMeetingCiteSpec];

export { emptyMeetingNotes } from "./meetingBlockJson";

/** A citation pressed (the summary's, or the summary still being written): the block shows the transcript there. */
export const MEETING_CITE_EVENT = "mrai:meeting-cite";
