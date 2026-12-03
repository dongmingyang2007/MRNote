/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
const KEY = "mrai.mrnote-workspace.meeting.export-without-transcript";

export function meetingExportOmitsTranscript(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setMeetingExportOmitsTranscript(omit: boolean): void {
  try {
    if (omit) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // not kept: the export carries the transcript, as by default
  }
}
