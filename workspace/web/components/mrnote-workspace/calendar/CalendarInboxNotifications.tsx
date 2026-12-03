"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";

import type { CalendarNotificationListContext } from "@/components/console/calendar/MemoryCalendar";
import { CalendarEventIcon } from "@/components/console/calendar/CalendarEventIcon";
import { InboxIconButton, InboxItemRow, inboxStyles, inboxTime } from "@/components/mrnote-workspace/workspace/InboxItemRow";
import { Check, Clock3, Mail, Trash2, X } from "@/components/office-ribbon/icons/houseIcons";
import type { CalendarEventGlyph } from "@/lib/calendar/event-glyph";

const REMINDER_GLYPH: CalendarEventGlyph = { kind: "reminder", repeating: false, ai: false };
const MEETING_GLYPH: CalendarEventGlyph = { kind: "meeting", repeating: false, ai: false };

export function CalendarInboxNotifications({ context }: { readonly context: CalendarNotificationListContext }) {
  const t = useTranslations("console-notebooks");
  const [busy, setBusy] = useState<string | null>(null);
  const unread = context.notifications.filter((item) => !item.read_at);
  const run = (key: string, work: () => Promise<void> | undefined) => {
    if (busy) return;
    const pending = work();
    if (!pending) return;
    setBusy(key);
    void pending.catch(() => undefined).finally(() => setBusy(null));
  };
  return (
    <div className={inboxStyles.calendarNotices} data-testid="calendar-inbox-notifications">
      <div className={inboxStyles.head}>
        <h2 className={inboxStyles.title}>{t("dashboard.calendar.notifications")}</h2>
        {context.readAll && unread.length > 0 ? (
          <button
            type="button"
            className={inboxStyles.markAll}
            disabled={busy !== null}
            onClick={() => run("all", () => context.readAll?.())}
            data-testid="calendar-notifications-mark-all"
          >
            {t("mrnoteWorkspace.workspace.inbox.markAllRead")}
          </button>
        ) : null}
        <InboxIconButton label={t("dashboard.calendar.close")} onClick={context.close}>
          <X size={15} aria-hidden="true" />
        </InboxIconButton>
      </div>
      <div className={inboxStyles.list}>
        {context.error ? (
          <div className={inboxStyles.empty} role="alert">
            <p>{t("dashboard.calendar.notificationsFailed")}</p>
            {context.retry ? (
              <button type="button" className={inboxStyles.markAll} onClick={context.retry}>
                {t("dashboard.calendar.notificationsRetry")}
              </button>
            ) : null}
          </div>
        ) : context.notifications.length === 0 ? (
          <div className={inboxStyles.empty} data-testid="calendar-notifications-empty">
            <span className={inboxStyles.emptyMark} aria-hidden="true">
              <Check size={22} />
            </span>
            <p>{t("dashboard.calendar.notificationsEmpty")}</p>
          </div>
        ) : (
          <ul className={inboxStyles.items}>
            {context.notifications.map((notification) => {
              const read = Boolean(notification.read_at);
              return (
                <InboxItemRow
                  key={notification.id}
                  testId="calendar-notification-item"
                  source="calendar"
                  leading={
                    <span className={inboxStyles.calendarGlyph}>
                      <CalendarEventIcon glyph={(notification.kind ?? "reminder") === "reminder" ? REMINDER_GLYPH : MEETING_GLYPH} size={16} />
                    </span>
                  }
                  line={notification.title}
                  excerpt={context.summary(notification)}
                  when={inboxTime(notification.created_at)}
                  unread={!read}
                  onOpen={() => context.open(notification)}
                  actions={
                    <>
                      {!read && context.read ? (
                        <InboxIconButton
                          label={t("mrnoteWorkspace.workspace.inbox.markRead")}
                          busy={busy === `read:${notification.id}`}
                          onClick={() => run(`read:${notification.id}`, () => context.read?.(notification.id))}
                          testId="calendar-notification-read"
                        >
                          <Mail size={15} aria-hidden="true" />
                        </InboxIconButton>
                      ) : null}
                      {!read && notification.can_snooze !== false && context.snooze ? (
                        <InboxIconButton
                          label={context.snoozeLabel}
                          busy={busy === `snooze:${notification.id}`}
                          onClick={() => run(`snooze:${notification.id}`, () => context.snooze?.(notification.id))}
                          testId={`calendar-notification-snooze-${notification.id}`}
                        >
                          <Clock3 size={15} aria-hidden="true" />
                        </InboxIconButton>
                      ) : null}
                      {read && context.remove ? (
                        <InboxIconButton
                          label={t("dashboard.calendar.removeReminder")}
                          busy={busy === `remove:${notification.id}`}
                          onClick={() => run(`remove:${notification.id}`, () => context.remove?.(notification.id))}
                          testId={`calendar-notification-dismiss-${notification.id}`}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </InboxIconButton>
                      ) : null}
                    </>
                  }
                />
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
