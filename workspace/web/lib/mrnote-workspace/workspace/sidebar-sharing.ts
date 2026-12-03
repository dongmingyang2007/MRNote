/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";

import { apiGet, personalWorkspaceId } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { afterFirstScreen, firstScreenIsIn } from "@/lib/mrnote-workspace/after-first-screen";

export interface SidebarSharing {
  readonly sharedPageIds: ReadonlySet<string>;
  readonly memberCount: number;
  /** Page icons the person chose (an emoji, or `attachment:<id>`), by page id. */
  readonly icons: Readonly<Record<string, string>>;
   
  readonly editors: Readonly<Record<string, PageEditor>>;
   
  readonly sharedWith?: Readonly<Record<string, SharedWith>>;
  readonly people?: Readonly<Record<string, SharedPerson>>;
}

/** Someone a shared page is shared with, as their avatar draws (lib/user-avatar's wire fields). */
export interface SharedPerson {
  readonly name: string;
  readonly avatar_kind?: string | null;
  readonly avatar_doodle?: string | null;
  readonly avatar_url_small?: string | null;
  readonly accent_color?: string | null;
}

/** Who else reads a shared page: a few named, all counted (one batch for the sidebar, no read per row). */
export interface SharedWith {
  readonly ids: readonly string[];
  readonly count: number;
}

export interface PageEditor {
  readonly id: string | null;
  readonly name: string;
  readonly at: string | null;
}

const EMPTY: SidebarSharing = Object.freeze({ sharedPageIds: new Set<string>(), memberCount: 1, icons: {}, editors: {} });

const CACHE_PREFIX = "mrai.mrnote-workspace.sidebar-sharing.";

// kept on this device per account (not per tab): the sidebar draws Shared / Private from it on its
// first frame, as the entry's snapshot did, and the answer from the server only corrects it
function cacheKey(notebookId: string): string {
  return `${CACHE_PREFIX}${personalWorkspaceId() ?? "anonymous"}.${notebookId}`;
}

function cachedSharing(notebookId: string): SidebarSharing {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(cacheKey(notebookId));
    if (!raw) return EMPTY;
    const value = JSON.parse(raw) as { shared?: unknown; members?: unknown; icons?: unknown };
    const ids = Array.isArray(value.shared) ? value.shared.filter((id): id is string => typeof id === "string") : [];
    return { sharedPageIds: new Set(ids), memberCount: typeof value.members === "number" ? value.members : 1, icons: iconsOf(value.icons), editors: {} };
  } catch {
    return EMPTY;
  }
}

function iconsOf(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (value && typeof value === "object") {
    for (const [id, icon] of Object.entries(value as Record<string, unknown>)) if (typeof icon === "string") out[id] = icon;
  }
  return out;
}

function keepSharing(notebookId: string, shared: readonly string[], members: number, icons: Record<string, string>): void {
  try {
    window.localStorage.setItem(cacheKey(notebookId), JSON.stringify({ shared, members, icons }));
  } catch {
    // nothing kept: the next visit asks again
  }
}

/**
 * The notebook's sharing, refreshed when `pagesVersion` changes (the sidebar passes something
 * that changes with its page list: a page made, moved, shared).
 */
export function useSidebarSharing(notebookId: string, pagesVersion: string, enabled: boolean): SidebarSharing {
  const [sharing, setSharing] = useState<SidebarSharing>(() => (MRNOTE_WORKSPACE_ENABLED && enabled ? cachedSharing(notebookId) : EMPTY));
  const [settled, setSettled] = useState(firstScreenIsIn);
  const [cachedFor, setCachedFor] = useState(notebookId);
  if (cachedFor !== notebookId) {
    // another notebook: its own cached answer on this very render
    setCachedFor(notebookId);
    setSharing(MRNOTE_WORKSPACE_ENABLED && enabled ? cachedSharing(notebookId) : EMPTY);
  }
  useEffect(() => {
    if (!MRNOTE_WORKSPACE_ENABLED || !enabled || settled) return undefined;
    return afterFirstScreen(() => setSettled(true));
  }, [enabled, settled]);
  useEffect(() => {
    if (!MRNOTE_WORKSPACE_ENABLED || !enabled || !settled || !notebookId || notebookId === "guest") return undefined;
    let live = true;
    // asked at once: the tree's data is what the first row waits for
    const timer = window.setTimeout(() => {
      void apiGet<{
        shared_page_ids?: string[];
        member_count?: number;
        icons?: unknown;
        editors?: Record<string, PageEditor>;
        shared_with?: Record<string, SharedWith>;
        people?: Record<string, SharedPerson>;
      }>(
        `/api/v1/mrnote-workspace/sidebar?notebook_id=${encodeURIComponent(notebookId)}`,
      )
        .then((answer) => {
          if (!live || !answer) return;
          const ids = Array.isArray(answer.shared_page_ids) ? answer.shared_page_ids : [];
          const members = typeof answer.member_count === "number" ? answer.member_count : 1;
          const icons = iconsOf(answer.icons);
          keepSharing(notebookId, ids, members, icons);
          setSharing({
            sharedPageIds: new Set(ids),
            memberCount: members,
            icons,
            editors: answer.editors ?? {},
            sharedWith: answer.shared_with ?? {},
            people: answer.people ?? {},
          });
        })
        .catch(() => undefined);
    }, 0);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [enabled, notebookId, pagesVersion, settled]);
  return sharing;
}
