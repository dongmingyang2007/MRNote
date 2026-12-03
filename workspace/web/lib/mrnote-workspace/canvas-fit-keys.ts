/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/** Whether a key press asks the canvas to show everything on it (not while typing in a field or an editor). */
export function isFitAllKey(event: Pick<KeyboardEvent, "altKey" | "shiftKey" | "ctrlKey" | "metaKey" | "code" | "target">): boolean {
  if (event.ctrlKey || event.metaKey || event.code !== "Digit1") return false;
  if (!event.altKey && !event.shiftKey) return false;
  const target = event.target as HTMLElement | null;
  return !(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)));
}
