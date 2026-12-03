"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";

import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { Select } from "@/components/ui/FieldControls";
import { apiGet, apiPost, isApiRequestError } from "@/lib/api";
import { notifyDatabaseChanged } from "@/lib/databases/realtime";
import { MEMORY_CALENDAR_COLOR_HEX, type MemoryCalendarDraft, type MemoryCalendarItem } from "@/lib/memory-calendar";
import {
  DATABASE_ITEM_PREFIX,
  databaseItemRef,
  dateOnDay,
  draftDate,
  useCalendarDatabases,
  type CalendarListedPage,
  type DatabaseItemRef,
} from "@/lib/mrnote-workspace/calendar/database-sources";
import { TASK_DATES_CALENDAR } from "@/lib/mrnote-workspace/calendar/subscriptions";

import type { CalendarPeekMode } from "./CalendarRecordPeek";
import { DatabaseCalendars, readOnlyReasonKey } from "./DatabaseCalendars";
import type { UnscheduledRow } from "./UnscheduledPanel";
import styles from "./DatabaseCalendars.module.css";

const CalendarRecordPeek = dynamic(() => import("./CalendarRecordPeek"), { ssr: false });
const UnscheduledPanel = dynamic(() => import("./UnscheduledPanel"), { ssr: false });
const DatabasePagesPanel = dynamic(() => import("./DatabasePagesPanel"), { ssr: false });
const K = "mrnoteWorkspace.calendar.databases";

export interface CalendarDatabaseBridge {
  readonly items: readonly MemoryCalendarItem[];
  /** The task dates calendar's items less the rows a database calendar already shows. */
  readonly withoutShownRows: (items: readonly MemoryCalendarItem[]) => readonly MemoryCalendarItem[];
  readonly sidebar: ReactNode;
  readonly onOpenItem: (item: MemoryCalendarItem) => boolean;
  readonly composerExtra: ReactNode;
  /** A save the databases take (an event of theirs, or a new one made in one): true when it was theirs. */
  readonly save: (draft: MemoryCalendarDraft, existing: MemoryCalendarItem | null) => Promise<boolean>;
  readonly overlay: ReactNode;
  /** An opened row's side peek, for the calendar inspector's place (MemoryCalendar `hostInspector`); null when none. */
  readonly inspector: ReactNode;
  /** The calendar opened its own inspector: the row's peek is put away. */
  readonly dismissInspector: () => void;
  /** A database row deleted from the calendar: Undo, in the calendar's own undo notice (MemoryCalendar `hostUndo`). */
  readonly undo: { readonly key: string; readonly text: string; readonly onUndo: () => void } | null;
  readonly loaded: boolean;
}

/** What a copy of a row does not take: what the database computes or keeps itself. */
const NOT_COPIED = new Set(["rollup", "formula", "ai", "created_time", "last_edited_time", "created_by", "last_edited_by", "unique_id", "button"]);
const UNDO_FOR_MS = 9000;

/** Puts a new event's calendar back to the default one each time the composer opens for a new event. */
function StartIn({ target, onStart }: { readonly target: string; readonly onStart: (id: string) => void }) {
  useEffect(() => { onStart(target); }, [onStart, target]);
  return null;
}

export function useCalendarDatabaseBridge(options: { rangeStart: string; rangeEnd: string; enabled: boolean; timeZone: string }): CalendarDatabaseBridge {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const state = useCalendarDatabases(options);
  const [peek, setPeek] = useState<DatabaseItemRef | null>(null);
  
  const [list, setList] = useState<string | null>(null);
  const [peekMode, setPeekMode] = useState<CalendarPeekMode>("side_peek");
  const [target, setTarget] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const say = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);
  useEffect(() => () => { if (toastTimer.current !== null) window.clearTimeout(toastTimer.current); }, []);

  const sourceOf = useCallback((databaseId: string) => state.sources.find((item) => item.database_id === databaseId), [state.sources]);
  const writableTargets = useMemo(() => state.sources.filter((item) => item.available && item.visible && item.writable), [state.sources]);
  const targetSource = writableTargets.find((item) => item.database_id === target);
  
  const defaultTarget = writableTargets.find((item) => item.default)?.database_id ?? "";

  // an event of a database that may only be read: a press that starts to drag it is told why it does not move
  useEffect(() => {
    if (!options.enabled) return;
    let from: { x: number; y: number; id: string } | null = null;
    const idOf = (node: EventTarget | null) => {
      const element = (node as HTMLElement | null)?.closest?.<HTMLElement>(`[data-item-id^="${DATABASE_ITEM_PREFIX}"], [data-calendar-database-item]`);
      return element ? (element.dataset.itemId ?? element.dataset.calendarDatabaseItem ?? null) : null;
    };
    const down = (event: PointerEvent) => { const id = idOf(event.target); from = id ? { x: event.clientX, y: event.clientY, id } : null; };
    const move = (event: PointerEvent) => {
      if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) return;
      const ref = databaseItemRef({ id: from.id }); from = null;
      const source = ref ? sourceOf(ref.databaseId) : undefined;
      if (source && !source.writable) say(t(`${K}.cannotMove`, { name: source.title, reason: t(readOnlyReasonKey(source)) }));
    };
    const up = () => { from = null; };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", up, true); };
  }, [options.enabled, say, sourceOf, t]);

  const shownRows = useMemo(() => {
    const keys = new Set<string>();
    for (const item of state.items) {
      const ref = databaseItemRef(item); const page = ref ? sourceOf(ref.databaseId)?.page_id : undefined;
      if (ref && page) keys.add(`/${page}#row:${ref.recordId}`);
    }
    return keys;
  }, [sourceOf, state.items]);
  const withoutShownRows = useCallback((items: readonly MemoryCalendarItem[]) => (shownRows.size === 0 ? items
    : items.filter((item) => item.subscriptionId !== TASK_DATES_CALENDAR || ![...shownRows].some((key) => item.sourceId.endsWith(key)))), [shownRows]);

  const onOpenItem = useCallback((item: MemoryCalendarItem) => {
    const ref = databaseItemRef(item);
    // another event opened in the calendar's own inspector: the row's peek gives it the place
    if (!ref) { setPeek(null); setList(null); return false; }
    setPeek(ref); setPeekMode("side_peek");
    return true;
  }, []);

  
  const [unscheduled, setUnscheduled] = useState<readonly UnscheduledRow[]>([]);
  const readUnscheduled = useCallback(async () => {
    try {
      const got = await apiGet<{ items?: UnscheduledRow[] }>("/api/v1/mrnote-workspace/calendar-databases/unscheduled");
      setUnscheduled(Array.isArray(got?.items) ? got.items : []);
    } catch { /* kept as it was; read again with the next events */ }
  }, []);
  useEffect(() => { if (options.enabled && state.loaded) void readUnscheduled(); }, [options.enabled, state.loaded, state.items, readUnscheduled]);
  const dateRow = useCallback(async (row: UnscheduledRow, day: string) => {
    setUnscheduled((current) => current.filter((item) => item !== row));
    try {
      await state.writeDate({ databaseId: row.database_id, recordId: row.record_id }, { start: day });
      say(t(`${K}.scheduled`, { name: row.title || t("db.untitled"), date: new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(new Date(`${day}T00:00:00`)) }));
    } catch {
      say(t(`${K}.saveFailed`));
      void readUnscheduled();
    }
  }, [locale, readUnscheduled, say, state, t]);

  
  const [undo, setUndo] = useState<CalendarDatabaseBridge["undo"]>(null);
  const undoTimer = useRef<number | null>(null);
  useEffect(() => () => { if (undoTimer.current !== null) window.clearTimeout(undoTimer.current); }, []);
  const rowOf = useCallback(async (ref: DatabaseItemRef) => {
    const [database, found] = await Promise.all([
      apiGet<{ schema?: { properties?: { id: string; type: string }[] } }>(`/api/v1/databases/${encodeURIComponent(ref.databaseId)}`),
      apiPost<{ records?: { id: string; values: Record<string, unknown> }[] }>(`/api/v1/databases/${encodeURIComponent(ref.databaseId)}/query`, { filter: { record_ids: [ref.recordId] }, limit: 1 }),
    ]);
    const record = found.records?.[0];
    if (!record) return null;
    const copied = new Set((database.schema?.properties ?? []).filter((property) => !NOT_COPIED.has(property.type)).map((property) => property.id));
    const values = Object.fromEntries(Object.entries(record.values ?? {}).filter(([id, value]) => copied.has(id) && value !== null && value !== undefined));
    return { title: String(record.values?.title ?? ""), values };
  }, []);
  const canChange = useCallback((ref: DatabaseItemRef) => {
    const source = sourceOf(ref.databaseId);
    if (source?.can_edit) return source;
    if (source) say(t(`${K}.cannotChange`, { name: source.title, reason: t(readOnlyReasonKey({ read_only_reason: "no_edit_right" })) }));
    return null;
  }, [say, sourceOf, t]);
  const deleteRow = useCallback(async (ref: DatabaseItemRef) => {
    const source = canChange(ref);
    if (!source) return;
    const batch = `/api/v1/databases/${encodeURIComponent(ref.databaseId)}/records/batch`;
    try {
      const row = await rowOf(ref);
      await apiPost(batch, { delete: [ref.recordId] });
      setPeek((held) => (held && held.databaseId === ref.databaseId && held.recordId === ref.recordId ? null : held));
      notifyDatabaseChanged(ref.databaseId);
      const key = `${ref.databaseId}:${ref.recordId}:${Date.now()}`;
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo((held) => (held?.key === key ? null : held)), UNDO_FOR_MS);
      setUndo({
        key, text: t(`${K}.deleted`, { name: row?.title || t("db.untitled") }),
        onUndo: () => {
          setUndo(null);
          // the row comes back as it was: a database page's record, a workbook table's row from its tombstone (its
          // identity, cells and place -- and with them the relations naming it, its discussion, its page, its reminders)
          void apiPost(batch, { restore: [ref.recordId] }).then(() => notifyDatabaseChanged(ref.databaseId), () => say(t(`${K}.saveFailed`)));
        },
      });
    } catch {
      say(t(`${K}.saveFailed`));
    }
  }, [canChange, rowOf, say, t]);
  const duplicateRow = useCallback(async (ref: DatabaseItemRef) => {
    const source = canChange(ref);
    if (!source) return;
    try {
      const row = await rowOf(ref);
      if (!row) return;
      await apiPost(`/api/v1/databases/${encodeURIComponent(ref.databaseId)}/records/batch`, { create: [{ values: row.values }] });
      notifyDatabaseChanged(ref.databaseId);
      say(t(`${K}.duplicated`, { name: row.title || t("db.untitled") }));
    } catch {
      say(t(`${K}.saveFailed`));
    }
  }, [canChange, rowOf, say, t]);
  
  // can come back); one operation with one Undo
  const moveRow = useCallback(async (ref: DatabaseItemRef, targetId: string) => {
    const source = canChange(ref);
    const target = sourceOf(targetId);
    if (!source || !target?.writable || !target.property || targetId === ref.databaseId) return;
    const batchOf = (id: string) => `/api/v1/databases/${encodeURIComponent(id)}/records/batch`;
    try {
      const row = await rowOf(ref);
      if (!row) return;
      const held = source.property ? row.values[source.property.id] : undefined;
      const item = state.items.find((event) => databaseItemRef(event)?.recordId === ref.recordId);
      const date = held && typeof held === "object" && "start" in (held as object) ? held
        : item ? { start: item.date } : null;  // a computed date (formula, system time): its day
      const made = await apiPost<{ created?: { id: string }[] }>(batchOf(targetId), { create: [{ values: { title: row.title, ...(date ? { [target.property.id]: date } : {}) } }] });
      await apiPost(batchOf(ref.databaseId), { delete: [ref.recordId] });
      setPeek((current) => (current && current.recordId === ref.recordId ? null : current));
      notifyDatabaseChanged(ref.databaseId); notifyDatabaseChanged(targetId);
      const createdId = made.created?.[0]?.id;
      const key = `move:${ref.recordId}:${Date.now()}`;
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo((current) => (current?.key === key ? null : current)), UNDO_FOR_MS);
      setUndo({
        key, text: t(`${K}.moved`, { name: row.title || t("db.untitled"), target: target.title }),
        onUndo: () => {
          setUndo(null);
          void Promise.all([
            createdId ? apiPost(batchOf(targetId), { delete: [createdId] }) : Promise.resolve(),
            apiPost(batchOf(ref.databaseId), { restore: [ref.recordId] }),
          ]).then(() => { notifyDatabaseChanged(ref.databaseId); notifyDatabaseChanged(targetId); }, () => say(t(`${K}.saveFailed`)));
        },
      });
    } catch {
      say(t(`${K}.saveFailed`));
    }
  }, [canChange, rowOf, say, sourceOf, state.items, t]);
  
  // archived and restorable): its discussion, its page, the rows linking to it -- said before the move, when it has any
  const [askMove, setAskMove] = useState<{ ref: DatabaseItemRef; targetId: string; name: string; target: string } | null>(null);
  const confirmMove = useCallback(async (ref: DatabaseItemRef, targetId: string) => {
    try {
      const kept = await apiGet<{ comments?: number; page?: boolean; related?: number }>(
        `/api/v1/databases/${encodeURIComponent(ref.databaseId)}/records/${encodeURIComponent(ref.recordId)}/kept`);
      if ((kept.comments ?? 0) > 0 || kept.page || (kept.related ?? 0) > 0) {
        const item = state.items.find((event) => databaseItemRef(event)?.recordId === ref.recordId);
        setAskMove({ ref, targetId, name: item?.title || t("db.untitled"), target: sourceOf(targetId)?.title ?? "" });
        return;
      }
    } catch { /* not known: the move says what it did in its notice, and Undo puts it back */ }
    void moveRow(ref, targetId);
  }, [moveRow, sourceOf, state.items, t]);
  const moveTargets = useMemo(() => writableTargets.map((item) => ({ id: item.database_id, title: item.title, color: MEMORY_CALENDAR_COLOR_HEX[item.color] })), [writableTargets]);

  // Delete (or Backspace) / ⌘D on a database event with the focus, or with its peek open and nothing being typed in
  const peekRef = useRef(peek);
  useEffect(() => { peekRef.current = peek; }, [peek]);
  useEffect(() => {
    if (!options.enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      const remove = (event.key === "Delete" || event.key === "Backspace") && !event.metaKey && !event.ctrlKey;
      const copy = (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "d";
      if (!remove && !copy) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable], .ProseMirror, [role=menu], [data-db-popover]")) return;
      const focused = target?.closest?.<HTMLElement>(`[data-item-id^="${DATABASE_ITEM_PREFIX}"]`);
      const ref = focused ? databaseItemRef({ id: focused.dataset.itemId ?? "" })
        : peekRef.current && (target === document.body || target?.closest?.("[data-testid=db-peek]")) ? peekRef.current : null;
      if (!ref) return;
      event.preventDefault();
      void (remove ? deleteRow(ref) : duplicateRow(ref));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [deleteRow, duplicateRow, options.enabled]);

  const live = useRef({ state, targetSource, sourceOf, say, t });
  live.current = { state, targetSource, sourceOf, say, t };
  // stable across renders (the calendar's save callback is kept by it): reads what is current when it is called
  const save = useCallback(async (draft: MemoryCalendarDraft, existing: MemoryCalendarItem | null) => {
    const { state, targetSource, sourceOf, say, t } = live.current;
    const ref = existing ? databaseItemRef(existing) : null;
    try {
      if (ref && existing) {
        // a drag, a resize or Undo of one: the row's date (and its title, when that was what changed)
        await state.writeDate(ref, draftDate(draft, state.hasEnd(existing.id)), draft.title !== existing.title ? draft.title : undefined);
        return true;
      }
      if (!existing && targetSource) {
        await state.createRow(targetSource.database_id, draft.title, draftDate(draft, true));
        say(t(`${K}.made`, { name: targetSource.title }));
        return true;
      }
    } catch (failure) {
      const source = ref ? sourceOf(ref.databaseId) : targetSource;
      say(isApiRequestError(failure) && failure.status === 403 && source ? t(`${K}.cannotMove`, { name: source.title, reason: t(readOnlyReasonKey(source)) }) : t(`${K}.saveFailed`));
      throw failure;
    }
    return false;
  }, []);

  const composerExtra = writableTargets.length ? (
    <label className={styles.target} data-testid="calendar-composer-target">
      <StartIn target={defaultTarget} onStart={setTarget} />
      <span>{t(`${K}.target`)}</span>
      <span className={styles.targetField}>
        <span className={styles.targetDot} style={{ background: targetSource ? MEMORY_CALENDAR_COLOR_HEX[targetSource.color] : "var(--console-accent-strong, #0d9488)" }} aria-hidden="true" />
        <Select value={target} onChange={(event) => setTarget(event.target.value)} data-testid="calendar-composer-target-select">
          <option value="">{t(`${K}.myCalendar`)}</option>
          {writableTargets.map((item) => <option key={item.database_id} value={item.database_id}>{t(`${K}.targetDatabase`, { name: item.title })}</option>)}
        </Select>
      </span>
    </label>
  ) : null;

  const closePeek = useCallback(() => setPeek(null), []);
  // the calendar opened its own inspector: the row's peek and the list give it the place
  const closeInspector = useCallback(() => { setPeek(null); setList(null); }, []);
  const listSource = list ? state.sources.find((item) => item.database_id === list && item.available) ?? null : null;
  const datePage = useCallback(async (databaseId: string, page: CalendarListedPage, day: string) => {
    try {
      await state.writeDate({ databaseId, recordId: page.record_id }, dateOnDay(page, day));
      say(t(`${K}.scheduled`, { name: page.title || t("db.untitled"), date: new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(new Date(`${day}T00:00:00`)) }));
    } catch {
      say(t(`${K}.saveFailed`));
    }
  }, [locale, say, state, t]);
  const newPage = useCallback(async (databaseId: string) => {
    try {
      const made = await apiPost<{ created?: { id: string }[] }>(`/api/v1/databases/${encodeURIComponent(databaseId)}/records/batch`, { create: [{ values: { title: "" } }] });
      notifyDatabaseChanged(databaseId);
      const id = made.created?.[0]?.id;
      if (id) { setPeek({ databaseId, recordId: id }); setPeekMode("side_peek"); }
    } catch {
      say(t(`${K}.saveFailed`));
    }
  }, [say, t]);
  const inspector = peek && peekMode === "side_peek"
    ? <CalendarRecordPeek key={`${peek.databaseId}:${peek.recordId}`} databaseId={peek.databaseId} recordId={peek.recordId} mode={peekMode} onMode={setPeekMode} onClose={closePeek}
      onDelete={() => void deleteRow(peek)} onDuplicate={() => void duplicateRow(peek)}
      moveTargets={moveTargets.filter((item) => item.id !== peek.databaseId)} onMove={(id) => void confirmMove(peek, id)} />
    : listSource
      ? <DatabasePagesPanel key={`list:${listSource.database_id}`} source={listSource} refreshKey={state.items} onClose={() => setList(null)}
          onOpen={(recordId) => { setPeek({ databaseId: listSource.database_id, recordId }); setPeekMode("side_peek"); }}
          onDate={(page, day) => datePage(listSource.database_id, page, day)}
          onNew={() => void newPage(listSource.database_id)} />
      : null;

  const overlay = (
    <>
      {peek && peekMode !== "side_peek" ? <CalendarRecordPeek key={`${peek.databaseId}:${peek.recordId}`} databaseId={peek.databaseId} recordId={peek.recordId} mode={peekMode} onMode={setPeekMode} onClose={closePeek}
        onDelete={() => void deleteRow(peek)} onDuplicate={() => void duplicateRow(peek)}
        moveTargets={moveTargets.filter((item) => item.id !== peek.databaseId)} onMove={(id) => void confirmMove(peek, id)} /> : null}
      {toast ? <div className={styles.toast} role="status" data-testid="calendar-database-toast">{toast}</div> : null}
      {askMove ? (
        <ConfirmDialog open title={t(`${K}.moveKeptTitle`, { name: askMove.name, target: askMove.target })}
          body={t(`${K}.moveKeptBody`, { target: askMove.target })} confirmLabel={t(`${K}.moveConfirm`)}
          onConfirm={() => { const held = askMove; setAskMove(null); void moveRow(held.ref, held.targetId); }}
          onCancel={() => setAskMove(null)} />
      ) : null}
    </>
  );

  return {
    items: state.items, withoutShownRows, onOpenItem, composerExtra, save, overlay, inspector, dismissInspector: closeInspector, undo, loaded: state.loaded,
    sidebar: options.enabled && state.loaded ? (
      <>
        <DatabaseCalendars sources={state.sources} listOpen={list}
          onOpenList={(id) => { setPeek(null); setList((held) => (held === id ? null : id)); }} />
        <UnscheduledPanel rows={unscheduled} sources={state.sources}
          onOpen={(row) => { setPeek({ databaseId: row.database_id, recordId: row.record_id }); setPeekMode("side_peek"); }}
          onDate={(row, day) => void dateRow(row, day)} />
      </>
    ) : null,
  };
}
