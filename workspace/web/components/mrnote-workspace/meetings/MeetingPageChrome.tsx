"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { openMrMenu, type MrMenuItem } from "@/components/console/editor/native-document/object-graph/mrMenu";
import { GlassButton } from "@/components/console/glass/GlassButton";
import {
  BadgeCheck, CalendarDays, ChevronDown, Copy, Database, FolderOpen, Languages, LayoutTemplate, ShieldCheck, SlidersHorizontal, Trash2, Unlink, Upload,
  ListChecks, ScrollText, Users, Volume2, type HouseIcon,
} from "@/components/office-ribbon/icons/houseIcons";
import { meetingPeopleOf, wallTime, type MeetingPerson } from "@/lib/mrnote-workspace/meetings/schedule";
import { openAppPageHref } from "@/lib/answer-citation-links";
import { localizedAppHref } from "@/lib/chat-memory";
import { listDatabases } from "@/lib/databases/api";
import { linkableEvents } from "@/lib/mrnote-workspace/meetings/events";
import type { MeetingPageInfo } from "@/lib/mrnote-workspace/meetings/pages";
import type { MeetingEvent } from "@/lib/mrnote-workspace/workspace/meeting-notes";

import { MeetingPeople, MeetingWhen, nextHalfHour, whenLabel } from "./MeetingSchedule";
import { meetingExportOmitsTranscript, setMeetingExportOmitsTranscript } from "@/lib/mrnote-workspace/meetings/export-choice";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export type MeetingMode = "page" | "embedded" | "inline";

const K = (key: string) => `mrnoteWorkspace.meeting.${key}`;

const markupOf = new Map<string, string>();



function menuIcon(name: string, Icon: HouseIcon): string {
  const held = markupOf.get(name);
  if (held !== undefined) return held;
  if (typeof document === "undefined") return "";
  const box = document.createElement("div");
  const root = createRoot(box);
  flushSync(() => root.render(<Icon size={16} aria-hidden="true" />));
  const markup = box.innerHTML;
  root.unmount();
  markupOf.set(name, markup);
  return markup;
}

 
export function MeetingTitleIcon({ t, onPick }: { t?: Translate; onPick?: (anchor: HTMLElement) => void }) {
  if (!onPick || !t) {
    return (
      <span className="mr-meeting__icon" aria-hidden="true">
        <CalendarDays size={16} />
      </span>
    );
  }
  return (
    <button type="button" className="mr-meeting__icon mr-meeting__icon--button" aria-haspopup="menu" title={t(K("settings.linkEvent"))} aria-label={t(K("settings.linkEvent"))}
      onClick={(event) => onPick(event.currentTarget)} data-testid="meeting-event-button">
      <CalendarDays size={16} aria-hidden="true" />
    </button>
  );
}

function eventLabel(event: { title: string; start_at: string | null }, locale: string): string {
  return `${event.title || "—"}${event.start_at ? ` · ${dateLabel(event.start_at.slice(0, 16), locale, true)}` : ""}`;
}

/** 关联日历: the events two weeks either side of now; the one linked checked; "取消关联" when there is one. */
export async function openEventPicker(anchor: HTMLElement, t: Translate, locale: string, current: { id: string } | null,
  onPick: (event: MeetingEvent | null) => void): Promise<void> {
  let events: MeetingEvent[] = [];
  try {
    events = await linkableEvents();
  } catch {
    events = [];
  }
  const items: MrMenuItem[] = events.map((event) => ({
    id: `event:${event.id}`, icon: menuIcon("calendar", CalendarDays), label: eventLabel(event, locale), checked: !!current && (current.id === event.id || current.id === (event.series_master_id || "")), run: () => onPick(event),
  }));
  if (!items.length) items.push({ id: "event:none", label: t(K("calendar.none")), disabled: true, run: () => undefined });
  if (current) items.push({ id: "event:unlink", icon: menuIcon("unlink", Unlink), label: t(K("settings.unlinkEvent")), separatorBefore: true, run: () => onPick(null) });
  openMrMenu(anchor, items, { label: t(K("calendar.pick")) });
}

/** 已归档到: the table-databases of the notebook this meeting can be filed in (the one it is in checked). */
export async function openFilePicker(anchor: HTMLElement, t: Translate, meeting: MeetingPageInfo, onPick: (databaseId: string) => void): Promise<void> {
  let rows: { id: string; title: string; source_kind: string; can_edit: boolean; page_id: string }[] = [];
  try {
    rows = (await listDatabases({ notebook_id: meeting.notebook_id })).databases.filter((row) => row.source_kind === "sheet.table" && row.can_edit);
  } catch {
    rows = [];
  }
  const items: MrMenuItem[] = rows.map((row) => ({ id: `file:${row.id}`, icon: menuIcon("database", Database), label: row.title || t(K("collection.name")), checked: row.id === meeting.filed?.database_id, run: () => onPick(row.id) }));
  if (!items.length) items.push({ id: "file:none", label: t(K("filed.none")), disabled: true, run: () => undefined });
  openMrMenu(anchor, items, { label: t(K("filed.pick")) });
}

const AUTOPLAY_KEY = "mrai.mrnote-workspace.meeting.consent-autoplay";

 
export function consentAutoplay(): boolean {
  try {
    return window.localStorage.getItem(AUTOPLAY_KEY) === "1";
  } catch {
    return false;
  }
}

export function setConsentAutoplay(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(AUTOPLAY_KEY, "1");
    else window.localStorage.removeItem(AUTOPLAY_KEY);
    window.localStorage.setItem(CONSENT_CHOICE_KEY, "1");
  } catch {
    // not kept here: the person turns it on again
  }
}

const CONSENT_CHOICE_KEY = "mrai.mrnote-workspace.meeting.consent-chosen";





export function consentChoiceMade(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_CHOICE_KEY) === "1" || window.localStorage.getItem(AUTOPLAY_KEY) === "1";
  } catch {
    return true; // (no storage: never asked again and again)
  }
}

/** The consent message, read aloud through the computer's speakers; resolves when it has been said (at most 30 s). */
export function speakConsent(message: string, language: string): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    try {
      const utterance = new SpeechSynthesisUtterance(message);
      if (language) utterance.lang = language;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
      // nothing is being said (no voice, no audio device): the start does not wait for it; else at most as long as
      // the message takes to say, and never more than 30 s
      setTimeout(() => { if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) finish(); }, 1500);
      setTimeout(finish, Math.min(30_000, 3_000 + message.length * 250));
    } catch {
      finish();
    }
  });
}

function MicGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="5.6" y="1.8" width="4.8" height="8" rx="2.4" />
      <path d="M3.4 7.8a4.6 4.6 0 009.2 0M8 12.4v2" strokeLinecap="round" />
    </svg>
  );
}

function languageItems(languages: readonly { code: string; label: string }[], language: string, onLanguage: (code: string) => void): MrMenuItem[] {
  return languages.map((entry) => ({ id: `language:${entry.code || "auto"}`, icon: menuIcon("language", Languages), label: entry.label, checked: entry.code === language, run: () => onLanguage(entry.code) }));
}

 
export function MeetingSplitStart(props: {
  t: Translate;
  label: string;
  disabled: boolean;
  title?: string;
  onStart(): void;
  languages: readonly { code: string; label: string }[];
  language: string;
  onLanguage(code: string): void;
}) {
  const { t } = props;
  const chosen = props.languages.find((entry) => entry.code === props.language);
  return (
    <span className="mr-meeting__split" data-testid="meeting-split-start">
      <GlassButton size="compact" variant="primary" className="mr-meeting__split-main" disabled={props.disabled} onClick={props.onStart} title={props.title} data-testid="meeting-start">
        <MicGlyph />
        {props.label}
      </GlassButton>
      <GlassButton
        size="compact"
        variant="primary"
        className="mr-meeting__split-more"
        disabled={props.disabled}
        aria-haspopup="menu"
        aria-label={`${t(K("language.label"))}: ${chosen?.label ?? ""}`}
        title={`${t(K("language.label"))}: ${chosen?.label ?? ""}`}
        data-testid="meeting-language"
        data-language={props.language || "auto"}
        onClick={(event) => openMrMenu(event.currentTarget, languageItems(props.languages, props.language, props.onLanguage), { label: t(K("language.label")), align: "end" })}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </GlassButton>
    </span>
  );
}

export function MeetingSettingsButton({ t, open }: { t: Translate; open(anchor: HTMLElement): void }) {
  return (
    <button type="button" className="mr-meeting__icon-btn" aria-haspopup="menu" title={t(K("settings.label"))} aria-label={t(K("settings.label"))}
      onClick={(event) => open(event.currentTarget)} data-testid="meeting-settings">
      <SlidersHorizontal size={15} aria-hidden="true" />
    </button>
  );
}

 
export function meetingMenu(anchor: HTMLElement, t: Translate, options: {
  editable: boolean;
  canUpload: boolean;
  onUpload(): void;
  languages: readonly { code: string; label: string }[];
  language: string;
  onLanguage(code: string): void;
  templates: readonly { id: string; label: string }[];
  template: string;
  onTemplate(id: string): void;
  consentMessage: string;
  onDelete(): void;
  onLinkEvent?: () => void;
  autoplay: boolean;
  onAutoplay(on: boolean): void;
   
  onTranslate?: (language: { code: string; label: string }) => void;
  /** 加入我的任务: the summary's unassigned to-dos made the reader's (a finished meeting with a summary). */
  onClaimActions?: () => void;
  /** 删除录音和转写 (its starter, a finished meeting). */
  onDeleteMedia?: () => void;
}): void {
  const sub = (label: string, items: MrMenuItem[]) => () => openMrMenu(anchor, items, { label, align: "end" });
  const chosenLanguage = options.languages.find((entry) => entry.code === options.language)?.label ?? "";
  const chosenTemplate = options.templates.find((entry) => entry.id === options.template)?.label ?? "";
  const items: MrMenuItem[] = [
    { id: "upload", icon: menuIcon("upload", Upload), label: t(K("settings.upload")), disabled: !options.canUpload, run: options.onUpload },
    { id: "language", icon: menuIcon("language", Languages), label: `${t(K("language.label"))} › ${chosenLanguage}`, disabled: !options.editable, separatorBefore: true,
      run: sub(t(K("language.label")), languageItems(options.languages, options.language, options.onLanguage)) },
    { id: "format", icon: menuIcon("format", LayoutTemplate), label: `${t(K("format.name"))} › ${chosenTemplate}`, disabled: !options.editable,
      run: sub(t(K("format.name")), options.templates.map((entry) => ({ id: `format:${entry.id}`, icon: menuIcon("format", LayoutTemplate), label: entry.label, checked: entry.id === options.template, run: () => options.onTemplate(entry.id) }))) },
    ...(options.onLinkEvent ? [{ id: "link-event", icon: menuIcon("calendar", CalendarDays), label: t(K("settings.linkEvent")), disabled: !options.editable, run: options.onLinkEvent }] : []),
    { id: "consent", icon: menuIcon("consent", ShieldCheck), label: `${t(K("settings.consent"))} ›`,
      run: sub(t(K("settings.consent")), [
        { id: "consent:hint", icon: menuIcon("hint", BadgeCheck), label: t(K("consent.autoplayHint")), disabled: true, run: () => undefined },
        { id: "consent:autoplay", icon: menuIcon("speak", Volume2), label: t(K("consent.autoplay")), toggle: true, checked: options.autoplay, run: () => options.onAutoplay(!options.autoplay) },
        { id: "consent:copy", icon: menuIcon("copy", Copy), label: t(K("action.copyConsent")), separatorBefore: true, run: () => void navigator.clipboard?.writeText(options.consentMessage).catch(() => undefined) },
      ]) },
    ...(options.onClaimActions ? [{ id: "claim-actions", icon: menuIcon("tasks", ListChecks), label: t(K("settings.claimActions")), run: options.onClaimActions }] : []),
    ...(options.onTranslate ? [{ id: "translate", icon: menuIcon("language", Languages), label: `${t(K("settings.translate"))} ›`,
      run: sub(t(K("settings.translate")), options.languages.filter((entry) => entry.code).map((entry) => ({ id: `translate:${entry.code}`, label: entry.label, run: () => options.onTranslate?.(entry) }))) }] : []),
    
    { id: "export-transcript", icon: menuIcon("transcript", ScrollText), label: t(K("settings.exportTranscript")), toggle: true, checked: !meetingExportOmitsTranscript(),
      run: () => setMeetingExportOmitsTranscript(!meetingExportOmitsTranscript()) },
    ...(options.onDeleteMedia ? [{ id: "delete-media", icon: menuIcon("delete", Trash2), label: t(K("settings.deleteMedia")), danger: true, separatorBefore: true, run: options.onDeleteMedia }] : []),
    { id: "delete", icon: menuIcon("delete", Trash2), label: t(K("settings.delete")), danger: true, disabled: !options.editable, separatorBefore: !options.onDeleteMedia, run: options.onDelete },
  ];
  openMrMenu(anchor, items, { label: t(K("settings.label")), align: "end" });
}

function openPage(notebookId: string, pageId: string): void {
  const href = localizedAppHref(`/app/notebooks/${encodeURIComponent(notebookId)}?openPage=${encodeURIComponent(pageId)}`);
  if (!openAppPageHref(href)) window.location.assign(href);
}

function dateLabel(value: string | null, locale: string, utc = false): string {
  if (!value) return "";
  if (utc) {
    const at = new Date(value.length === 16 ? `${value}:00Z` : value);
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
    } catch {
      return value;
    }
  }
  const [day, time] = value.split("T");
  const [y, m, d] = day.split("-").map(Number);
  const at = time ? new Date(y, m - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5))) : new Date(y, m - 1, d);
  try {
    return new Intl.DateTimeFormat(locale, time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(at);
  } catch {
    return value;
  }
}

 
export function MeetingProperties({ t, locale, meeting, editable, onPatch, onPickEvent, onRefile, onSchedule }: {
  t: Translate;
  locale: string;
  meeting: MeetingPageInfo | null;
  editable: boolean;
  onPatch(patch: { date?: string; attendees?: string }): Promise<void>;
  onPickEvent?: (anchor: HTMLElement) => void;
  onRefile?: (databaseId: string) => void;
  /** Time and attendees set here make / change the meeting's calendar event (CONTRACTS 15.3.1 v1.3). */
  onSchedule?: (patch: { start?: string; end?: string; allDay?: boolean; people?: MeetingPerson[] }) => void;
}) {
  const [date, setDate] = useState(meeting?.date ?? "");
  const [attendees, setAttendees] = useState(meeting?.attendees ?? "");
  const [editingDate, setEditingDate] = useState(false);
  useEffect(() => setDate(meeting?.date ?? ""), [meeting?.date]);
  useEffect(() => setAttendees(meeting?.attendees ?? ""), [meeting?.attendees]);
  if (!meeting) return null;
  const event = meeting.event;
  return (
    <div className="mr-meeting__props" data-testid="meeting-properties" role="group" aria-label={t(K("properties.label"))}>
      <div className="mr-meeting__prop">
        <span className="mr-meeting__prop-name"><CalendarDays size={14} aria-hidden="true" />{t(K("properties.event"))}</span>
        <span className="mr-meeting__prop-value" data-testid="meeting-prop-event">
          {editable && onPickEvent ? (
            <button type="button" className="mr-meeting__prop-link mr-meeting__prop-link--plain" aria-haspopup="menu" onClick={(e) => onPickEvent(e.currentTarget)} data-testid="meeting-prop-event-button">
              {event ? eventLabel(event, locale) : <span className="mr-meeting__prop-empty">{t(K("properties.linkEvent"))}</span>}
            </button>
          ) : event ? eventLabel(event, locale) : <span className="mr-meeting__prop-empty">{t(K("properties.noEvent"))}</span>}
        </span>
      </div>
      <div className="mr-meeting__prop">
        <span className="mr-meeting__prop-name"><FolderOpen size={14} aria-hidden="true" />{t(K("properties.filed"))}</span>
        <span className="mr-meeting__prop-value">
          {meeting.filed ? (
            <button type="button" className="mr-meeting__prop-link" onClick={() => openPage(meeting.notebook_id, meeting.filed!.page_id)} data-testid="meeting-prop-filed">
              {meeting.filed.title || t(K("collection.name"))}
            </button>
          ) : <span className="mr-meeting__prop-empty">—</span>}
          {editable && onRefile ? (
            <button type="button" className="mr-meeting__icon-btn mr-meeting__icon-btn--small" aria-haspopup="menu" title={t(K("filed.pick"))} aria-label={t(K("filed.pick"))}
              onClick={(event) => void openFilePicker(event.currentTarget, t, meeting, onRefile)} data-testid="meeting-prop-refile">
              <ChevronDown size={13} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </div>
      <div className="mr-meeting__prop">
        <span className="mr-meeting__prop-name"><CalendarDays size={14} aria-hidden="true" />{t(K("properties.date"))}</span>
        <span className="mr-meeting__prop-value">
          {onSchedule ? (
            <MeetingWhen t={t} locale={locale} start={meeting.event?.all_day ? (meeting.date ?? "").slice(0, 10) : meeting.date ?? ""}
              end={meeting.event?.all_day ? (meeting.date ?? "").slice(0, 10) : wallTime(meeting.event?.end_at)}
              allDay={!!meeting.event?.all_day} editable={editable}
              onChange={(start, end, allDay) => onSchedule({ start, end, allDay })} />
          ) : editable && editingDate ? (
            <input
              type="datetime-local"
              className="mr-meeting__prop-input"
              autoFocus
              value={date.length === 10 ? `${date}T00:00` : date}
              onChange={(e) => setDate(e.target.value.slice(0, 16))}
              onBlur={() => {
                setEditingDate(false);
                if (date !== (meeting.date ?? "")) void onPatch({ date });
              }}
              data-testid="meeting-prop-date-input"
            />
          ) : (
            <button type="button" className="mr-meeting__prop-link mr-meeting__prop-link--plain" disabled={!editable} onClick={() => setEditingDate(true)} data-testid="meeting-prop-date">
              {dateLabel(meeting.date, locale) || <span className="mr-meeting__prop-empty">{t(K("properties.empty"))}</span>}
            </button>
          )}
        </span>
      </div>
      <div className="mr-meeting__prop">
        <span className="mr-meeting__prop-name"><Users size={14} aria-hidden="true" />{t(K("properties.attendees"))}</span>
        <span className="mr-meeting__prop-value">
          {onSchedule ? (
            <MeetingPeople t={t} notebookId={meeting.notebook_id}
              people={meetingPeopleOf(meeting)}
              editable={editable} onChange={(people) => onSchedule({ people })} />
          ) : <input
            className="mr-meeting__prop-input mr-meeting__prop-input--text"
            value={attendees}
            disabled={!editable}
            placeholder={t(K("properties.empty"))}
            maxLength={2000}
            onChange={(e) => setAttendees(e.target.value)}
            onBlur={() => { if (attendees.trim() !== meeting.attendees) void onPatch({ attendees: attendees.trim() }); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            data-testid="meeting-prop-attendees"
          />}
        </span>
      </div>
    </div>
  );
}

export { MeetingPeople, MeetingWhen, nextHalfHour, whenLabel };
