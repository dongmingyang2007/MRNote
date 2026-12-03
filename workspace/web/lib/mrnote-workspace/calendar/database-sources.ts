/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { DATABASE_CHANGED_EVENT, notifyDatabaseChanged } from "@/lib/databases/realtime";
import type { DateValue, PropertyValue } from "@/lib/databases/types";
import {
  calendarWallTimeCandidates,
  draftFromCalendarItem,
  shiftMemoryCalendarDraftSchedule,
  type CalendarScheduleChange,
  type MemoryCalendarColor,
  type MemoryCalendarDraft,
  type MemoryCalendarItem,
} from "@/lib/memory-calendar";
import { PAGE_REMOTE_SAVED_EVENT } from "@/lib/notebook-events";

const BASE = "/api/v1/mrnote-workspace/calendar-databases";
/** An event of a database: `dbrow:<database>:<row>` (the calendar's CSS marks these with the database glyph). */
export const DATABASE_ITEM_PREFIX = "dbrow:";
export const DATABASE_CALENDAR_PREFIX = "mrnote-workspace:database:";
export const DATABASE_CALENDAR_COLORS = ["blue", "violet", "emerald", "amber", "rose", "cyan", "orange", "indigo", "pink", "teal", "sage", "slate"] as const;

export interface CalendarDateProperty {
  readonly id: string;
  readonly name: string;
  /** `formula`: one whose result is a date (read only, as the times the system keeps). */
  readonly type: "date" | "created_time" | "last_edited_time" | "formula";
  readonly include_time: boolean;
  readonly remind: { readonly days_before: number; readonly at: string } | null;
}

export interface CalendarDatabaseSource {
  readonly database_id: string;
  readonly property_id: string | null;
  readonly color: MemoryCalendarColor;
  readonly visible: boolean;
  readonly busy: boolean;
   
  readonly default?: boolean;
  readonly available: boolean;
  readonly title: string;
  readonly notebook_id?: string;
  readonly page_id?: string;
  readonly source_kind?: string;
  readonly can_edit: boolean;
  readonly writable?: boolean;
  readonly read_only_reason?: "no_edit_right" | "no_date" | "computed_date" | null;
  readonly properties: readonly CalendarDateProperty[];
  readonly property: CalendarDateProperty | null;
  readonly truncated?: boolean;
   
  readonly view_id?: string | null;
  readonly view?: { readonly id: string; readonly name: string; readonly filtered: boolean } | null;
  readonly views?: readonly { readonly id: string; readonly name: string; readonly view_type: string; readonly filtered: boolean }[];
   
  readonly status_property_id?: string | null;
  readonly status_properties?: readonly { readonly id: string; readonly name: string; readonly type: "status" | "select" }[];
  readonly status_property?: CalendarStatusProperty | null;
}

export interface CalendarStatusProperty {
  readonly id: string;
  readonly name: string;
  readonly type: "status" | "select";
  readonly options: readonly { readonly id: string; readonly name: string; readonly color: string }[];
}

 
export interface CalendarListedPage {
  readonly record_id: string;
  readonly title: string;
  readonly start: string | null;
  readonly end: string | null;
  readonly status: string | null;
}

/** A listed page dropped on `day`: dated that day -- a time it had kept, a range moved whole (its length kept). */
export function dateOnDay(page: Pick<CalendarListedPage, "start" | "end">, day: string): { start: string; end?: string } {
  if (!page.start) return { start: day };
  const time = page.start.length > 10 ? page.start.slice(10) : "";
  if (!page.end) return { start: `${day}${time}` };
  const days = (value: string) => Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10))) / 86400000;
  const shifted = new Date((days(page.end) + days(day) - days(page.start)) * 86400000).toISOString().slice(0, 10);
  return { start: `${day}${time}`, end: `${shifted}${page.end.length > 10 ? page.end.slice(10) : ""}` };
}

export type CalendarListDates = "all" | "dated" | "undated";

/** One database calendar's pages for its list panel (in the database's order; its view's filter applied). */
export async function listPages(databaseId: string, filter: { dates: CalendarListDates; statuses: readonly string[] }): Promise<{
  items: CalendarListedPage[]; total: number; truncated: boolean; status_property: CalendarStatusProperty | null;
}> {
  const params = new URLSearchParams({ dates: filter.dates });
  for (const status of filter.statuses) params.append("status", status);
  const answer = await apiGet<{ items?: CalendarListedPage[]; total?: number; truncated?: boolean; status_property?: CalendarStatusProperty | null }>(
    `${BASE}/${encodeURIComponent(databaseId)}/pages?${params.toString()}`);
  return { items: Array.isArray(answer?.items) ? answer.items : [], total: answer?.total ?? 0, truncated: Boolean(answer?.truncated), status_property: answer?.status_property ?? null };
}

export interface CalendarDatabaseCandidate {
  readonly database_id: string;
  readonly title: string;
  readonly notebook_id: string;
  /** The notebook it is in (two databases of one name are told apart by it). */
  readonly notebook_title?: string;
  readonly page_id: string;
  /** "native" (a database page) or "sheet.table" (a workbook's table): the sidebar's own picture for each. */
  readonly source_kind?: string;
  readonly can_edit: boolean;
  readonly added: boolean;
  readonly properties: readonly CalendarDateProperty[];
}

export interface DatabaseEvent {
  readonly database_id: string;
  readonly record_id: string;
  readonly title: string;
  readonly start: string;
  readonly end: string | null;
}

/** `view_id`: "" for the whole database. */
export type SourcePatch = Partial<{ property_id: string; color: MemoryCalendarColor; visible: boolean; busy: boolean; default: boolean; view_id: string; status_property_id: string }>;

// ── the tab's one list ──────────────────────────────────────────────────────────────────────────────────────────

let held: readonly CalendarDatabaseSource[] | null = null;
let reading: Promise<readonly CalendarDatabaseSource[]> | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const set = (next: readonly CalendarDatabaseSource[]) => { held = next; tell(); };




let settledShown = 0;
export const shownChangesSettled = () => settledShown;
const SHOWN_KEYS: ReadonlyArray<keyof SourcePatch> = ["view_id", "property_id", "visible"];

export function readSources(force = false): Promise<readonly CalendarDatabaseSource[]> {
  if (!force && held) return Promise.resolve(held);
  if (!force && reading) return reading;
  reading = apiGet<{ items?: CalendarDatabaseSource[] }>(BASE)
    .then((answer) => { const items = Array.isArray(answer?.items) ? answer.items : []; set(items); return items; })
    .finally(() => { reading = null; });
  return reading;
}

export async function putSource(databaseId: string, patch: SourcePatch = {}): Promise<CalendarDatabaseSource> {
  const before = held;
  const at = held?.find((item) => item.database_id === databaseId);
  // one default calendar: taking it is taking it from the others (as the server does)
  const others = (item: CalendarDatabaseSource) => (patch.default && item.default ? { ...item, default: false } : item);
  if (at && held) set(held.map((item) => (item.database_id === databaseId ? { ...item, ...patch } : others(item))));
  try {
    const made = await apiPut<CalendarDatabaseSource>(`${BASE}/${encodeURIComponent(databaseId)}`, patch);
    if (!at || SHOWN_KEYS.some((key) => key in patch)) settledShown += 1;
    const now = (held ?? []).map((item) => (item.database_id === databaseId ? item : others(item)));
    set(now.some((item) => item.database_id === databaseId) ? now.map((item) => (item.database_id === databaseId ? made : item)) : [...now, made]);
    return made;
  } catch (error) {
    if (before) set(before);
    throw error;
  }
}

export async function removeSource(databaseId: string): Promise<void> {
  const before = held;
  if (held) set(held.filter((item) => item.database_id !== databaseId));
  try {
    await apiDelete(`${BASE}/${encodeURIComponent(databaseId)}`);
    settledShown += 1; tell();
  } catch (error) {
    if (before) set(before);
    throw error;
  }
}

export async function listCandidates(query = ""): Promise<CalendarDatabaseCandidate[]> {
  return (await listCandidatePage(query)).items;
}

/** One page of the candidates, the latest edited first, and the cursor of the next page (null: no more). */
export async function listCandidatePage(query = "", cursor = "", signal?: AbortSignal, limit = 30): Promise<{ items: CalendarDatabaseCandidate[]; next: string | null }> {
  const answer = await apiGet<{ items?: CalendarDatabaseCandidate[]; next_cursor?: string | null }>(
    `${BASE}/candidates?q=${encodeURIComponent(query)}&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    signal ? { signal } : undefined,
  );
  return { items: Array.isArray(answer?.items) ? answer.items : [], next: typeof answer?.next_cursor === "string" && answer.next_cursor ? answer.next_cursor : null };
}

/** The tab's database calendars (read once; every surface that changes them changes this list). */
export function useCalendarDatabaseSources(enabled = true): readonly CalendarDatabaseSource[] | null {
  const value = useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => held,
    () => null,
  );
  useEffect(() => { if (enabled && !held) void readSources().catch(() => undefined); }, [enabled]);
  return value;
}

// ── events as calendar items ────────────────────────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

 
function instantOf(value: string, timeZone: string): string {
  const day = value.slice(0, 10); const clock = `${value.slice(11, 16)}:00`;
  return calendarWallTimeCandidates(day, clock, timeZone)[0]?.instant ?? `${value}:00`;
}

/** A row's date as a calendar item of its database: all day or at its time, a range when it has an end. */
export function databaseEventToItem(event: DatabaseEvent, source: CalendarDatabaseSource, timeZone: string): MemoryCalendarItem {
  const timed = event.start.length > 10;
  const startDate = event.start.slice(0, 10);
  const end = event.end ?? null;
  const endDate = (end ?? event.start).slice(0, 10);
  const startAt = timed ? instantOf(event.start, timeZone) : undefined;
  
  const endAt = timed ? (end && end.length > 10 ? instantOf(end, timeZone) : new Date(Date.parse(startAt!) + 3_600_000).toISOString()) : undefined;
  const remind = source.property?.remind;
  const writable = Boolean(source.writable);
  return {
    id: `${DATABASE_ITEM_PREFIX}${event.database_id}:${event.record_id}`,
    source: "plan",
    sourceId: event.record_id,
    subscriptionId: `${DATABASE_CALENDAR_PREFIX}${event.database_id}`,
    subscriptionName: source.title,
    title: event.title,
    date: startDate,
    endDate: endDate < startDate ? startDate : endDate,
    startAt,
    endAt,
    allDay: !timed,
    status: "planned",
    color: source.color,
    editable: writable,
    notebookId: source.notebook_id ?? null,
    eventTimezone: timeZone,
    busyStatus: source.busy ? "busy" : "free",
    // the column's reminder (Notify me: days before, at a time) as the event's reminder; sent once, by the reminder
    
    ...(remind ? { reminders: [{ offsetSeconds: timed ? remind.days_before * 86_400 : remind.days_before * 86_400 - (Number(remind.at.slice(0, 2)) * 3600 + Number(remind.at.slice(3, 5)) * 60), channel: "in_app" as const }] } : {}),
  };
}

export interface DatabaseItemRef { databaseId: string; recordId: string }

export function databaseItemRef(item: Pick<MemoryCalendarItem, "id">): DatabaseItemRef | null {
  if (!item.id.startsWith(DATABASE_ITEM_PREFIX)) return null;
  const rest = item.id.slice(DATABASE_ITEM_PREFIX.length);
  const at = rest.indexOf(":");
  return at > 0 ? { databaseId: rest.slice(0, at), recordId: rest.slice(at + 1) } : null;
}

/** A calendar draft as the date it writes: the day (all day) or the day and time, the end when it is another moment. */
export function draftDate(draft: Pick<MemoryCalendarDraft, "date" | "endDate" | "allDay" | "startTime" | "endTime">, keepEnd: boolean): DateValue {
  if (draft.allDay) {
    const end = draft.endDate && draft.endDate > draft.date ? draft.endDate : null;
    return end ? { start: draft.date, end } : { start: draft.date };
  }
  const start = `${draft.date}T${draft.startTime.slice(0, 5)}`;
  const end = `${draft.endDate || draft.date}T${draft.endTime.slice(0, 5)}`;
  // a row without an end is drawn an hour long: moved as it is, it stays without one; resized, it gets the end
  const minutes = (Date.parse(`${end}:00Z`) - Date.parse(`${start}:00Z`)) / 60_000;
  if (!keepEnd && minutes === 60) return { start };
  return end > start ? { start, end } : { start };
}







export function movedRowDate(
  event: DatabaseEvent,
  source: CalendarDatabaseSource,
  change: CalendarScheduleChange,
  timeZone: string,
  hasEnd: boolean,
): DateValue | null {
  const item = databaseEventToItem(event, source, timeZone);
  const next = shiftMemoryCalendarDraftSchedule(draftFromCalendarItem(item, timeZone), item, change);
  return next ? draftDate(next, hasEnd) : null;
}

function rangeDays(rangeStart: string, rangeEnd: string): [string, string] {
  // the calendar's range in civil days, a day either side for the zone's edges
  const shift = (day: string, by: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + by); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  return [shift(rangeStart, -1), shift(rangeEnd, 1)];
}

export interface CalendarDatabasesState {
  readonly sources: readonly CalendarDatabaseSource[];
  readonly loaded: boolean;
  readonly items: readonly MemoryCalendarItem[];
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
  /** A row's date written (a drag, a resize, the event's own times), shown at once and taken back if refused. */
  readonly writeDate: (ref: DatabaseItemRef, value: DateValue | null, title?: string) => Promise<void>;
  /** A new row of the database, dated: what a new event in that calendar is. */
  readonly createRow: (databaseId: string, title: string, value: DateValue) => Promise<void>;
  /** Whether the event's row holds an end (a timed row without one is drawn an hour long, and stays without). */
  readonly hasEnd: (itemId: string) => boolean;
}

/** The shown database calendars' events in [rangeStart, rangeEnd] (civil days of `timeZone`). */
export function useCalendarDatabases(options: { rangeStart: string; rangeEnd: string; enabled: boolean; timeZone: string }): CalendarDatabasesState {
  const { rangeStart, rangeEnd, enabled, timeZone } = options;
  const shared = useCalendarDatabaseSources(enabled);
  const [answer, setAnswer] = useState<{ items: DatabaseEvent[]; sources: CalendarDatabaseSource[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<ReadonlyMap<string, { start: string; end: string | null; title?: string } | null>>(() => new Map());
  const asked = useRef(0);
  const origin = useRef({});
  const shownKey = (shared ?? []).filter((item) => item.visible).map((item) => `${item.database_id}:${item.property_id}:${item.view_id ?? ""}`).join(",");

  const load = useCallback(async () => {
    if (!enabled) return;
    const id = ++asked.current;
    const [first, last] = rangeDays(rangeStart, rangeEnd);
    try {
      const got = await apiGet<{ items?: DatabaseEvent[]; sources?: CalendarDatabaseSource[] }>(`${BASE}/events?range_start=${first}&range_end=${last}`);
      if (id !== asked.current) return;
      setAnswer({ items: Array.isArray(got?.items) ? got.items : [], sources: Array.isArray(got?.sources) ? got.sources : [] });
      setMoved(new Map());
      setError(null);
    } catch {
      if (id === asked.current) setError("load_failed");
    }
  }, [enabled, rangeStart, rangeEnd]);

  // read again when what is shown changes here and again when the server has taken that change (shownChangesSettled)
  const settled = shownChangesSettled();
  useEffect(() => { void load(); }, [load, shownKey, settled]);

  // a row changed elsewhere (a database view in this tab, another person through the page's room): read again
  const pages = useMemo(() => new Map((shared ?? []).filter((item) => item.page_id).map((item) => [item.page_id!, item.database_id])), [shared]);
  useEffect(() => {
    if (!enabled) return;
    let timer: number | null = null;
    const soon = () => { if (timer !== null) window.clearTimeout(timer); timer = window.setTimeout(() => { timer = null; void load(); }, 250); };
    const onLocal = (event: Event) => {
      const detail = (event as CustomEvent<{ databaseId?: string; origin?: object }>).detail;
      if (detail?.origin !== origin.current && (shared ?? []).some((item) => item.database_id === detail?.databaseId)) soon();
    };
    const onRemote = (event: Event) => {
      const detail = (event as CustomEvent<{ pageId?: string; allPages?: boolean }>).detail;
      if (detail?.allPages || (detail?.pageId && pages.has(detail.pageId))) soon();
    };
    const again = () => { if (document.visibilityState === "visible") soon(); };
    window.addEventListener(DATABASE_CHANGED_EVENT, onLocal);
    window.addEventListener(PAGE_REMOTE_SAVED_EVENT, onRemote);
    document.addEventListener("visibilitychange", again);
    // the fallback when the notebook's event channel is not open here
    const poll = window.setInterval(again, 30_000);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener(DATABASE_CHANGED_EVENT, onLocal);
      window.removeEventListener(PAGE_REMOTE_SAVED_EVENT, onRemote);
      document.removeEventListener("visibilitychange", again);
      window.clearInterval(poll);
    };
  }, [enabled, load, pages, shared]);

  const writeDate = useCallback<CalendarDatabasesState["writeDate"]>(async (ref, value, title) => {
    const key = `${ref.databaseId}:${ref.recordId}`;
    const source = (shared ?? []).find((item) => item.database_id === ref.databaseId);
    const pid = source?.property?.id;
    if (!source?.writable || !pid) throw Object.assign(new Error(source?.read_only_reason ?? "read_only"), { code: "calendar_database_read_only" });
    setMoved((current) => new Map(current).set(key, value ? { start: value.start, end: value.end ?? null, ...(title !== undefined ? { title } : {}) } : null));
    try {
      await apiPost(`/api/v1/databases/${encodeURIComponent(ref.databaseId)}/records/batch`, {
        update: [{ id: ref.recordId, values: { [pid]: value as PropertyValue, ...(title !== undefined ? { title } : {}) } }],
      });
      notifyDatabaseChanged(ref.databaseId, origin.current);
      await load();
    } catch (failure) {
      setMoved((current) => { const next = new Map(current); next.delete(key); return next; });
      throw failure;
    }
  }, [load, shared]);

  const createRow = useCallback<CalendarDatabasesState["createRow"]>(async (databaseId, title, value) => {
    const source = (shared ?? []).find((item) => item.database_id === databaseId);
    const pid = source?.property?.id;
    if (!source?.writable || !pid) throw Object.assign(new Error("read_only"), { code: "calendar_database_read_only" });
    await apiPost(`/api/v1/databases/${encodeURIComponent(databaseId)}/records/batch`, { create: [{ values: { title, [pid]: value } }] });
    notifyDatabaseChanged(databaseId, origin.current);
    await load();
  }, [load, shared]);

  const items = useMemo(() => {
    if (!answer) return [];
    const sources = new Map((shared ?? answer.sources).map((item) => [item.database_id, item]));
    const fresh = new Map(answer.sources.map((item) => [item.database_id, item]));
    const out: MemoryCalendarItem[] = [];
    for (const event of answer.items) {
      const source = sources.get(event.database_id);
      if (!source || !source.visible) continue;
      const key = `${event.database_id}:${event.record_id}`;
      const shifted = moved.get(key);
      if (moved.has(key) && shifted === null) continue;
      const shown = shifted ? { ...event, start: shifted.start, end: shifted.end, ...(shifted.title !== undefined ? { title: shifted.title } : {}) } : event;
      out.push(databaseEventToItem(shown, { ...(fresh.get(event.database_id) ?? source), color: source.color, busy: source.busy }, timeZone));
    }
    return out;
  }, [answer, moved, shared, timeZone]);

  const ended = useMemo(() => new Set((answer?.items ?? []).filter((event) => event.end).map((event) => `${DATABASE_ITEM_PREFIX}${event.database_id}:${event.record_id}`)), [answer]);
  const hasEnd = useCallback((itemId: string) => ended.has(itemId), [ended]);
  const refresh = useCallback(async () => { await readSources(true); await load(); }, [load]);
  return { sources: shared ?? [], loaded: shared !== null, items, error, refresh, writeDate, createRow, hasEnd };
}
