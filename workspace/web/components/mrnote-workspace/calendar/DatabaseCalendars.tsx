"use client";










/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { Loader2, Plus, SelectionCheck, X } from "@/components/console/calendar/CalendarIcons";
import calendarStyles from "@/components/console/calendar/MemoryCalendar.module.css";
import { PointerContextMenu, type PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import { SearchBox } from "@/components/ui/FieldControls";
import { List as ListGlyph, Lock, MoreHorizontal } from "@/components/office-ribbon/icons/houseIcons";
import { PageTypeArtwork } from "@/components/notebook/PageTypeArtwork";
import { isApiRequestError } from "@/lib/api";
import { MEMORY_CALENDAR_COLOR_HEX, type MemoryCalendarColor } from "@/lib/memory-calendar";
import {
  DATABASE_CALENDAR_COLORS,
  listCandidatePage,
  putSource,
  removeSource,
  type CalendarDatabaseCandidate,
  type CalendarDatabaseSource,
} from "@/lib/mrnote-workspace/calendar/database-sources";

import subscriptionStyles from "./SubscribedCalendars.module.css";
import styles from "./DatabaseCalendars.module.css";

const K = "mrnoteWorkspace.calendar.databases";

export function readOnlyReasonKey(source: Pick<CalendarDatabaseSource, "read_only_reason">): string {
  return `${K}.readOnly.${source.read_only_reason === "no_date" ? "noDate" : source.read_only_reason === "computed_date" ? "computed" : "noRight"}`;
}

export function DatabaseCalendars({ sources, onOpenList, listOpen }: {
  readonly sources: readonly CalendarDatabaseSource[];
   
  readonly onOpenList?: (databaseId: string) => void;
  readonly listOpen?: string | null;
}) {
  const t = useTranslations("console-notebooks");
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const say = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  }, []);
  useEffect(() => () => { if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current); }, []);
  const failed = () => say(t(`${K}.error`));

  const open = menu ? sources.find((item) => item.database_id === menu.id) : undefined;
  const entries: PointerContextMenuEntry[] = open
    ? [
        ...(onOpenList && open.available
          ? [{ id: "list", label: t(`${K}.menu.list`), testId: "calendar-database-list", icon: <ListGlyph size={16} aria-hidden />, onSelect: () => onOpenList(open.database_id) },
            { id: "sep-list", separator: true as const }]
          : []),
        ...(open.properties.length > 1
          ? [{
              id: "property", label: t(`${K}.menu.property`), detail: open.property?.name ?? "", testId: "calendar-database-property", onSelect: () => undefined,
              submenu: open.properties.map((property) => ({
                id: `property-${property.id}`, label: property.name, checked: open.property?.id === property.id,
                
                ...(property.type !== "date" ? { detail: t(`${K}.propertyReadOnly`) } : {}),
                onSelect: () => void putSource(open.database_id, { property_id: property.id }).catch(failed),
              })),
            }]
          : []),
        
        ...((open.views?.length ?? 0) > 0
          ? [{
              id: "view", label: t(`${K}.menu.view`), detail: open.view?.name ?? t(`${K}.menu.wholeDatabase`), testId: "calendar-database-view", onSelect: () => undefined,
              submenu: [
                { id: "view-all", label: t(`${K}.menu.wholeDatabase`), checked: !open.view_id, testId: "calendar-database-view-all",
                  onSelect: () => void putSource(open.database_id, { view_id: "" }).catch(failed) },
                ...(open.views ?? []).map((view) => ({
                  id: `view-${view.id}`, label: view.name || t(`${K}.untitled`), checked: open.view_id === view.id, testId: `calendar-database-view-${view.id}`,
                  ...(view.filtered ? { detail: t(`${K}.viewFiltered`) } : {}),
                  onSelect: () => void putSource(open.database_id, { view_id: view.id }).catch(failed),
                })),
              ],
            }]
          : []),
        {
          id: "color", label: t(`${K}.menu.color`), testId: "calendar-database-color", onSelect: () => undefined,
          submenu: DATABASE_CALENDAR_COLORS.map((color) => ({
            id: `color-${color}`, label: t(`dashboard.calendar.color.${color}`), checked: open.color === color,
            icon: <span className={subscriptionStyles.swatch} style={{ background: MEMORY_CALENDAR_COLOR_HEX[color as MemoryCalendarColor] }} aria-hidden="true" />,
            onSelect: () => void putSource(open.database_id, { color: color as MemoryCalendarColor }).catch(failed),
          })),
        },
        {
          id: "busy", label: t(`${K}.menu.busy`), checked: open.busy, testId: "calendar-database-busy",
          onSelect: () => void putSource(open.database_id, { busy: !open.busy }).catch(failed),
        },
        
        ...(open.writable
          ? [{
              id: "default", label: t(`${K}.menu.default`), checked: Boolean(open.default), testId: "calendar-database-default",
              onSelect: () => void putSource(open.database_id, { default: !open.default })
                .then(() => say(t(open.default ? `${K}.defaultOff` : `${K}.defaultOn`, { name: open.title })))
                .catch(failed),
            }]
          : []),
        { id: "sep", separator: true },
        { id: "remove", label: t(`${K}.menu.remove`), danger: true, testId: "calendar-database-remove", onSelect: () => void removeSource(open.database_id).catch(failed) },
      ]
    : [];

  return (
    <div className={`${calendarStyles.sourceSection} ${subscriptionStyles.section}`} data-touch-scale="none" data-testid="calendar-databases">
      <h2>{t(`${K}.section`)}</h2>
      {sources.map((source) => {
        const hex = MEMORY_CALENDAR_COLOR_HEX[source.color] ?? MEMORY_CALENDAR_COLOR_HEX.blue;
        const name = source.available ? source.title || t(`${K}.untitled`) : t(`${K}.unavailable`);
        return (
          <div key={source.database_id} className={subscriptionStyles.row} data-testid="calendar-database" data-database-id={source.database_id} data-visible={source.visible ? "true" : "false"}>
            <button
              type="button"
              data-calendar-semantic-target="44"
              className={`${calendarStyles.sourceToggle} ${source.visible ? calendarStyles.activeSource : ""} ${subscriptionStyles.toggle}`}
              aria-pressed={source.visible}
              disabled={!source.available}
              title={source.available ? `${name}${source.view ? ` · ${source.view.name}` : ""}${source.property ? ` · ${source.property.name}` : ""}${source.default ? ` · ${t(`${K}.defaultBadge`)}` : ""}` : t(`${K}.unavailableHint`)}
              data-testid="calendar-database-toggle"
              onClick={() => void putSource(source.database_id, { visible: !source.visible }).catch(failed)}
            >
              <span className={`${calendarStyles.sourceCheck} ${subscriptionStyles.check}`}
                style={source.visible ? { background: hex, borderColor: hex } : { borderColor: hex }} aria-hidden="true">
                {source.visible ? <SelectionCheck size={14} /> : null}
              </span>
              <span className={subscriptionStyles.name}>{name}{source.available && source.view ? <span className={styles.viewName} data-testid="calendar-database-view-name"> · {source.view.name}</span> : null}</span>
              <span className={subscriptionStyles.state}>
                {source.default && source.writable ? <span className={styles.defaultBadge} data-testid="calendar-database-default-badge">{t(`${K}.defaultBadge`)}</span> : null}
                {source.available && !source.writable ? <Lock size={13} className={styles.lock} aria-label={t(readOnlyReasonKey(source))} /> : null}
              </span>
            </button>
            {onOpenList && source.available ? (
              
              
              <button type="button" className={styles.nameHit} aria-label={t(`${K}.listOpen`, { name })} title={t(`${K}.listOpen`, { name })}
                aria-pressed={listOpen === source.database_id} data-testid="calendar-database-open-list" onClick={() => onOpenList(source.database_id)} />
            ) : null}
            <button type="button" className={subscriptionStyles.more} aria-label={t(`${K}.more`, { name })} aria-haspopup="menu" data-testid="calendar-database-more"
              onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setMenu({ id: source.database_id, x: box.left, y: box.bottom + 4 }); }}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button type="button" data-calendar-semantic-target="44" className={`${calendarStyles.sourceToggle} ${subscriptionStyles.add}`} data-testid="calendar-database-add" onClick={() => setAdding(true)}>
        <span className={subscriptionStyles.addIcon} aria-hidden="true"><Plus appearance="symbol" size={14} /></span>
        <span>{t(`${K}.add`)}</span>
      </button>
      {notice ? <p className={subscriptionStyles.notice} role="status">{notice}</p> : null}
      {menu && open ? (
        <PointerContextMenu x={menu.x} y={menu.y} label={t(`${K}.more`, { name: open.title })} heading={open.title} entries={entries} onClose={() => setMenu(null)} testId="calendar-database-menu" />
      ) : null}
      {adding ? <AddDatabaseDialog onClosed={() => setAdding(false)} onAdded={(title) => say(t(`${K}.added`, { name: title }))} /> : null}
    </div>
  );
}

function AddDatabaseDialog({ onClosed, onAdded }: { readonly onClosed: () => void; readonly onAdded: (title: string) => void }) {
  const t = useTranslations("console-notebooks");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CalendarDatabaseCandidate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const close = useCallback(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { onClosed(); return; }
    setClosing(true);
    window.setTimeout(onClosed, 180);
  }, [onClosed]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
    window.addEventListener("keydown", onKey, true);
    const focus = window.setTimeout(() => input.current?.focus(), 0);
    return () => { window.removeEventListener("keydown", onKey, true); window.clearTimeout(focus); };
  }, [close]);
  
  // the next when the list's end comes near; a new query starts again
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const pageRequest = useRef<AbortController | null>(null);
  const loadPage = useCallback((asked: string, cursor: string) => {
    pageRequest.current?.abort();
    const controller = new AbortController();
    pageRequest.current = controller;
    if (cursor) setMore(true);
    // the first page small, so the list is there at once; the rest a fuller page at a time as it is scrolled to
    listCandidatePage(asked, cursor, controller.signal, cursor ? 30 : 12)
      .then((page) => {
        if (controller.signal.aborted) return;
        setFound((now) => (cursor ? [...(now ?? []), ...page.items.filter((item) => !(now ?? []).some((had) => had.database_id === item.database_id))] : page.items));
        setNext(page.next);
      })
      .catch(() => { if (!controller.signal.aborted) { if (!cursor) setFound([]); setNext(null); } })
      .finally(() => { if (pageRequest.current === controller) setMore(false); });
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { setNext(null); loadPage(query.trim(), ""); }, query ? 160 : 0);
    return () => window.clearTimeout(timer);
  }, [query, loadPage]);
  useEffect(() => () => pageRequest.current?.abort(), []);
  const end = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    const node = end.current;
    if (!node || !next || more || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) loadPage(query.trim(), next); }, { rootMargin: "120px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [next, more, query, loadPage]);
  const add = async (item: CalendarDatabaseCandidate) => {
    if (busy) return;
    setBusy(item.database_id); setError(null);
    try {
      await putSource(item.database_id, { visible: true });
      onAdded(item.title);
      close();
    } catch (failure) {
      setBusy(null);
      setError(t(isApiRequestError(failure) && failure.code === "too_many_calendar_databases" ? `${K}.tooMany` : `${K}.error`));
    }
  };
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={calendarStyles.icsOverlay} data-state={closing ? "closing" : "open"} onPointerDown={(event) => { if (event.currentTarget === event.target) close(); }}>
      <section className={`${calendarStyles.icsDialog} ${subscriptionStyles.dialog}`} data-state={closing ? "closing" : "open"} data-testid="calendar-database-dialog"
        role="dialog" aria-modal="true" aria-labelledby="calendar-database-title">
        <header className={calendarStyles.icsDialogHeader}>
          <span className={calendarStyles.icsDialogIcon} aria-hidden="true"><PageTypeArtwork pageType="document" variant="database" className={styles.headArt} /></span>
          <div>
            <h2 id="calendar-database-title">{t(`${K}.dialogTitle`)}</h2>
            <p>{t(`${K}.dialogDescription`)}</p>
          </div>
          <button type="button" className={calendarStyles.icsCloseButton} aria-label={t("dashboard.calendar.close")} onClick={close}><X size={17} aria-hidden="true" /></button>
        </header>
        <div className={styles.body}>
          <SearchBox ref={input} value={query} onValueChange={setQuery} placeholder={t(`${K}.search`)} aria-label={t(`${K}.search`)} clearLabel={t(`${K}.clear`)}
            busy={found === null} data-testid="calendar-database-search" />
          <ul className={styles.list} aria-label={t(`${K}.dialogTitle`)}>
            {(found ?? []).map((item) => (
              <li key={item.database_id}>
                <button type="button" className={styles.item} disabled={item.added || busy !== null} data-testid="calendar-database-candidate" data-database-id={item.database_id}
                  onClick={() => void add(item)}>
                  { }
                  <PageTypeArtwork pageType={item.source_kind === "sheet.table" ? "spreadsheet" : "document"} variant={item.source_kind === "sheet.table" ? null : "database"} className={styles.art} />
                  <span className={styles.itemText}>
                    <b>{item.title || t(`${K}.untitled`)}</b>
                    <span>{[item.notebook_title, item.properties.map((property) => property.name).join(" · ")].filter(Boolean).join(" · ")}{item.can_edit ? "" : ` · ${t(`${K}.readOnly.noRight`)}`}</span>
                  </span>
                  {item.added ? <span className={styles.added}>{t(`${K}.alreadyAdded`)}</span> : busy === item.database_id ? <Loader2 size={15} className="is-spinning" aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
                </button>
              </li>
            ))}
            {found === null ? [0, 1, 2].map((index) => <li key={`skeleton-${index}`} className={styles.skeleton} aria-hidden="true" data-testid="calendar-database-skeleton" />) : null}
            {found !== null && found.length === 0 ? <li className={styles.empty} data-testid="calendar-database-none">{query ? t(`${K}.noMatch`) : t(`${K}.none`)}</li> : null}
            {next ? <li ref={end} className={styles.more} aria-hidden="true" data-testid="calendar-database-more-sentinel">{more ? <Loader2 size={15} className="is-spinning" /> : null}</li> : null}
          </ul>
          {error ? <p className={calendarStyles.icsError} role="alert">{error}</p> : null}
        </div>
      </section>
    </div>,
    document.body,
  );
}
