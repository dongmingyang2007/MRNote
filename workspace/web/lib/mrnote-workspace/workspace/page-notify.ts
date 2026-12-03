/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useSyncExternalStore } from "react";

import type { PointerContextMenuAction } from "@/components/ui/PointerContextMenu";
import { apiGet, apiPut } from "@/lib/api";
import { postCommentNotice } from "@/lib/mrnote-workspace/workspace/comment-replies";
import { afterFirstScreen } from "@/lib/mrnote-workspace/after-first-screen";

 
export type NotifyLevel = "all_updates" | "important_updates" | "all_comments" | "replies_mentions";
const LEVELS: readonly NotifyLevel[] = ["all_updates", "important_updates", "all_comments", "replies_mentions"];
const known = (level: unknown): NotifyLevel => (LEVELS.includes(level as NotifyLevel) ? (level as NotifyLevel) : "replies_mentions");

// keyed by the level's own address: "/pages/<id>" or "/databases/<db>/records/<record>"
const levels = new Map<string, NotifyLevel>();
const asked = new Set<string>();
// a level set here since the read was sent: the read's (older) answer does not overwrite it
const writes = new Map<string, number>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const pageNotifyKey = (pageId: string) => `/pages/${encodeURIComponent(pageId)}`;
export const recordNotifyKey = (databaseId: string, recordId: string) =>
  `/databases/${encodeURIComponent(databaseId)}/records/${encodeURIComponent(recordId)}`;

function read(key: string): void {
  if (!key || asked.has(key)) return;
  asked.add(key);
  // After the first screen (CONTRACTS 11.2.2): the level shows the default until then, as it does until any read.
  afterFirstScreen(() => {
    const generation = writes.get(key) ?? 0;
    void apiGet<{ level?: NotifyLevel }>(`/api/v1/mrnote-workspace${key}/notify-me`).then((answer) => {
      // the read waits for the first screen (or the first press): a level chosen meanwhile is the newer one
      if ((writes.get(key) ?? 0) !== generation) return;
      levels.set(key, known(answer.level));
      changed();
    }, () => asked.delete(key));
  });
}

/** The person's level there (the default until it is read); `key` from pageNotifyKey / recordNotifyKey, or "" for none. */
export function useNotifyLevel(key: string): NotifyLevel {
  useEffect(() => read(key), [key]);
  return useSyncExternalStore(subscribe, () => levels.get(key) ?? "replies_mentions", () => "replies_mentions");
}

export function setNotifyLevel(key: string, level: NotifyLevel): Promise<void> {
  const before = levels.get(key) ?? "replies_mentions";
  writes.set(key, (writes.get(key) ?? 0) + 1);
  levels.set(key, level);
  changed();
  return apiPut<{ level?: NotifyLevel }>(`/api/v1/mrnote-workspace${key}/notify-me`, { level }).then(
    () => undefined,
    () => {
      levels.set(key, before);
      changed();
    },
  );
}




export function notifyMeEntry(
  t: (key: string) => string,
  key: string,
  level: NotifyLevel,
  options: { readonly record?: boolean; readonly testId: string },
): PointerContextMenuAction {
  const choices: readonly NotifyLevel[] = options.record ? LEVELS : ["all_comments", "replies_mentions"];
  const words: Record<NotifyLevel, [string, string | undefined]> = {
    all_updates: [t("mrnoteWorkspace.workspace.notify.allUpdates"), undefined],
    important_updates: [t("mrnoteWorkspace.workspace.notify.important"), t("mrnoteWorkspace.workspace.notify.importantDetail")],
    all_comments: [t("mrnoteWorkspace.workspace.notify.all"), undefined],
    replies_mentions: [t("mrnoteWorkspace.workspace.notify.replies"), undefined],
  };
  const ids: Record<NotifyLevel, string> = { all_updates: "updates", important_updates: "important", all_comments: "all", replies_mentions: "replies" };
  return {
    id: "notify",
    label: t("mrnoteWorkspace.workspace.notify.menu"),
    onSelect: () => undefined,
    testId: options.testId,
    submenu: choices.map((choice) => ({
      id: `notify-${ids[choice]}`,
      label: words[choice][0],
      ...(words[choice][1] ? { detail: words[choice][1] } : {}),
      checked: level === choice,
      onSelect: () => void setNotifyLevel(key, choice),
      testId: `${options.testId}-${ids[choice]}`,
    })),
  };
}



export function tellPageFollowersInLab(post: { readonly pageId: string; readonly threadRef: string; readonly messageRef?: string | null; readonly excerpt: string }): void {
  if (process.env.NEXT_PUBLIC_MRNOTE_WORKSPACE !== "1" || !post.pageId || !post.threadRef) return;
  // the server finds the comment in the page's saved content and takes its text from there (comment-replies.ts)
  void postCommentNotice("/api/v1/mrnote-workspace/inbox/page-comments", {
    page_id: post.pageId, thread_ref: post.threadRef.slice(0, 200), message_ref: post.messageRef ?? null,
  });
}
