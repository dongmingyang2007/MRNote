/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { personalWorkspaceId } from "@/lib/api";

export const WORKSPACE_SIDEBAR_MIN_WIDTH = 240;
export const WORKSPACE_SIDEBAR_MAX_WIDTH = 480;
export const WORKSPACE_SIDEBAR_DEFAULT_WIDTH = 260;
const WIDTH_KEY_PREFIX = "mrai.mrnote-workspace.sidebar.width.";

function widthKey(): string {
  return WIDTH_KEY_PREFIX + (personalWorkspaceId() ?? "anonymous");
}

export function clampWorkspaceSidebarWidth(value: number): number {
  return Math.round(Math.min(WORKSPACE_SIDEBAR_MAX_WIDTH, Math.max(WORKSPACE_SIDEBAR_MIN_WIDTH, value)));
}

/** The width this browser keeps for this account's sidebar. */
export function readWorkspaceSidebarWidth(): number {
  if (typeof window === "undefined") return WORKSPACE_SIDEBAR_DEFAULT_WIDTH;
  try {
    const value = Number(window.localStorage.getItem(widthKey()));
    return Number.isFinite(value) && value > 0 ? clampWorkspaceSidebarWidth(value) : WORKSPACE_SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return WORKSPACE_SIDEBAR_DEFAULT_WIDTH;
  }
}

export function keepWorkspaceSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(widthKey(), String(width));
  } catch {
    // kept for this page only
  }
}
