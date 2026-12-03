"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";

import { X as SheetClose } from "@/components/console/calendar/CalendarIcons";
import dbStyles from "@/components/databases/Database.module.css";
import { colorClass, optionColorStyle } from "@/components/databases/cells";
import { Database, Plus, SlidersHorizontal } from "@/components/office-ribbon/icons/houseIcons";
import { Select } from "@/components/ui/FieldControls";
import { InspectorSheet, inspectorSheetStyles as sheet, useInspectorSheetExit } from "@/components/ui/InspectorSheet";
import { MEMORY_CALENDAR_COLOR_HEX } from "@/lib/memory-calendar";
import {
  listPages,
  putSource,
  type CalendarDatabaseSource,
  type CalendarListDates,
  type CalendarListedPage,
} from "@/lib/mrnote-workspace/calendar/database-sources";

import styles from "./DatabasePagesPanel.module.css";
import { DayDragGhost, useDragOntoDay } from "./UnscheduledPanel";

const K = "mrnoteWorkspace.calendar.databases";
const DATES: readonly CalendarListDates[] = ["all", "dated", "undated"];
const DATE_LABEL: Record<CalendarListDates, string> = { all: "datesAll", dated: "datesDated", undated: "datesUndated" };

/** A listed page's date as the list shows it: the day (and the time when it has one), a range's end after a dash. */
export function listedDate(page: Pick<CalendarListedPage, "start" | "end">, locale: string): string {
  if (!page.start) return "";
  const at = (value: string) => {
    const timed = value.length > 10;
    const moment = new Date(timed ? value : `${value}T00:00:00`);
    if (Number.isNaN(moment.getTime())) return value;
    return new Intl.DateTimeFormat(locale, timed ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric" }).format(moment);
  };
  if (!page.end || page.end === page.start) return at(page.start);
  const sameDay = page.end.slice(0, 10) === page.start.slice(0, 10) && page.end.length > 10;
  const end = sameDay ? new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date(page.end)) : at(page.end);
  return `${at(page.start)} – ${end}`;
}

/** What each database's panel was showing (its filters), for this tab: a page opened from the list and closed again,
 * or the panel opened again, comes back to the list as it was left. */
const REMEMBERED = new Map<string, { dates: CalendarListDates; picked: { property: string | null; ids: readonly string[] }; filtersOpen: boolean }>();

export default function DatabasePagesPanel({ source, refreshKey, onClose, onOpen, onDate, onNew }: {
  source: CalendarDatabaseSource;
  /** Anything that may have changed the pages (the calendar's events read again): the list is read again. */
  refreshKey: unknown;
  onClose(): void;
  onOpen(recordId: string): void;
  /** Dated by a drop on a day; resolves when written (the list is then read again). */
  onDate(page: CalendarListedPage, day: string): Promise<void>;
  /** "+": a new page of the database, opened in its peek. */
  onNew?(): void;
}) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const exit = useInspectorSheetExit(onClose);
  const kept = REMEMBERED.get(source.database_id);
  const [dates, setDates] = useState<CalendarListDates>(kept?.dates ?? "all");
  const [picked, setPicked] = useState<{ property: string | null; ids: readonly string[] }>(kept?.picked ?? { property: null, ids: [] });
  const [filtersOpen, setFiltersOpen] = useState(kept?.filtersOpen ?? false);
  useEffect(() => { REMEMBERED.set(source.database_id, { dates, picked, filtersOpen }); }, [dates, filtersOpen, picked, source.database_id]);
  const [answer, setAnswer] = useState<{ items: CalendarListedPage[]; total: number; truncated: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const statusProperty = source.status_property ?? null;
  const color = MEMORY_CALENDAR_COLOR_HEX[source.color];
  // the statuses asked for are the current status property's (another property chosen: the filter starts again)
  const statuses = useMemo(() => (picked.property === (statusProperty?.id ?? null) ? picked.ids : []), [picked, statusProperty?.id]);
  const setStatuses = (next: (held: readonly string[]) => readonly string[]) => setPicked({ property: statusProperty?.id ?? null, ids: next(statuses) });

  const asked = useRef(0);
  const read = useCallback(async () => {
    const ticket = ++asked.current;
    try {
      const got = await listPages(source.database_id, { dates, statuses });
      if (ticket === asked.current) { setAnswer(got); setFailed(false); }
    } catch {
      if (ticket === asked.current) setFailed(true);
    }
  }, [dates, source.database_id, statuses]);
  useEffect(() => { void read(); }, [read, refreshKey, source.property?.id, source.view_id, statusProperty?.id]);

  // a page dated by a drop leaves an "undated" list at once (the server's list follows)
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());
  const { drag, press } = useDragOntoDay<CalendarListedPage>(
    (page) => onOpen(page.record_id),
    (page, day) => {
      if (dates === "undated") setMoved((held) => new Set(held).add(page.record_id));
      void onDate(page, day).finally(() => { setMoved(new Set()); void read(); });
    },
  );
  const shown = useMemo(() => (answer?.items ?? []).filter((page) => !moved.has(page.record_id)), [answer, moved]);
  const optionOf = (id: string | null) => (id ? statusProperty?.options.find((option) => option.id === id) ?? null : null);
  const filtered = dates !== "all" || statuses.length > 0;
  const canDate = Boolean(source.writable);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if ((event.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      exit.close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [exit]);

  const name = source.title || t(`${K}.untitled`);
  return (
    <div className={dbStyles.peekLayer} data-lab-db="" style={{ display: "contents" }}>
      <InspectorSheet floating closing={exit.closing} onExitComplete={exit.exited} className={styles.panel} data-testid="calendar-pages-panel"
        data-database-id={source.database_id} aria-label={t(`${K}.list.label`, { name })} style={{ "--item-accent": color } as CSSProperties}>
        <header className={sheet.header}>
          <div className={sheet.headerLead}>
            <span className={sheet.source}><Database width={17} height={17} aria-hidden /><span>{t(`${K}.menu.list`)}</span></span>
          </div>
          <div className={sheet.actions} role="toolbar" aria-label={t(`${K}.list.label`, { name })}>
            <button type="button" className={sheet.button} aria-pressed={filtersOpen || filtered} aria-expanded={filtersOpen} aria-controls="calendar-pages-filters"
              aria-label={t(`${K}.list.filters`)} title={t(`${K}.list.filters`)} data-testid="calendar-pages-filters-toggle" onClick={() => setFiltersOpen((open) => !open)}>
              <SlidersHorizontal aria-hidden />
            </button>
            {onNew && source.can_edit ? (
              <button type="button" className={sheet.button} aria-label={t(`${K}.list.new`)} title={t(`${K}.list.new`)} data-testid="calendar-pages-new" onClick={onNew}><Plus aria-hidden /></button>
            ) : null}
            <button type="button" className={sheet.button} aria-label={t(`${K}.list.close`)} title={t(`${K}.list.close`)} data-testid="calendar-pages-close" onClick={exit.close}>
              <SheetClose appearance="symbol" size={18} aria-hidden />
            </button>
          </div>
        </header>
        <div className={sheet.body} data-testid="calendar-pages-scroll">
          <span className={sheet.accent} aria-hidden />
          <h2 className={`${sheet.title} ${styles.name}`} data-testid="calendar-pages-title">{name}{source.view ? <small> · {source.view.name}</small> : null}</h2>

          <div id="calendar-pages-filters" className={styles.filters} data-open={filtersOpen ? "true" : "false"} aria-hidden={!filtersOpen} inert={!filtersOpen}
            data-testid="calendar-pages-filters">
            <div className={styles.filtersInner}>
              <div className={sheet.sectionTitle}>{t(`${K}.list.dates`)}</div>
              <div className={styles.segments} role="radiogroup" aria-label={t(`${K}.list.dates`)}>
                {DATES.map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={dates === value} className={styles.segment} data-testid={`calendar-pages-dates-${value}`}
                    onClick={() => setDates(value)}>{t(`${K}.list.${DATE_LABEL[value]}`)}</button>
                ))}
              </div>
              {statusProperty && statusProperty.options.length > 0 ? (
                <>
                  <div className={sheet.sectionTitle}>{statusProperty.name || t(`${K}.list.status`)}</div>
                  <div className={styles.chips} role="group" aria-label={statusProperty.name || t(`${K}.list.status`)}>
                    {statusProperty.options.map((option) => {
                      const on = statuses.includes(option.id);
                      return (
                        <button key={option.id} type="button" aria-pressed={on} className={`${styles.chip} ${colorClass(option.color)}`} style={optionColorStyle(option.color)}
                          data-testid="calendar-pages-status" data-option-id={option.id}
                          onClick={() => setStatuses((held) => (on ? held.filter((id) => id !== option.id) : [...held, option.id]))}>
                          <i aria-hidden /><span>{option.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}
              {source.properties.length > 1 || (source.status_properties?.length ?? 0) > 1 ? (
                <div className={styles.primary}>
                  {source.properties.length > 1 ? (
                    <label className={styles.field}>
                      <span>{t(`${K}.menu.property`)}</span>
                      <Select value={source.property?.id ?? ""} data-testid="calendar-pages-date-property"
                        onChange={(event) => void putSource(source.database_id, { property_id: event.target.value }).catch(() => setFailed(true))}>
                        {source.properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
                      </Select>
                    </label>
                  ) : null}
                  {(source.status_properties?.length ?? 0) > 1 ? (
                    <label className={styles.field}>
                      <span>{t(`${K}.list.statusProperty`)}</span>
                      <Select value={statusProperty?.id ?? ""} data-testid="calendar-pages-status-property"
                        onChange={(event) => void putSource(source.database_id, { status_property_id: event.target.value }).catch(() => setFailed(true))}>
                        {(source.status_properties ?? []).map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
                      </Select>
                    </label>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className={sheet.sectionTitle} data-testid="calendar-pages-count">
            {answer ? (answer.truncated ? t(`${K}.list.more`, { count: answer.items.length }) : t(`${K}.list.count`, { count: answer.total })) : " "}
          </div>
          {failed ? <p className={styles.empty} role="alert">{t(`${K}.error`)}</p> : null}
          {answer && shown.length === 0 && !failed ? <p className={styles.empty} data-testid="calendar-pages-empty">{t(`${K}.list.empty`)}</p> : null}
          {shown.length > 0 ? (
            <ul className={styles.rows} data-testid="calendar-pages-list">
              {shown.map((page, index) => {
                const option = optionOf(page.status);
                const when = listedDate(page, locale);
                return (
                  <li key={page.record_id} className={styles.rowItem} style={{ animationDelay: `${Math.min(index, 12) * 18}ms` }}>
                    <button type="button" className={styles.row} data-testid="calendar-pages-row" data-record-id={page.record_id} data-dated={page.start ? "true" : "false"}
                      data-dragging={drag?.row.record_id === page.record_id || undefined}
                      title={canDate ? t(`${K}.dragToDay`) : undefined}
                      onPointerDown={canDate ? press(page) : undefined}
                      onClick={canDate ? undefined : () => onOpen(page.record_id)}
                      onKeyDown={(event) => { if (canDate && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onOpen(page.record_id); } }}>
                      <span className={styles.rowTitle}>{page.title || t("db.untitled")}</span>
                      <span className={styles.rowMeta}>
                        <span className={page.start ? styles.rowDate : styles.rowNoDate} data-testid="calendar-pages-row-date">{when || t(`${K}.list.noDate`)}</span>
                        {option ? (
                          <span className={`${styles.pill} ${colorClass(option.color)}`} style={optionColorStyle(option.color)} data-testid="calendar-pages-row-status"><i aria-hidden />{option.name}</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </InspectorSheet>
      {drag ? <DayDragGhost x={drag.x} y={drag.y} title={drag.row.title || t("db.untitled")} day={drag.day} color={color} testId="calendar-pages-ghost" /> : null}
    </div>
  );
}
