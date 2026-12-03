/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * A new, empty AI meeting-notes block as stored JSON (the parts in their fixed order). No editor code:
 * the sidebar's "Join and transcribe" builds a notes page with it without loading the editor.
 */

export function emptyMeetingNotes(title = ""): Record<string, unknown> {
  return {
    type: "mrMeetingNotes",
    attrs: { meetingId: "", title, status: "idle", summaryVersion: 0, template: "auto" },
    content: [
      { type: "mrMeetingPart", attrs: { part: "summary" }, content: [{ type: "paragraph" }] },
      { type: "mrMeetingPart", attrs: { part: "notes" }, content: [{ type: "paragraph" }] },
    ],
  };
}
