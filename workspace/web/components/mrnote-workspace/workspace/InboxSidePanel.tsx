"use client";

























/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import UserAvatar from "@/components/console/UserAvatar";
import type { UserAvatarSource } from "@/lib/user-avatar";
import { ArchiveRestore, Bookmark, BookmarkCheck, Check, ChevronDown, ChevronsLeft, CircleDot, FileArchive, Mail, Pin } from "@/components/office-ribbon/icons/houseIcons";
import { useMenuPresence } from "@/lib/use-menu-presence";
import { useRouter } from "@/i18n/navigation";
import { apiGet, apiPost } from "@/lib/api";
import {
  INBOX_NARROW_PX,
  INBOX_WIDTH_DEFAULT,
  INBOX_WIDTH_MAX,
  INBOX_WIDTH_MIN,
  keepInboxPinned,
  keepInboxWidth,
  readInboxWidth,
} from "@/lib/mrnote-workspace/workspace/inbox-panel-prefs";
import { publishCanvasCoveredLeft } from "@/lib/canvas-covered-edge";
import {
  collabNotificationHref,
  fetchCollabNotifications,
  markAllCollabNotificationsRead,
  markCollabNotificationsRead,
  type CollabNotification,
} from "@/lib/collab-notifications";
import { sidebarOverlayHost } from "@/lib/mrnote-workspace/workspace/overlay-host";
import {
  listChatMentionReminders,
  listChatSavedMessages,
  listChatThreads,
  markThreadRead,
  markVisibleChatMentionsRead,
  setChatSavedMessage,
  updateChatThreadPreferences,
  type ChatSavedMessage,
} from "@/lib/messaging-sdk";
import {
  conversationInboxItems,
  conversationItemTarget,
  conversationItemWhen,
  type InboxConversationItem,
} from "@/lib/mrnote-workspace/workspace/inbox-messages";
import {
  COLLAB_INBOX_REFRESH_EVENT,
  MESSAGES_READ_ELSEWHERE_EVENT,
  OPEN_MESSAGES_WINDOW_EVENT,
  requestMessagesIntent,
  type MessagesIntent,
} from "@/lib/workspace-alerts";
import { parseObjectAddress } from "@/lib/workspace-objects/address";
import { revealObjectByLocate } from "@/lib/workspace-objects/references";

import { InboxIconButton, InboxItemRow } from "./InboxItemRow";
import styles from "./InboxSidePanel.module.css";

export type InboxFilter = "all" | "unread" | "mentions" | "messages" | "invites" | "assigned" | "later" | "archived";
export const INBOX_FILTERS: readonly InboxFilter[] = ["all", "unread", "mentions", "messages", "invites", "assigned", "later", "archived"];
 
export const INBOX_PRIMARY_FILTERS: readonly InboxFilter[] = ["all", "unread", "mentions", "messages"];
export const INBOX_MORE_FILTERS: readonly InboxFilter[] = ["invites", "assigned", "later", "archived"];

type Say = (key: string, values?: Record<string, string>) => string;

interface LabInboxItem {
  readonly id: string;
  readonly kind: string;
  readonly address: string | null;
  readonly notebook_id: string | null;
  readonly page_id: string | null;
  readonly page_title: string | null;
  readonly actor: { id: string; name: string } | null;
  readonly payload: Record<string, unknown>;
  readonly occurred_at: string | null;
  readonly read: boolean;
  readonly archived?: boolean;
}

export interface InboxEntry {
  readonly key: string;
  /** "chat": a conversation's item; "saved": a message kept for later in 消息 */
  readonly source: "collab" | "lab" | "chat" | "saved";
  readonly id: string;
  /** Every notice the item stands for (several people joining one notebook are one item). */
  readonly ids: readonly string[];
  readonly kind: string;
  readonly category: Exclude<InboxFilter, "all" | "unread" | "later" | "archived">;
  /** A group's @mention: a mention, and a conversation's item. */
  readonly mention?: boolean;
  /** Kept for later (稍后处理). */
  readonly later: boolean;
  /** What its row offers: a conversation's item is not archived, and a mention is not made unread again. */
  readonly can: { readonly unread: boolean; readonly archive: boolean };
  readonly chat?: InboxConversationItem;
  readonly saved?: ChatSavedMessage;
  readonly line: string;
  readonly page: string | null;
  readonly excerpt: string | null;
  readonly when: string | null;
  readonly read: boolean;
  readonly archived: boolean;
  readonly person: { readonly name: string; readonly accentColor?: string | null; readonly avatar?: UserAvatarSource | null } | null;
  readonly open: () => void;
  /** The notebook a join notice names and who joined (to group several). */
  readonly joinNotebook?: { readonly id: string; readonly title: string; readonly people: readonly string[] };
}

const MENTIONS = new Set(["comment_mention", "page_mention", "comment_reply", "page_comment"]);
const INVITES = new Set(["notebook_invited", "invite_accepted", "page_shared", "notebook_role_changed"]);

export function inboxCategory(kind: string): InboxEntry["category"] {
  if (MENTIONS.has(kind)) return "mentions";
  if (INVITES.has(kind)) return "invites";
  return "assigned";
}

export function inboxMatches(entry: InboxEntry, filter: InboxFilter): boolean {
  // under 稍后处理 a conversation's kept message is its saved message (listed once)
  if (filter === "later") return entry.later && entry.source !== "chat";
  // a saved message is listed under 稍后处理 only (it is not news)
  if (entry.source === "saved") return false;
  if (filter === "archived") return entry.archived;
  if (entry.archived) return false;
  if (filter === "all") return true;
  if (filter === "unread") return !entry.read;
  if (filter === "mentions" && entry.mention) return true;
  return entry.category === filter;
}

 
export function groupJoins(entries: readonly InboxEntry[], joinedMany: (count: number, notebook: string) => string): InboxEntry[] {
  const out: InboxEntry[] = [];
  const byNotebook = new Map<string, number>();
  for (const entry of entries) {
    const notebook = entry.kind === "invite_accepted" && entry.source === "collab" ? entry.joinNotebook : undefined;
    if (!notebook) {
      out.push(entry);
      continue;
    }
    const key = `${notebook.id}:${inboxGroup(entry.when)}:${(entry.when ?? "").slice(0, 10)}:${entry.archived}`;
    const at = byNotebook.get(key);
    if (at === undefined) {
      byNotebook.set(key, out.length);
      out.push(entry);
      continue;
    }
    const first = out[at];
    const ids = [...first.ids, ...entry.ids];
    // people, not notices: one person joining twice (two invitations) is still one
    const people = [...new Set([...(first.joinNotebook?.people ?? []), ...notebook.people])];
    out[at] = {
      ...first,
      key: `${first.key}+${entry.id}`,
      ids,
      joinNotebook: { ...notebook, people },
      line: people.length > 1 ? joinedMany(people.length, notebook.title) : first.line,
      read: first.read && entry.read,
      later: first.later || entry.later,
      when: (first.when ?? "") >= (entry.when ?? "") ? first.when : entry.when,
    };
  }
  return out;
}

/** "today" for an item of the reader's local today, else "earlier". */
export function inboxGroup(when: string | null, now = new Date()): "today" | "earlier" {
  if (!when) return "earlier";
  const at = new Date(when);
  return at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate() ? "today" : "earlier";
}

function collabLine(t: Say, item: CollabNotification): string {
  const name = item.actor?.displayName || t("mrnoteWorkspace.workspace.inbox.someone");
  const page = item.page?.title || t("common.untitled");
  const notebook = item.notebook?.title || "";
  switch (item.kind) {
    case "notebook_invited":
      return t("mrnoteWorkspace.workspace.inbox.kind.invited", { name, notebook });
    case "notebook_role_changed":
      return t("mrnoteWorkspace.workspace.inbox.kind.role", { notebook });
    case "page_shared":
      return t("mrnoteWorkspace.workspace.inbox.kind.shared", { name, page });
    case "invite_accepted":
      return t("mrnoteWorkspace.workspace.inbox.kind.accepted", { name, notebook });
    default:
      return t("mrnoteWorkspace.workspace.inbox.kind.mention", { name, page });
  }
}

function labLine(t: Say, item: LabInboxItem): string {
  const text = (key: string) => String(item.payload[key] ?? "");
  const name = item.actor?.name || t("mrnoteWorkspace.workspace.inbox.someone");
  if (item.kind === "record_assigned") {
    return t("mrnoteWorkspace.workspace.inbox.kind.assigned", { name, title: text("title") || t("common.untitled"), property: text("property") });
  }
  if (item.kind === "page_mention") return t("mrnoteWorkspace.workspace.inbox.kind.mention", { name, page: item.page_title || t("common.untitled") });
  if (item.kind === "comment_reply") return t("mrnoteWorkspace.workspace.inbox.kind.reply", { name, page: item.page_title || t("common.untitled") });
  if (item.kind === "page_comment") return t("mrnoteWorkspace.workspace.inbox.kind.comment", { name, page: item.page_title || t("common.untitled") });
  if (item.kind === "record_updated") {
    const properties = Array.isArray(item.payload.properties) ? (item.payload.properties as unknown[]).map(String).join(", ") : "";
    return t("mrnoteWorkspace.workspace.inbox.kind.updated", { name, properties, title: text("title") || t("common.untitled") });
  }
  if (item.kind === "reminder") return t("mrnoteWorkspace.workspace.inbox.kind.reminder", { title: text("title") || item.page_title || t("common.untitled") });
  if (item.kind === "automation_paused") return t("mrnoteWorkspace.workspace.inbox.kind.paused", { automation: text("automation") });
  
  if (item.kind === "automation_option_gone") return t("mrnoteWorkspace.workspace.inbox.kind.optionGone", { automation: text("automation") || t("mrnoteWorkspace.workspace.auto.title"), column: text("column"), option: text("option") });
  return t("mrnoteWorkspace.workspace.inbox.kind.automation", { automation: text("automation") || t("mrnoteWorkspace.workspace.auto.title"), message: text("message") });
}

/** The badge reads again; the panel itself does not (it already shows the change: `from` says it was the inbox). */
function nudgeBadge(): void {
  window.dispatchEvent(new CustomEvent(COLLAB_INBOX_REFRESH_EVENT, { detail: { from: "inbox" } }));
}

/** 消息 at the message: the notebook's one Messages window comes forward and takes the intent. */
function openConversation(intent: MessagesIntent): void {
  requestMessagesIntent(intent);
  window.dispatchEvent(new CustomEvent(OPEN_MESSAGES_WINDOW_EVENT, { detail: intent }));
}

/** Read in the inbox: 消息's own records, and an open 消息 catches up. */
async function readConversation(item: InboxConversationItem): Promise<void> {
  if (item.kind === "direct") await markThreadRead(item.threadId, item.messageId);
  else {
    const unread = item.mentions.filter((mention) => !mention.readAt);
    if (unread.length) {
      await markVisibleChatMentionsRead(
        item.threadId,
        unread.map((mention) => ({ messageId: mention.messageId, expectedMessageVersion: mention.messageVersion })),
      );
    }
  }
  window.dispatchEvent(new Event(MESSAGES_READ_ELSEWHERE_EVENT));
}

function chatLine(t: Say, item: InboxConversationItem): string {
  if (item.kind === "direct") {
    const name = item.sender?.displayName || item.title || t("mrnoteWorkspace.workspace.inbox.someone");
    return item.unread > 1
      ? t("mrnoteWorkspace.workspace.inbox.kind.directMany", { name, count: String(item.unread) })
      : t("mrnoteWorkspace.workspace.inbox.kind.direct", { name });
  }
  const name = item.mentions[0].sender?.displayName || t("mrnoteWorkspace.workspace.inbox.someone");
  return item.unread > 1
    ? t("mrnoteWorkspace.workspace.inbox.kind.chatMentionMany", { thread: item.title, count: String(item.unread) })
    : t("mrnoteWorkspace.workspace.inbox.kind.chatMention", { name, thread: item.title });
}

/** Where the panel stands: beside the sidebar card, or over it on a narrow window. */
function placeBeside(card: DOMRect | null, width: number): { left: number; top: number; height: number; width: number; narrow: boolean } {
  const viewportWidth = typeof window === "undefined" ? 1440 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 900 : window.innerHeight;
  const box = card ?? new DOMRect(8, 8, 260, viewportHeight - 16);
  if (viewportWidth < INBOX_NARROW_PX) {
    return { left: box.left, top: box.top, height: box.height, width: Math.min(viewportWidth - box.left - 8, Math.max(box.width, INBOX_WIDTH_MIN)), narrow: true };
  }
  return { left: box.right + 8, top: box.top, height: box.height, width: Math.min(width, viewportWidth - box.right - 24), narrow: false };
}

export function InboxSidePanel({
  open,
  motion,
  anchor,
  pinned,
  onPinned,
  onClose,
}: {
  readonly open: boolean;
  /** lib/use-menu-presence's state: "closed" while it leaves */
  readonly motion: "open" | "closed";
  /** The inbox button: the panel stands beside the card it is in. */
  readonly anchor: HTMLElement | null;
  readonly pinned: boolean;
  readonly onPinned: (pinned: boolean) => void;
  readonly onClose: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const router = useRouter();
  // read through refs: the items are fetched when the panel opens or the filter changes, not each time
  // the translator or router object is new
  const sayRef = useRef(t as unknown as Say);
  sayRef.current = t as unknown as Say;
  const routerRef = useRef(router);
  routerRef.current = router;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [entries, setEntries] = useState<InboxEntry[] | null>(null);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [width, setWidth] = useState(readInboxWidth);
  const [card, setCard] = useState<DOMRect | null>(null);
  const [version, setVersion] = useState(0);
  // the filters on one line: all six when they fit (measured on a hidden copy of the row, as the panel is
  // widened), else three and 更多 with the rest in its menu
  const filtersRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [fitsAll, setFitsAll] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const morePresence = useMenuPresence(moreOpen);

  // the card's box, now and as it changes (opening, narrowing, resizing the sidebar or the window)
  useLayoutEffect(() => {
    const element = anchor?.closest<HTMLElement>(".notebook-side-panel") ?? null;
    const measure = () => setCard(element ? element.getBoundingClientRect() : null);
    measure();
    if (!element) return undefined;
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [anchor]);

  const place = placeBeside(card, width);

  // pinned beside the sidebar, the canvas keeps clear of it (as of the sidebar card)
  useEffect(() => {
    if (!open || !pinned || place.narrow) {
      publishCanvasCoveredLeft(null, "inbox");
      return undefined;
    }
    publishCanvasCoveredLeft(place.left + place.width, "inbox");
    return () => publishCanvasCoveredLeft(null, "inbox");
  }, [open, pinned, place.left, place.width, place.narrow]);

  
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const say = sayRef.current;
    const archivedView = filter === "archived";
    const laterView = filter === "later";
    void Promise.all([
      fetchCollabNotifications({ limit: 50 }).then((page) => page.items).catch(() => [] as CollabNotification[]),
      apiGet<{ items: LabInboxItem[]; collab_archived?: string[]; later?: { source: string; id: string }[] }>(
        `/api/v1/mrnote-workspace/inbox?filter=${archivedView ? "archived" : laterView ? "later" : "all"}`,
      ).catch(() => ({ items: [] as LabInboxItem[], collab_archived: [] as string[], later: [] })),
      Promise.all([listChatThreads(), listChatMentionReminders().then((answer) => answer.items)])
        .then(([threads, mentions]) => conversationInboxItems(threads, mentions))
        .catch(() => [] as InboxConversationItem[]),
      listChatSavedMessages("open").then((page) => page.items).catch(() => [] as ChatSavedMessage[]),
    ]).then(([collab, lab, chats, saved]) => {
      if (!live) return;
      const archived = new Set(lab.collab_archived ?? []);
      const later = new Set((lab.later ?? []).map((entry) => `${entry.source}:${entry.id}`));
      const savedMessages = new Map(saved.map((item) => [item.messageId, item]));
      const notices: InboxEntry[] = [
        ...collab.map<InboxEntry>((item) => ({
          key: `c:${item.id}`,
          source: "collab",
          id: item.id,
          ids: [item.id],
          kind: item.kind,
          category: inboxCategory(item.kind),
          later: later.has(`collab:${item.id}`),
          can: { unread: true, archive: true },
          line: collabLine(say, item),
          page: item.page?.title || item.notebook?.title || null,
          excerpt: item.excerpt,
          when: item.occurredAt,
          read: item.read,
          archived: archived.has(item.id),
          person: item.actor ? { name: item.actor.displayName, accentColor: item.actor.accentColor, avatar: item.actor.avatar } : null,
          joinNotebook:
            item.kind === "invite_accepted" && item.notebook
              ? { id: item.notebook.id, title: item.notebook.title, people: [item.actor?.userId ?? item.id] }
              : undefined,
          open: () => {
            const href = collabNotificationHref(item);
            if (href) routerRef.current.push(href);
          },
        })),
        ...(lab.items ?? []).map<InboxEntry>((item) => ({
          key: `l:${item.id}`,
          source: "lab",
          id: item.id,
          ids: [item.id],
          kind: item.kind,
          category: inboxCategory(item.kind),
          later: laterView || later.has(`lab:${item.id}`),
          can: { unread: true, archive: true },
          line: labLine(say, item),
          page: item.page_title,
          excerpt: typeof item.payload.text === "string" ? item.payload.text : null,
          when: item.occurred_at,
          read: item.read,
          archived: Boolean(item.archived) || archivedView,
          person: item.actor ? { name: item.actor.name } : null,
          open: () => {
            const address = item.address ? parseObjectAddress(item.address) : null;
            if (address) revealObjectByLocate(address, { mode: "classic", select: true });
          },
        })),
      ];
      const conversations = chats.map<InboxEntry>((item) => {
        const target = conversationItemTarget(item);
        const sender = item.kind === "direct" ? item.sender : item.mentions[0].sender;
        return {
          key: `m:${item.kind}:${item.threadId}`,
          source: "chat",
          id: item.threadId,
          ids: [item.threadId],
          kind: item.kind === "direct" ? "chat_direct" : "chat_mention",
          category: "messages",
          mention: item.kind === "mention",
          later: savedMessages.has(target.messageId),
          can: { unread: item.kind === "direct", archive: false },
          chat: item,
          // kept for later: the saved message (its version lets it go again)
          saved: savedMessages.get(target.messageId),
          line: chatLine(say, item),
          page: item.kind === "mention" ? item.title : null,
          excerpt: item.kind === "direct" ? item.body : item.mentions[0].body,
          when: conversationItemWhen(item),
          read: item.unread === 0,
          archived: false,
          person: sender ? { name: sender.displayName, accentColor: sender.accentColor, avatar: sender.avatar } : null,
          open: () => openConversation(target),
        };
      });
      const kept = saved.map<InboxEntry>((item) => ({
        key: `s:${item.id}`,
        source: "saved",
        id: item.id,
        ids: [item.id],
        kind: "chat_saved",
        category: "messages",
        later: true,
        can: { unread: false, archive: false },
        saved: item,
        line: say("mrnoteWorkspace.workspace.inbox.kind.saved", { thread: item.threadTitle }),
        page: item.threadTitle,
        excerpt: item.message.body,
        when: item.createdAt,
        read: true,
        archived: false,
        person: item.message.sender
          ? { name: item.message.sender.displayName, accentColor: item.message.sender.accentColor, avatar: item.message.sender.avatar }
          : null,
        open: () => openConversation({ threadId: item.threadId, messageId: item.messageId }),
      }));
      const next = [
        ...groupJoins(notices, (count, notebook) => say("mrnoteWorkspace.workspace.inbox.kind.joinedMany", { count: String(count), notebook })),
        ...conversations,
        ...kept,
      ];
      next.sort((a, b) => (Date.parse(b.when ?? "") || 0) - (Date.parse(a.when ?? "") || 0));
      setEntries(next);
    });
    return () => {
      live = false;
    };
  }, [filter, open, version]);

  // a new message, a read in 消息, a notice: the open inbox reads again (the badge's own nudge)
  useEffect(() => {
    if (!open) return undefined;
    const again = (event: Event) => {
      if ((event as CustomEvent<{ from?: string } | null>).detail?.from === "inbox") return;
      setVersion((value) => value + 1);
    };
    window.addEventListener(COLLAB_INBOX_REFRESH_EVENT, again);
    return () => window.removeEventListener(COLLAB_INBOX_REFRESH_EVENT, again);
  }, [open]);

  // unpinned: a press outside or Esc closes it (the inbox button toggles it itself)
  useEffect(() => {
    if (!open || pinned) return undefined;
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (rootRef.current?.contains(target) || target?.closest?.("[data-testid='workspace-sidebar-inbox']")) return;
      if (target?.closest?.("[role='menu'], [role='dialog'][data-inbox-keep]")) return;
      onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
    };
  }, [onClose, open, pinned]);

  const change = useCallback((entry: InboxEntry, patch: Partial<Pick<InboxEntry, "read" | "archived" | "later">>) => {
    setEntries((current) => current?.map((item) => (item.key === entry.key ? { ...item, ...patch } : item)) ?? current);
    const ids = [...entry.ids];
    const writes: Promise<unknown>[] = [];
    if (entry.source === "chat" && entry.chat) {
      const chat = entry.chat;
      if (patch.read === true) writes.push(readConversation(chat));
      if (patch.read === false && chat.kind === "direct") {
        writes.push(
          updateChatThreadPreferences(chat.threadId, { markedUnread: true }).then(() => window.dispatchEvent(new Event(MESSAGES_READ_ELSEWHERE_EVENT))),
        );
      }
      if (patch.later !== undefined) {
        const target = conversationItemTarget(chat);
        // let go: the saved message's own version; kept: a message not saved before
        writes.push(
          setChatSavedMessage(target.threadId, target.messageId, {
            action: patch.later ? "save" : "complete",
            expectedVersion: entry.saved?.version ?? 0,
          }),
        );
      }
    } else if (entry.source === "saved" && entry.saved) {
      const saved = entry.saved;
      if (patch.later === false) {
        writes.push(setChatSavedMessage(saved.threadId, saved.messageId, { action: "complete", expectedVersion: saved.version }));
      }
    } else {
      const base = entry.source === "collab" ? "/api/v1/mrnote-workspace/inbox/collab" : "/api/v1/mrnote-workspace/inbox";
      if (patch.read === true) {
        writes.push(entry.source === "collab" ? markCollabNotificationsRead(ids) : apiPost("/api/v1/mrnote-workspace/inbox/read", { ids }));
      }
      if (patch.read === false) writes.push(apiPost(`${base}/unread`, { ids }));
      if (patch.archived === true) writes.push(apiPost(`${base}/archive`, { ids }));
      if (patch.archived === false) writes.push(apiPost(`${base}/unarchive`, { ids }));
      if (patch.later !== undefined) writes.push(apiPost("/api/v1/mrnote-workspace/inbox/later", { source: entry.source, ids, on: patch.later }));
    }
    void Promise.allSettled(writes).then(() => {
      nudgeBadge();
      if (patch.archived !== undefined || patch.later !== undefined) setVersion((value) => value + 1);
    });
  }, []);

  
  // conversations as they are now, not as the list last read them (a message that came a moment ago is read too)
  const markAllRead = () => {
    setEntries((current) => current?.map((item) => ({ ...item, read: true })) ?? current);
    const conversations = Promise.all([listChatThreads(), listChatMentionReminders().then((answer) => answer.items)])
      .then(([threads, mentions]) => Promise.allSettled(conversationInboxItems(threads, mentions).filter((item) => item.unread > 0).map(readConversation)));
    void Promise.allSettled([
      markAllCollabNotificationsRead(),
      apiPost("/api/v1/mrnote-workspace/inbox/read", { all: true }),
      conversations,
    ]).then(nudgeBadge);
  };

  const shown = useMemo(() => (entries ?? []).filter((entry) => inboxMatches(entry, filter)), [entries, filter]);
  const groups = useMemo(() => {
    const today = shown.filter((entry) => inboxGroup(entry.when) === "today");
    const earlier = shown.filter((entry) => inboxGroup(entry.when) === "earlier");
    return [
      { id: "today" as const, label: t("mrnoteWorkspace.workspace.upcoming.today"), items: today },
      { id: "earlier" as const, label: t("mrnoteWorkspace.workspace.inbox.earlier"), items: earlier },
    ].filter((group) => group.items.length);
  }, [shown, t]);

  // the edge: drag to widen (kept per account on this device), double-click for the default
  const resizeFrom = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (place.narrow) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = place.width;
    const move = (moveEvent: PointerEvent) => {
      const next = Math.round(Math.min(INBOX_WIDTH_MAX, Math.max(INBOX_WIDTH_MIN, startWidth + moveEvent.clientX - startX)));
      setWidth(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setWidth((value) => {
        keepInboxWidth(value);
        return value;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const showMarkAll = filter !== "archived" && filter !== "later" && shown.some((entry) => !entry.read);
  // all six on the line when they fit: the hidden copy's width against the row's, as the panel is widened
  useLayoutEffect(() => {
    const row = filtersRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return undefined;
    const check = () => {
      const style = getComputedStyle(row);
      const room = row.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      setFitsAll(measure.scrollWidth <= room);
    };
    check();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(check) : null;
    observer?.observe(row);
    return () => observer?.disconnect();
  }, [showMarkAll, entries]);
  useEffect(() => {
    if (fitsAll) setMoreOpen(false);
  }, [fitsAll]);
  // 更多's menu: its chosen (or first) item has the focus; a press outside or Esc closes it (Esc only it)
  useEffect(() => {
    if (!moreOpen) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const menu = moreMenuRef.current;
      (menu?.querySelector<HTMLButtonElement>("[aria-checked='true']") ?? menu?.querySelector<HTMLButtonElement>("[role='menuitemradio']"))?.focus();
    });
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (moreMenuRef.current?.contains(target) || moreRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setMoreOpen(false);
      moreRef.current?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [moreOpen]);
  const filterTab = (id: InboxFilter) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={filter === id}
      className={styles.filter}
      onClick={() => setFilter(id)}
      data-testid={`workspace-inbox-filter-${id}`}
    >
      {t(`mrnoteWorkspace.workspace.inbox.filter.${id}` as never)}
    </button>
  );

  const host = sidebarOverlayHost();
  if (!host) return null;
  const style: CSSProperties = { left: place.left, top: place.top, height: place.height, width: place.width };
  const time = (when: string | null) => {
    if (!when) return "";
    const at = new Date(when);
    return inboxGroup(when) === "today"
      ? at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : at.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  return createPortal(
    <div
      ref={rootRef}
      className={styles.panel}
      style={style}
      data-state={motion}
      data-pinned={pinned || undefined}
      data-narrow={place.narrow || undefined}
      role="dialog"
      aria-modal={false}
      aria-label={t("mrnoteWorkspace.workspace.inboxTitle")}
      data-testid="workspace-inbox-panel"
    >
      <header className={styles.head}>
        <h2 className={styles.title}>{t("mrnoteWorkspace.workspace.inboxTitle")}</h2>
        <span className={styles.headActions}>
          <button
            type="button"
            className={styles.iconButton}
            aria-pressed={pinned}
            aria-label={t(pinned ? "mrnoteWorkspace.workspace.inbox.unpin" : "mrnoteWorkspace.workspace.inbox.pin")}
            title={t(pinned ? "mrnoteWorkspace.workspace.inbox.unpin" : "mrnoteWorkspace.workspace.inbox.pin")}
            onClick={() => {
              keepInboxPinned(!pinned);
              onPinned(!pinned);
            }}
            data-testid="workspace-inbox-pin"
          >
            <Pin size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t("mrnoteWorkspace.workspace.inbox.collapse")}
            title={t("mrnoteWorkspace.workspace.inbox.collapse")}
            onClick={onClose}
            data-testid="workspace-inbox-collapse"
          >
            <ChevronsLeft size={16} aria-hidden="true" />
          </button>
        </span>
      </header>
      <div ref={filtersRef} className={styles.filters} role="tablist" aria-label={t("mrnoteWorkspace.workspace.inbox.filter.label")}>
        {(fitsAll ? INBOX_FILTERS : INBOX_PRIMARY_FILTERS).map((id) => filterTab(id))}
        {fitsAll ? null : (
          <span className={styles.moreWrap}>
            <button
              ref={moreRef}
              type="button"
              role="tab"
              aria-selected={INBOX_MORE_FILTERS.includes(filter)}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              className={styles.filter}
              onClick={() => setMoreOpen((open) => !open)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setMoreOpen(true);
                }
              }}
              data-testid="workspace-inbox-filter-more"
            >
              {INBOX_MORE_FILTERS.includes(filter) ? t(`mrnoteWorkspace.workspace.inbox.filter.${filter}` as never) : t("toolbar.more")}
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            {morePresence.mounted ? (
              <div
                ref={moreMenuRef}
                role="menu"
                className={styles.moreMenu}
                data-state={morePresence.state}
                aria-label={t("toolbar.more")}
                onKeyDown={(event) => {
                  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role='menuitemradio']"));
                  const at = items.indexOf(document.activeElement as HTMLButtonElement);
                  const next = event.key === "ArrowDown" ? items[(at + 1) % items.length] : event.key === "ArrowUp" ? items[(at - 1 + items.length) % items.length] : null;
                  if (next) {
                    event.preventDefault();
                    next.focus();
                  }
                }}
                data-testid="workspace-inbox-filter-more-menu"
              >
                {INBOX_MORE_FILTERS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={filter === id}
                    className={styles.moreItem}
                    onClick={() => {
                      setFilter(id);
                      setMoreOpen(false);
                      moreRef.current?.focus();
                    }}
                    data-testid={`workspace-inbox-filter-${id}`}
                  >
                    {t(`mrnoteWorkspace.workspace.inbox.filter.${id}` as never)}
                  </button>
                ))}
              </div>
            ) : null}
          </span>
        )}
        {showMarkAll ? (
          <button type="button" className={styles.markAll} onClick={markAllRead} data-testid="workspace-inbox-mark-all">
            {t("mrnoteWorkspace.workspace.inbox.markAllRead")}
          </button>
        ) : null}
        {/* the whole row, unseen, to know whether it fits */}
        <div ref={measureRef} className={styles.filtersMeasure} aria-hidden="true">
          {INBOX_FILTERS.map((id) => (
            <span key={id} className={styles.filter}>
              {t(`mrnoteWorkspace.workspace.inbox.filter.${id}` as never)}
            </span>
          ))}
          {showMarkAll ? <span className={styles.markAll}>{t("mrnoteWorkspace.workspace.inbox.markAllRead")}</span> : null}
        </div>
      </div>
      <div className={styles.list} data-testid="workspace-inbox-list">
        {entries === null ? (
          <div className={styles.loading} aria-busy="true" />
        ) : groups.length === 0 ? (
          <div className={styles.empty} data-testid="workspace-inbox-empty">
            <span className={styles.emptyMark} aria-hidden="true">
              <Check size={22} />
            </span>
            <p>
                  {filter === "archived"
                    ? t("mrnoteWorkspace.workspace.inbox.archivedEmpty")
                    : filter === "later"
                      ? t("mrnoteWorkspace.workspace.inbox.laterEmpty")
                      : t("mrnoteWorkspace.workspace.inbox.allDone")}
                </p>
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.id} className={styles.group} aria-label={group.label}>
              <h3 className={styles.groupHead}>{group.label}</h3>
              <ul className={styles.items}>
                {group.items.map((entry) => (
                  <InboxItemRow
                    key={entry.key}
                    leading={<UserAvatar size={28} name={entry.person?.name || "MR"} accentColor={entry.person?.accentColor ?? null} avatar={entry.person?.avatar ?? null} />}
                    page={entry.page}
                    line={entry.line}
                    excerpt={entry.excerpt}
                    when={time(entry.when)}
                    unread={!entry.read}
                    source={entry.source}
                    onOpen={() => {
                      if (!entry.read) change(entry, { read: true });
                      if (!pinned) onClose();
                      entry.open();
                    }}
                    actions={
                      <>
                        {entry.source === "saved" || (entry.read && !entry.can.unread) ? null : (
                          <InboxIconButton
                            label={t(entry.read ? "mrnoteWorkspace.workspace.inbox.markUnread" : "mrnoteWorkspace.workspace.inbox.markRead")}
                            onClick={() => change(entry, { read: !entry.read })}
                            testId="workspace-inbox-item-read"
                          >
                            {entry.read ? <CircleDot size={15} aria-hidden="true" /> : <Mail size={15} aria-hidden="true" />}
                          </InboxIconButton>
                        )}
                        <InboxIconButton
                          label={t(entry.later ? "mrnoteWorkspace.workspace.inbox.laterDone" : "mrnoteWorkspace.workspace.inbox.later")}
                          pressed={entry.later}
                          onClick={() => change(entry, { later: !entry.later })}
                          testId="workspace-inbox-item-later"
                        >
                          {entry.later ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}
                        </InboxIconButton>
                        {entry.can.archive ? (
                          <InboxIconButton
                            label={t(entry.archived ? "mrnoteWorkspace.workspace.inbox.unarchive" : "mrnoteWorkspace.workspace.inbox.archive")}
                            onClick={() => change(entry, { archived: !entry.archived, ...(entry.archived ? {} : { read: true }) })}
                            testId="workspace-inbox-item-archive"
                          >
                            {entry.archived ? <ArchiveRestore size={15} aria-hidden="true" /> : <FileArchive size={15} aria-hidden="true" />}
                          </InboxIconButton>
                        ) : null}
                      </>
                    }
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      {place.narrow ? null : (
        <div
          className={styles.edge}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("mrnoteWorkspace.workspace.inbox.resize")}
          onPointerDown={resizeFrom}
          onDoubleClick={() => {
            setWidth(INBOX_WIDTH_DEFAULT);
            keepInboxWidth(INBOX_WIDTH_DEFAULT);
          }}
          data-testid="workspace-inbox-edge"
        />
      )}
    </div>,
    host,
  );
}
