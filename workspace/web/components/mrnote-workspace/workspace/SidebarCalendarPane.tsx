
"use client";

/**
 * The sidebar's Calendar tab above its Upcoming list: the calendar's own small
 * month (a dot under a day with something on it; a day opens the calendar
 * there) and its calendar list (the calendars, then the usage layer), as
 * components (CalendarMiniMonth, CalendarSourceToggle); the list is the same
 * choice the calendar keeps, said both ways while both are open.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { CalendarMiniMonth } from "@/components/console/calendar/CalendarMiniMonth";
import { CalendarSourceToggle } from "@/components/console/calendar/CalendarSourceToggle";
import { ChevronLeft, ChevronRight } from "@/components/console/calendar/CalendarIcons";
import { FIRST_CLASS_CALENDAR_REFRESH_EVENT } from "@/hooks/useFirstClassCalendar";
import { listFirstClassCalendarEvents } from "@/lib/calendar-api";
import {
  announceCalendarSources,
  CALENDAR_SOURCE_FILTERS,
  CALENDAR_SOURCES_EVENT,
  DEFAULT_CALENDAR_SOURCES,
  readStoredCalendarSources,
  requestCalendarDate,
  storeCalendarSources,
} from "@/lib/calendar/calendar-sources";
import { getDeviceCalendarTimezone } from "@/lib/calendar/device-timezone";
import { useCalendarDisplayPreferences } from "@/lib/calendar-preferences";
import { buildCalendarMonth, shiftCalendarDate, type MemoryCalendarSource } from "@/lib/memory-calendar";

import styles from "./SidebarCalendarPane.module.css";

function localDate(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${value.getFullYear()}-${month}-${day}`;
}

function shiftMonth(date: string, months: number): string {
  const [year, month] = date.split("-").map(Number);
  const next = new Date(year, month - 1 + months, 1);
  return localDate(next);
}

/** The calendar's own sources in the URL win over the kept choice when it opens: a choice made here goes there too. */
function writeSourcesToUrl(sources: readonly MemoryCalendarSource[]): void {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("calendar_sources")) return;
  params.set("calendar_sources", [...sources].sort().join(","));
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
}

export function SidebarCalendarPane({ onOpenCalendar }: { readonly onOpenCalendar: () => void }) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const { weekStart } = useCalendarDisplayPreferences();
  const today = localDate(new Date());
  const [monthDate, setMonthDate] = useState(today);
  const [selectedDate, setSelectedDate] = useState(today);
  const [sources, setSources] = useState<readonly MemoryCalendarSource[]>(
    () => (typeof window === "undefined" ? null : readStoredCalendarSources()) ?? DEFAULT_CALENDAR_SOURCES,
  );
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());

  // the calendar's own changes to the list, and another tab's
  useEffect(() => {
    const onSources = (event: Event) => {
      const next = (event as CustomEvent<{ sources?: unknown }>).detail?.sources;
      if (!Array.isArray(next)) return;
      setSources(next.filter((source): source is MemoryCalendarSource => CALENDAR_SOURCE_FILTERS.includes(source as MemoryCalendarSource)));
    };
    window.addEventListener(CALENDAR_SOURCES_EVENT, onSources);
    return () => window.removeEventListener(CALENDAR_SOURCES_EVENT, onSources);
  }, []);

  // the month's days with a plan on them: one read of the six weeks drawn, again after a save in the calendar
  const range = useMemo(() => {
    const days = buildCalendarMonth(monthDate, today, weekStart);
    return { start: days[0]?.date ?? monthDate, end: days.at(-1)?.date ?? monthDate };
  }, [monthDate, today, weekStart]);
  const readMarks = useCallback(async () => {
    const zone = getDeviceCalendarTimezone();
    try {
      const events = await listFirstClassCalendarEvents({
        rangeStart: new Date(`${range.start}T00:00:00`).toISOString(),
        rangeEnd: new Date(`${shiftCalendarDate(range.end, 1)}T00:00:00`).toISOString(),
        displayTimezone: zone,
      });
      const days = new Set<string>();
      for (const event of events) {
        if (event.status === "cancelled") continue;
        if (event.all_day) {
          days.add(event.start_at.slice(0, 10));
          continue;
        }
        days.add(localDate(new Date(event.start_at)));
      }
      setMarked(days);
    } catch {
      // no dots: the month still works as a way into the calendar
    }
  }, [range.end, range.start]);
  useEffect(() => {
    void readMarks();
    const onRefresh = () => void readMarks();
    window.addEventListener(FIRST_CLASS_CALENDAR_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(FIRST_CLASS_CALENDAR_REFRESH_EVENT, onRefresh);
  }, [readMarks]);

  const chooseDate = (date: string) => {
    setSelectedDate(date);
    if (date.slice(0, 7) !== monthDate.slice(0, 7)) setMonthDate(date);
    // a calendar opening now reads the day from the address; one already open hears it
    try {
      const params = new URLSearchParams(window.location.search);
      params.set("calendar_date", date);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
    } catch {
      // the event below still moves an open calendar
    }
    onOpenCalendar();
    requestCalendarDate(date);
    window.setTimeout(() => requestCalendarDate(date), 400);
  };

  const toggle = (source: MemoryCalendarSource) => {
    const next = sources.includes(source) ? sources.filter((item) => item !== source) : [...sources, source];
    setSources(next);
    storeCalendarSources(next);
    writeSourcesToUrl(next);
    announceCalendarSources(next);
  };

  const monthLabel = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(new Date(`${monthDate.slice(0, 7)}-01T12:00:00`));
  return (
    <div className={styles.pane} data-testid="workspace-sidebar-calendar-pane">
      <div className={styles.monthHead}>
        <strong>{monthLabel}</strong>
        <button type="button" aria-label={t("dashboard.calendar.previous")} title={t("dashboard.calendar.previous")} onClick={() => setMonthDate((current) => shiftMonth(current, -1))}>
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <button type="button" aria-label={t("dashboard.calendar.next")} title={t("dashboard.calendar.next")} onClick={() => setMonthDate((current) => shiftMonth(current, 1))}>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      <CalendarMiniMonth
        className={styles.month}
        monthDate={monthDate}
        selectedDate={selectedDate}
        today={today}
        locale={locale}
        weekStart={weekStart}
        markedDates={marked}
        onChoose={chooseDate}
      />
      <div className={styles.list} data-testid="workspace-sidebar-calendar-list">
        <h3>{t("dashboard.calendar.sources")}</h3>
        {CALENDAR_SOURCE_FILTERS.filter((source) => source !== "activity").map((source) => (
          <CalendarSourceToggle key={source} source={source} active={sources.includes(source)} onToggle={toggle} />
        ))}
        <h3>{t("dashboard.calendar.layers")}</h3>
        <CalendarSourceToggle source="activity" active={sources.includes("activity")} onToggle={toggle} />
      </div>
    </div>
  );
}
