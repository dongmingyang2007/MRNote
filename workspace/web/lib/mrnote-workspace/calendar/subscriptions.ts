/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { MEMORY_CALENDAR_COLORS, type MemoryCalendarColor, type MemoryCalendarItem } from "@/lib/memory-calendar";
import { useTranslations } from "next-intl";

export const SUBSCRIPTION_REFRESH_CHOICES = [15, 60, 360, 1440, 10080] as const;
export type SubscriptionRefreshMinutes = (typeof SUBSCRIPTION_REFRESH_CHOICES)[number];

export type SubscriptionFailure =
  | "unreachable"
  | "blocked_address"
  | "timeout"
  | "too_large"
  | "unauthorized"
  | "not_found"
  | "http_error"
  | "too_many_redirects"
  | "not_calendar"
  | "too_many_events";

export interface CalendarSubscription {
  readonly id: string;
  readonly url: string;
  readonly name: string;
  readonly custom_name: string;
  readonly feed_name: string;
  readonly color: MemoryCalendarColor;
  readonly visible: boolean;
  readonly refresh_minutes: number;
  readonly event_count: number;
  readonly last_success_at: string | null;
  readonly last_attempt_at: string | null;
  readonly last_error: SubscriptionFailure | null;
}

export interface SubscriptionEvent {
  readonly id: string;
  readonly subscription_id: string;
  readonly title: string;
  readonly description: string;
  readonly location: string;
  readonly meeting_url: string | null;
  readonly all_day: boolean;
  readonly start_at: string | null;
  readonly end_at: string | null;
  readonly start_date: string | null;
  readonly end_date: string | null;
  readonly timezone: string;
  readonly busy: boolean;
  readonly is_occurrence: boolean;
}

const BASE = "/api/v1/mrnote-workspace/calendar-subscriptions";

export async function listSubscriptions(): Promise<CalendarSubscription[]> {
  const answer = await apiGet<{ items?: CalendarSubscription[] }>(BASE);
  return Array.isArray(answer?.items) ? answer.items : [];
}

export async function listSubscriptionEvents(rangeStart: string, rangeEnd: string): Promise<SubscriptionEvent[]> {
  const params = new URLSearchParams({ range_start: rangeStart, range_end: rangeEnd });
  const answer = await apiGet<{ items?: SubscriptionEvent[] }>(`${BASE}/events?${params.toString()}`);
  return Array.isArray(answer?.items) ? answer.items : [];
}

export function subscribeToCalendar(input: { url: string; name?: string; color?: MemoryCalendarColor; refresh_minutes?: number }): Promise<CalendarSubscription> {
  return apiPost<CalendarSubscription>(BASE, input);
}

export function changeSubscription(
  id: string,
  patch: Partial<{ name: string; color: MemoryCalendarColor; visible: boolean; refresh_minutes: number }>,
): Promise<CalendarSubscription> {
  return apiPatch<CalendarSubscription>(`${BASE}/${encodeURIComponent(id)}`, patch);
}

export function refreshSubscription(id: string): Promise<CalendarSubscription> {
  return apiPost<CalendarSubscription>(`${BASE}/${encodeURIComponent(id)}/refresh`, {});
}

export async function unsubscribe(id: string): Promise<void> {
  await apiDelete(`${BASE}/${encodeURIComponent(id)}`);
}

/** A link the person typed, as the server will read it: for the preview before subscribing. */
export function looksLikeCalendarLink(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  const withScheme = /^webcals?:\/\//i.test(text) ? text.replace(/^webcals?:\/\//i, "https://") : /:\/\//.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname.includes(".")) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function colorOf(value: string): MemoryCalendarColor {
  return (MEMORY_CALENDAR_COLORS as readonly string[]).includes(value) ? (value as MemoryCalendarColor) : "blue";
}

/** One occurrence of a subscribed calendar as a calendar item: read-only, in its calendar's colour. */
export function subscriptionEventToItem(event: SubscriptionEvent, subscription: CalendarSubscription | undefined): MemoryCalendarItem {
  const startDate = event.start_date ?? (event.start_at ?? "").slice(0, 10);
  const endDate = event.end_date ?? (event.end_at ?? event.start_at ?? "").slice(0, 10);
  return {
    id: event.id,
    source: "plan",
    sourceId: event.id,
    subscriptionId: event.subscription_id,
    subscriptionName: subscription?.name ?? "",
    title: event.title,
    notes: event.description || undefined,
    date: startDate,
    endDate: endDate || startDate,
    startAt: event.all_day ? undefined : (event.start_at ?? undefined),
    endAt: event.all_day ? undefined : (event.end_at ?? undefined),
    allDay: event.all_day,
    status: Date.parse(event.end_at ?? (event.end_date ? `${event.end_date}T23:59:59` : "")) < Date.now() ? "completed" : "planned",
    color: colorOf(subscription?.color ?? "blue"),
    editable: false,
    eventTimezone: event.timezone,
    isOccurrence: event.is_occurrence,
    locationName: event.location || null,
    meetingUrl: event.meeting_url,
    busyStatus: event.busy ? "busy" : "free",
  };
}

 
export const TASK_DATES_CALENDAR = "mrnote-workspace:my-tasks";

export interface TaskDate {
  readonly address: string;
  readonly title: string;
  readonly due: { readonly start?: string; readonly end?: string } | null;
  readonly database_title?: string;
  readonly page_title?: string;
  readonly notebook_title?: string;
  readonly source: "database" | "document";
}

/** A task due in the range as a calendar item: all-day on its date (or at its time), shown by its own calendar. */
export function taskDateToItem(task: TaskDate, calendarName: string): MemoryCalendarItem | null {
  const start = task.due?.start ?? "";
  const startDate = start.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(startDate)) return null;
  const end = task.due?.end ?? "";
  const timed = start.length > 10;
  const where = [task.notebook_title, task.source === "database" ? task.database_title : task.page_title].filter(Boolean).join(" · ");
  return {
    id: `task:${task.address}`,
    source: "plan",
    sourceId: task.address,
    subscriptionId: TASK_DATES_CALENDAR,
    subscriptionName: calendarName,
    title: task.title,
    notes: where || undefined,
    date: startDate,
    endDate: (end || start).slice(0, 10) || startDate,
    startAt: timed ? start : undefined,
    endAt: timed ? (end.length > 10 ? end : start) : undefined,
    allDay: !timed,
    status: "planned",
    color: "teal",
    editable: false,
  };
}

function rangeInstants(rangeStart: string, rangeEnd: string): [string, string] {
  // the calendar's range is in civil dates of the display zone: two days either side cover every zone
  const start = new Date(`${rangeStart}T00:00:00Z`).getTime() - 2 * 86_400_000;
  const end = new Date(`${rangeEnd}T23:59:59Z`).getTime() + 2 * 86_400_000;
  return [new Date(start).toISOString(), new Date(end).toISOString()];
}

export interface CalendarSubscriptionsState {
  readonly subscriptions: readonly CalendarSubscription[];
  /** The shown calendars' events, as calendar items. */
  readonly items: readonly MemoryCalendarItem[];
  readonly loaded: boolean;
  readonly refreshing: ReadonlySet<string>;
  readonly subscribe: (input: { url: string; name?: string; color?: MemoryCalendarColor; refresh_minutes?: number }) => Promise<CalendarSubscription>;
  readonly change: (id: string, patch: Partial<{ name: string; color: MemoryCalendarColor; visible: boolean; refresh_minutes: number }>) => Promise<void>;
  readonly refresh: (id: string) => Promise<void>;
  readonly remove: (id: string) => Promise<void>;
}

/** The person's subscribed calendars and their events in [rangeStart, rangeEnd] (civil dates). */
export function useCalendarSubscriptions(options: { rangeStart: string; rangeEnd: string; enabled: boolean }): CalendarSubscriptionsState {
  const { rangeStart, rangeEnd, enabled } = options;
  const [subscriptions, setSubscriptions] = useState<CalendarSubscription[]>([]);
  const [events, setEvents] = useState<SubscriptionEvent[]>([]);
  const [tasks, setTasks] = useState<TaskDate[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState<ReadonlySet<string>>(() => new Set());
  const eventsRequest = useRef(0);

  const loadEvents = useCallback(async () => {
    if (!enabled) return;
    const id = ++eventsRequest.current;
    const [start, end] = rangeInstants(rangeStart, rangeEnd);
    // the tables' dates of the reader's tasks (every workspace; item 20), beside the subscribed calendars
    void apiGet<{ items?: TaskDate[] }>(`/api/v1/mrnote-workspace/my-tasks?scope=all&due_from=${rangeStart}&due_to=${rangeEnd}`)
      .then((answer) => { if (id === eventsRequest.current) setTasks(Array.isArray(answer?.items) ? answer.items : []); })
      .catch(() => undefined);
    try {
      const next = await listSubscriptionEvents(start, end);
      if (id === eventsRequest.current) setEvents(next);
    } catch {
      // the last answer stays drawn
    }
  }, [enabled, rangeEnd, rangeStart]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    listSubscriptions()
      .then((items) => live && (setSubscriptions(items), setLoaded(true)))
      .catch(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [enabled]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  // the server refreshes each feed on its interval: the open calendar reads again every five minutes and
  // when the window comes back to the front
  useEffect(() => {
    if (!enabled) return;
    const again = () => {
      if (document.visibilityState !== "visible") return;
      void listSubscriptions().then(setSubscriptions).catch(() => undefined);
      void loadEvents();
    };
    const timer = window.setInterval(again, 5 * 60_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [enabled, loadEvents]);

  const replace = useCallback((next: CalendarSubscription) => {
    setSubscriptions((current) => current.map((item) => (item.id === next.id ? next : item)));
  }, []);

  const subscribe = useCallback<CalendarSubscriptionsState["subscribe"]>(
    async (input) => {
      const made = await subscribeToCalendar(input);
      setSubscriptions((current) => [...current.filter((item) => item.id !== made.id), made]);
      await loadEvents();
      return made;
    },
    [loadEvents],
  );

  const change = useCallback<CalendarSubscriptionsState["change"]>(
    async (id, patch) => {
      const before = subscriptions.find((item) => item.id === id);
      if (before) replace({ ...before, ...patch, name: patch.name !== undefined ? patch.name || before.feed_name || before.name : before.name });
      try {
        replace(await changeSubscription(id, patch));
      } catch (error) {
        if (before) replace(before);
        throw error;
      }
    },
    [replace, subscriptions],
  );

  const refresh = useCallback<CalendarSubscriptionsState["refresh"]>(
    async (id) => {
      setRefreshing((current) => new Set(current).add(id));
      try {
        replace(await refreshSubscription(id));
        await loadEvents();
      } finally {
        setRefreshing((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }
    },
    [loadEvents, replace],
  );

  const remove = useCallback<CalendarSubscriptionsState["remove"]>(async (id) => {
    await unsubscribe(id);
    setSubscriptions((current) => current.filter((item) => item.id !== id));
    setEvents((current) => current.filter((event) => event.subscription_id !== id));
  }, []);

  const t = useTranslations("console-notebooks");
  const tasksName = t("mrnoteWorkspace.workspace.home.myTasks");
  const items = useMemo(() => {
    const byId = new Map(subscriptions.map((item) => [item.id, item]));
    return [
      ...events
        .filter((event) => byId.get(event.subscription_id)?.visible)
        .map((event) => subscriptionEventToItem(event, byId.get(event.subscription_id))),
      ...tasks.map((task) => taskDateToItem(task, tasksName)).filter((item): item is MemoryCalendarItem => item !== null),
    ];
  }, [events, subscriptions, tasks, tasksName]);

  return { subscriptions, items, loaded, refreshing, subscribe, change, refresh, remove };
}
