"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import dbStyles from "@/components/databases/Database.module.css";
import UnscheduledDrawer from "@/components/databases/UnscheduledDrawer";
import { MEMORY_CALENDAR_COLOR_HEX } from "@/lib/memory-calendar";
import type { CalendarDatabaseSource } from "@/lib/mrnote-workspace/calendar/database-sources";

import styles from "./DatabaseCalendars.module.css";

export interface UnscheduledRow {
  readonly database_id: string;
  readonly record_id: string;
  readonly title: string;
}

const DAY_CELLS = "[data-calendar-date], [data-all-day-date], [data-year-calendar-date], [data-time-header-date]";

/** The day under the pointer in the calendar (its cell, to be marked), or null. */
export function calendarDayAt(x: number, y: number): { cell: HTMLElement; day: string } | null {
  const dayOf = (cell: HTMLElement) => cell.dataset.calendarDate ?? cell.dataset.allDayDate ?? cell.dataset.yearCalendarDate ?? cell.dataset.timeHeaderDate ?? "";
  for (const node of document.elementsFromPoint(x, y) as HTMLElement[]) {
    const cell = node.closest?.<HTMLElement>(DAY_CELLS);
    if (cell && /^\d{4}-\d{2}-\d{2}/.test(dayOf(cell))) return { cell, day: dayOf(cell).slice(0, 10) };
  }
  // a time column of the week or day view: the day whose header stands above the pointer, inside the calendar
  const surface = document.querySelector<HTMLElement>("[data-memory-calendar-surface]")?.getBoundingClientRect();
  if (!surface || x < surface.left || x > surface.right || y < surface.top || y > surface.bottom) return null;
  for (const head of document.querySelectorAll<HTMLElement>("[data-time-header-date]")) {
    const box = head.getBoundingClientRect();
    if (x >= box.left && x < box.right && y > box.bottom && /^\d{4}-\d{2}-\d{2}/.test(dayOf(head))) return { cell: head, day: dayOf(head).slice(0, 10) };
  }
  return null;
}

/**
 * A row pressed in a list beside the calendar: a click opens it, a drag of 5 px or more carries it (its ghost under
 * the pointer, the day under it marked) and a release over a day dates it that day; Esc or a release elsewhere does
 */
export function useDragOntoDay<R>(onOpen: (row: R) => void, onDate: (row: R, day: string) => void) {
  const [drag, setDrag] = useState<{ row: R; x: number; y: number; day: string | null } | null>(null);
  const marked = useRef<HTMLElement | null>(null);
  const mark = (cell: HTMLElement | null) => {
    if (marked.current === cell) return;
    marked.current?.removeAttribute("data-db-drop-day");
    cell?.setAttribute("data-db-drop-day", "");
    marked.current = cell;
  };
  useEffect(() => () => mark(null), []);
  const live = useRef({ onOpen, onDate });
  useEffect(() => { live.current = { onOpen, onDate }; });

  const press = (row: R) => (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const from = { x: event.clientX, y: event.clientY };
    let moving = false;
    const move = (next: PointerEvent) => {
      if (!moving && Math.hypot(next.clientX - from.x, next.clientY - from.y) < 5) return;
      moving = true;
      const at = calendarDayAt(next.clientX, next.clientY);
      mark(at?.cell ?? null);
      setDrag({ row, x: next.clientX, y: next.clientY, day: at?.day ?? null });
    };
    const end = (next: PointerEvent, cancelled: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      const at = moving && !cancelled ? calendarDayAt(next.clientX, next.clientY) : null;
      mark(null); setDrag(null);
      if (at) live.current.onDate(row, at.day);
      else if (!moving && !cancelled) live.current.onOpen(row);
    };
    const up = (next: PointerEvent) => end(next, false);
    const cancel = (next: PointerEvent) => end(next, true);
    const key = (next: KeyboardEvent) => { if (next.key === "Escape") { next.preventDefault(); end(new PointerEvent("pointercancel"), true); } };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };
  return { drag, press };
}

/** The carried row under the pointer, with the day it would be dated. */
export function DayDragGhost({ x, y, title, day, color, testId }: { x: number; y: number; title: string; day: string | null; color?: string; testId: string }) {
  const locale = useLocale();
  return (
    <div className={`${dbStyles.dbTokens} ${styles.unscheduledGhost}`} style={{ left: x, top: y, borderInlineStartColor: color }} aria-hidden="true" data-testid={testId}>
      <span>{title}</span>
      {day ? <small>{new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(`${day}T00:00:00`))}</small> : null}
    </div>
  );
}

export default function UnscheduledPanel({ rows, sources, onOpen, onDate }: {
  rows: readonly UnscheduledRow[];
  sources: readonly CalendarDatabaseSource[];
  onOpen(row: UnscheduledRow): void;
  onDate(row: UnscheduledRow, day: string): void;
}) {
  const t = useTranslations("console-notebooks");
  const { drag, press } = useDragOntoDay<UnscheduledRow>(onOpen, onDate);
  const colorOf = (databaseId: string) => {
    const source = sources.find((item) => item.database_id === databaseId);
    return source ? MEMORY_CALENDAR_COLOR_HEX[source.color] : undefined;
  };

  if (rows.length === 0) return null;
  return (
    <div className={`${dbStyles.dbTokens} ${styles.unscheduled}`} data-testid="calendar-unscheduled">
      <UnscheduledDrawer label={t("db.calendar.unscheduled")} count={rows.length} empty={t("db.calendar.unscheduledEmpty")} className={styles.unscheduledDrawer} testId="calendar-unscheduled-drawer">
        {rows.map((row) => (
          <button key={`${row.database_id}:${row.record_id}`} type="button" className={dbStyles.event} data-testid="calendar-unscheduled-row" data-record-id={row.record_id}
            data-dragging={drag?.row === row || undefined} title={t(`mrnoteWorkspace.calendar.databases.dragToDay`)}
            style={{ borderInlineStartColor: colorOf(row.database_id) ?? "var(--db-accent)" }}
            onPointerDown={press(row)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(row); } }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{row.title || t("db.untitled")}</span>
          </button>
        ))}
      </UnscheduledDrawer>
      {drag ? <DayDragGhost x={drag.x} y={drag.y} title={drag.row.title || t("db.untitled")} day={drag.day} color={colorOf(drag.row.database_id)} testId="calendar-unscheduled-ghost" /> : null}
    </div>
  );
}
