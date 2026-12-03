/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { ChatMentionReminder, ChatThreadSummary } from "@/lib/messaging-sdk";

export const DIRECT_READ_KEPT_MS = 14 * 24 * 60 * 60 * 1000;

export interface InboxDirectItem {
  readonly kind: "direct";
  readonly threadId: string;
  readonly title: string;
  readonly unread: number;
  readonly messageId: string;
  readonly body: string;
  readonly when: string;
  readonly sender: ChatThreadSummary["members"][number] | null;
}

export interface InboxMentionItem {
  readonly kind: "mention";
  readonly threadId: string;
  readonly title: string;
  /** Unread first, then newest first. */
  readonly mentions: readonly ChatMentionReminder[];
  readonly unread: number;
}

export type InboxConversationItem = InboxDirectItem | InboxMentionItem;

/** The conversations' items, for the inbox (not sorted: the panel sorts every source together). */
export function conversationInboxItems(
  threads: readonly ChatThreadSummary[],
  mentions: readonly ChatMentionReminder[],
  now = Date.now(),
): InboxConversationItem[] {
  const items: InboxConversationItem[] = [];
  const kinds = new Map(threads.map((thread) => [thread.id, thread.kind]));
  for (const thread of threads) {
    if (thread.kind !== "dm" || !thread.lastMessage || thread.archived) continue;
    const last = thread.lastMessage;
    const fromSomeoneElse = !last.sender?.isSelf;
    const unread = Math.max(0, thread.unreadCount || 0);
    if (!unread && (!fromSomeoneElse || now - (Date.parse(last.createdAt) || 0) > DIRECT_READ_KEPT_MS)) continue;
    items.push({
      kind: "direct",
      threadId: thread.id,
      title: thread.title,
      unread,
      messageId: last.id,
      body: last.body,
      when: last.createdAt,
      sender: fromSomeoneElse ? last.sender : (thread.members.find((member) => !member.isSelf) ?? null),
    });
  }
  const byThread = new Map<string, ChatMentionReminder[]>();
  for (const mention of mentions) {
    // a mention in a direct conversation is one of its messages, listed with it
    if (kinds.get(mention.threadId) === "dm") continue;
    const list = byThread.get(mention.threadId) ?? [];
    list.push(mention);
    byThread.set(mention.threadId, list);
  }
  for (const [threadId, list] of byThread) {
    const ordered = [...list].sort(
      (a, b) => Number(Boolean(a.readAt)) - Number(Boolean(b.readAt)) || (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
    );
    items.push({
      kind: "mention",
      threadId,
      title: ordered[0].threadTitle,
      mentions: ordered,
      unread: ordered.filter((mention) => !mention.readAt).length,
    });
  }
  return items;
}

/** When the item happened: the direct conversation's newest message, the group's newest mention. */
export function conversationItemWhen(item: InboxConversationItem): string {
  if (item.kind === "direct") return item.when;
  return item.mentions.reduce((latest, mention) => (mention.createdAt > latest ? mention.createdAt : latest), item.mentions[0].createdAt);
}

/** What the sidebar's inbox badge adds for the conversations. */
export function conversationUnreadCount(threads: readonly ChatThreadSummary[], mentions: readonly ChatMentionReminder[]): number {
  return conversationInboxItems(threads, mentions).reduce((sum, item) => sum + item.unread, 0);
}

/** The message an item opens at: the earliest unread mention (else the newest), the direct conversation's newest. */
export function conversationItemTarget(item: InboxConversationItem): { threadId: string; messageId: string } {
  if (item.kind === "direct") return { threadId: item.threadId, messageId: item.messageId };
  const unread = item.mentions.filter((mention) => !mention.readAt);
  const target = unread.length ? unread[unread.length - 1] : item.mentions[0];
  return { threadId: item.threadId, messageId: target.messageId };
}
