/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
const KEY = "mrai.mrnote-workspace.meeting-intent";
const FRESH_MS = 120_000;

interface Intent {
  pageId: string;
  at: number;
  inserted?: boolean;
}

function read(): Intent | null {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as Intent | null;
    if (!value || typeof value.pageId !== "string" || Date.now() - Number(value.at) > FRESH_MS) return null;
    return value;
  } catch {
    return null;
  }
}

function write(value: Intent | null): void {
  try {
    if (value) window.sessionStorage.setItem(KEY, JSON.stringify(value));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // no storage: the person presses Start themselves
  }
}

export function requestMeetingTranscription(pageId: string): void {
  write({ pageId, at: Date.now() });
}



export function meetingIntentFor(pageId: string | null, meetingId: string): boolean {
  const intent = read();
  return !!intent && !!pageId && intent.pageId === pageId && !meetingId;
}

/** A block of this page with no recording yet takes the ask (true once). */
export function takeMeetingIntent(pageId: string | null, meetingId: string): boolean {
  const intent = read();
  if (!intent || !pageId || intent.pageId !== pageId || meetingId) return false;
  write(null);
  return true;
}

/** This page was asked to transcribe and holds no meeting block: true once, and the block is put in. */
export function meetingBlockWanted(pageId: string | null): boolean {
  const intent = read();
  if (!intent || !pageId || intent.pageId !== pageId || intent.inserted) return false;
  write({ ...intent, inserted: true });
  return true;
}
