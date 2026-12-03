"use client";















/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { GlassButton } from "@/components/console/glass/GlassButton";
import { Checkbox } from "@/components/ui/FieldControls";
import { ApiRequestError } from "@/lib/api";
import { listCalendarParticipants, resolveCalendarParticipant } from "@/lib/messaging-sdk";
import { workspaceMembers } from "@/lib/mrnote-workspace/agents";
import { daysApart, meetingMembers, meetingRange, nextDay, type MeetingPerson } from "@/lib/mrnote-workspace/meetings/schedule";
import { CalendarDays, Search, UserPlus, X } from "@/components/office-ribbon/icons/houseIcons";

type Translate = (key: string, values?: Record<string, string | number>) => string;
const K = (key: string) => `mrnoteWorkspace.meeting.${key}`;

const pad = (value: number) => String(value).padStart(2, "0");
const stamp = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;

/** A start rounded up to the next half hour and an end an hour after it (a new meeting's time). */
export function nextHalfHour(at = new Date()): { start: string; end: string } {
  const start = new Date(at);
  start.setSeconds(0, 0);
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60);
  return { start: stamp(start), end: stamp(new Date(start.getTime() + 3_600_000)) };
}

/** "11月29日 23:30–00:30" (a day's meeting: "11月29日"); an end on another day says "+1". */
export function whenLabel(start: string, end: string, locale: string, allDay = false): string {
  if (!start) return "";
  const from = new Date(start.length === 10 ? `${start}T00:00` : start);
  try {
    const day = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(from);
    if (allDay || start.length === 10) {
      const last = end && end.slice(0, 10) !== start.slice(0, 10) ? new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(`${end.slice(0, 10)}T00:00`)) : "";
      return last ? `${day}–${last}` : day;
    }
    const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    if (!end) return `${day} ${time.format(from)}`;
    const days = daysApart(start, end);
    return `${day} ${time.format(from)}–${time.format(new Date(end))}${days > 0 ? ` +${days}` : ""}`;
  } catch {
    return `${start.replace("T", " ")}${end ? `–${end.slice(11)}` : ""}`;
  }
}

/** The zone this device is in, "Asia/Shanghai (GMT+8)". */
function zoneLabel(locale: string): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((piece) => piece.type === "timeZoneName");
    return part ? `${zone} (${part.value})` : zone;
  } catch {
    return zone;
  }
}

/** A floating panel against its anchor (below, or above when there is no room), portalled to the page; a press
 * outside it or Escape closes it. Drawn in the product's own surface tokens (light and dark). */
export function MeetingPopover({ anchor, label, onClose, children, testId, width = 320 }: {
  anchor: HTMLElement; label: string; onClose(reason: "outside" | "escape"): void; children: ReactNode; testId: string; width?: number;
}) {
  const panel = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const box = anchor.getBoundingClientRect();
    const height = panel.current?.offsetHeight ?? 280;
    const room = window.innerHeight - box.bottom;
    const top = room > height + 12 || box.top < height + 12 ? Math.min(box.bottom + 6, window.innerHeight - height - 8) : box.top - height - 6;
    const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
    setPlace({ top: Math.max(8, top), left });
  }, [anchor, width]);
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (panel.current?.contains(target) || anchor.contains(target))) return;
      onClose("outside");
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose("escape");
      }
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div
      ref={panel}
      className="mr-meeting-popover"
      role="dialog"
      aria-label={label}
      data-testid={testId}
      style={{ top: place?.top ?? -9999, left: place?.left ?? -9999, width }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

/** 时间: a compact pill in the block's head; the panel sets the day(s), the times, all day. */
export function MeetingWhen({ t, locale, start, end, allDay = false, editable, onChange }: {
  t: Translate; locale: string; start: string; end: string; allDay?: boolean; editable: boolean;
  onChange(start: string, end: string, allDay: boolean): void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [draft, setDraft] = useState({ day: "", from: "", endDay: "", to: "", allDay: false, endSet: false });
  const label = whenLabel(start, end, locale, allDay);
  const open = (button: HTMLElement) => {
    const base = start ? { start, end: end || start } : nextHalfHour();
    setDraft({
      day: base.start.slice(0, 10), from: base.start.length > 10 ? base.start.slice(11, 16) : "09:00",
      endDay: (base.end || base.start).slice(0, 10), to: (base.end || base.start).length > 10 ? (base.end || base.start).slice(11, 16) : "10:00",
      allDay, endSet: false,
    });
    setAnchor(button);
  };
  const range = draft.day && draft.from ? meetingRange(draft.day, draft.from, draft.to, draft.endSet ? draft.endDay : undefined) : null;
  const shownEndDay = draft.allDay ? (draft.endDay >= draft.day ? draft.endDay : draft.day) : range?.end.slice(0, 10) ?? draft.endDay;
  const commit = useCallback(() => {
    setAnchor(null);
    if (!draft.day) return;
    if (draft.allDay) {
      onChange(draft.day, draft.endDay >= draft.day ? draft.endDay : draft.day, true);
      return;
    }
    if (!draft.from) return;
    const set = meetingRange(draft.day, draft.from, draft.to, draft.endSet ? draft.endDay : undefined);
    onChange(set.start, set.end, false);
  }, [draft, onChange]);
  return (
    <>
      <button type="button" className="mr-meeting__pill" disabled={!editable} aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={(event) => (anchor ? commit() : open(event.currentTarget))} data-testid="meeting-when" title={label || t(K("when.set"))}>
        <CalendarDays size={13} aria-hidden="true" />
        <span className="mr-meeting__pill-text">{label || t(K("when.set"))}</span>
      </button>
      {anchor ? (
        <MeetingPopover anchor={anchor} label={t(K("when.set"))} testId="meeting-when-editor"
          onClose={(reason) => (reason === "escape" ? setAnchor(null) : commit())}>
          <div className="mr-meeting-popover__grid">
            <span className="mr-meeting-popover__label">{t(K("when.from"))}</span>
            <span className="mr-meeting-popover__row">
              <input type="date" className="mr-meeting-popover__input" value={draft.day} aria-label={t(K("when.date"))} data-testid="meeting-when-date"
                onChange={(e) => {
                  const day = e.target.value;
                  // the end moves with the start (the meeting keeps its length)
                  setDraft((held) => ({ ...held, day, endDay: held.endSet && held.endDay >= day ? held.endDay : day }));
                }} />
              {draft.allDay ? null : (
                <input type="time" className="mr-meeting-popover__input" value={draft.from} aria-label={t(K("when.from"))} data-testid="meeting-when-from"
                  onChange={(e) => setDraft((held) => ({ ...held, from: e.target.value }))} />
              )}
            </span>
            <span className="mr-meeting-popover__label">{t(K("when.to"))}</span>
            <span className="mr-meeting-popover__row">
              <input type="date" className="mr-meeting-popover__input" value={shownEndDay} min={draft.day} aria-label={t(K("when.endDate"))} data-testid="meeting-when-end-date"
                onChange={(e) => setDraft((held) => ({ ...held, endDay: e.target.value, endSet: true }))} />
              {draft.allDay ? null : (
                <input type="time" className="mr-meeting-popover__input" value={draft.to} aria-label={t(K("when.to"))} data-testid="meeting-when-to"
                  onChange={(e) => setDraft((held) => ({ ...held, to: e.target.value, endSet: held.endSet && held.endDay !== held.day }))} />
              )}
              {!draft.allDay && range?.nextDay ? <span className="mr-meeting-popover__badge" data-testid="meeting-when-next-day">{t(K("when.nextDay"), { n: daysApart(range.start, range.end) })}</span> : null}
            </span>
          </div>
          <label className="mr-meeting-popover__check">
            <Checkbox checked={draft.allDay} onChange={(e) => setDraft((held) => ({ ...held, allDay: e.target.checked }))} data-testid="meeting-when-all-day" />
            <span>{t(K("when.allDay"))}</span>
          </label>
          <div className="mr-meeting-popover__foot">
            <span className="mr-meeting-popover__zone" title={t(K("when.zone"))}>{zoneLabel(locale)}</span>
            <GlassButton size="compact" variant="secondary" onClick={commit} data-testid="meeting-when-done">{t(K("when.done"))}</GlassButton>
          </div>
        </MeetingPopover>
      ) : null}
    </>
  );
}

interface Candidate extends MeetingPerson {
  group: "member" | "friend";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const keyOf = (person: MeetingPerson) => person.userId || (person.email ? person.email.toLowerCase() : `name:${person.name}`);

function Avatar({ name }: { name: string }) {
  return <span className="mr-meeting__avatar" aria-hidden="true">{(name.trim()[0] || "?").toUpperCase()}</span>;
}

/** 参会人员: the avatars in the head; the panel searches the workspace's and notebook's members and the person's
 * friends by name or address, adds an address as itself, and removes anyone. Applied when the panel closes. */
export function MeetingPeople({ t, notebookId, people, editable, onChange }: {
  t: Translate; notebookId: string | null; people: readonly MeetingPerson[]; editable: boolean; onChange(people: MeetingPerson[]): void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [chosen, setChosen] = useState<MeetingPerson[]>([]);
  const [query, setQuery] = useState("");
  const [known, setKnown] = useState<Candidate[]>([]);
  const [self, setSelf] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    const [members, notebook, friends] = await Promise.all([
      workspaceMembers().catch(() => []),
      notebookId ? meetingMembers(notebookId) : Promise.resolve([]),
      listCalendarParticipants().catch(() => []),
    ]);
    const out = new Map<string, Candidate>();
    let me: string | null = null;
    for (const member of members) {
      if (member.is_self) me = member.user_id;
      out.set(member.user_id, { userId: member.user_id, email: member.email, name: member.display_name || member.email, group: "member" });
    }
    for (const member of notebook) {
      if (member.isSelf) me = member.userId;
      if (!out.has(member.userId)) out.set(member.userId, { userId: member.userId, email: member.email, name: member.displayName || member.email, group: "member" });
    }
    for (const friend of friends) {
      if (!out.has(friend.userId)) out.set(friend.userId, { userId: friend.userId, email: friend.email, name: friend.displayName || friend.email, group: "friend" });
    }
    if (me) out.delete(me);
    setSelf(me);
    setKnown(Array.from(out.values()));
  }, [notebookId]);

  const open = (button: HTMLElement) => {
    setChosen(people.filter((person) => !self || person.userId !== self));
    setQuery("");
    setNote(null);
    setAnchor(button);
    void load();
    window.setTimeout(() => input.current?.focus(), 0);
  };
  const close = useCallback((apply: boolean) => {
    setAnchor(null);
    if (!apply) return;
    const before = people.map(keyOf).sort().join("|");
    const after = chosen.map(keyOf).sort().join("|");
    if (before !== after) onChange(chosen);
  }, [chosen, onChange, people]);

  const has = (person: MeetingPerson) => chosen.some((held) => keyOf(held) === keyOf(person));
  const toggle = (person: MeetingPerson) => setChosen((held) => (held.some((one) => keyOf(one) === keyOf(person)) ? held.filter((one) => keyOf(one) !== keyOf(person)) : [...held, { userId: person.userId, email: person.email, name: person.name }]));
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => (needle
    ? known.filter((person) => person.name.toLowerCase().includes(needle) || (person.email ?? "").toLowerCase().includes(needle))
    : known).slice(0, 30), [known, needle]);
  const typedEmail = EMAIL.test(query.trim()) && !known.some((person) => (person.email ?? "").toLowerCase() === needle) && !chosen.some((person) => (person.email ?? "").toLowerCase() === needle);

  const addEmail = async () => {
    const email = query.trim().toLowerCase();
    if (!EMAIL.test(email) || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const found = await resolveCalendarParticipant(email);
      toggle({ userId: found.userId, email: found.email, name: found.displayName || found.email });
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 400) {
        setNote(t(K("people.self")));
      } else {
        // not an MR account: a guest by address, kept on the meeting (the calendar invites MR accounts only)
        toggle({ email, name: email });
        setNote(t(K("people.guestNote"), { email }));
      }
    } finally {
      setBusy(false);
      setQuery("");
    }
  };

  const shown = people.filter((person) => !self || person.userId !== self);
  return (
    <span className="mr-meeting__people" data-testid="meeting-people">
      <button type="button" className="mr-meeting__people-stack" disabled={!editable && !shown.length} aria-haspopup="dialog"
        onClick={(event) => (anchor ? close(true) : editable ? open(event.currentTarget) : undefined)}
        title={shown.map((person) => person.name).join(", ") || t(K("people.add"))} data-testid="meeting-people-add">
        {shown.slice(0, 3).map((person) => <Avatar key={keyOf(person)} name={person.name} />)}
        {shown.length > 3 ? <span className="mr-meeting__avatar mr-meeting__avatar--more">+{shown.length - 3}</span> : null}
        {editable ? <UserPlus size={14} aria-hidden="true" /> : null}
      </button>
      {anchor ? (
        <MeetingPopover anchor={anchor} label={t(K("people.add"))} testId="meeting-people-picker" width={340}
          onClose={(reason) => close(reason !== "escape")}>
          {chosen.length ? (
            <div className="mr-meeting-popover__chips">
              {chosen.map((person) => (
                <span key={keyOf(person)} className="mr-meeting-popover__chip" data-testid="meeting-person-chip">
                  <Avatar name={person.name} />
                  <span className="mr-meeting-popover__chip-name">{person.name}</span>
                  <button type="button" className="mr-meeting-popover__chip-x" aria-label={t(K("people.remove"), { name: person.name })}
                    onClick={() => toggle(person)} data-testid="meeting-person-remove">
                    <X size={12} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <span className="mr-meeting-popover__search">
            <Search size={14} aria-hidden="true" />
            <input ref={input} className="mr-meeting-popover__input mr-meeting-popover__input--bare" value={query} placeholder={t(K("people.search"))}
              aria-label={t(K("people.search"))} onChange={(e) => setQuery(e.target.value)} data-testid="meeting-people-search"
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (typedEmail) void addEmail();
                else if (matches[0]) toggle(matches[0]);
              }} />
          </span>
          {note ? <div className="mr-meeting-popover__note" role="status">{note}</div> : null}
          <div className="mr-meeting-popover__list" role="listbox" aria-multiselectable="true">
            {typedEmail ? (
              <button type="button" className="mr-meeting-popover__option" onClick={() => void addEmail()} disabled={busy} data-testid="meeting-people-add-email">
                <span className="mr-meeting__avatar" aria-hidden="true">@</span>
                <span className="mr-meeting-popover__who"><span>{t(K("people.addEmail"), { email: query.trim() })}</span></span>
              </button>
            ) : null}
            {matches.map((person) => (
              <button key={keyOf(person)} type="button" role="option" aria-selected={has(person)} className="mr-meeting-popover__option"
                onClick={() => toggle(person)} data-testid="meeting-people-option">
                <Avatar name={person.name} />
                <span className="mr-meeting-popover__who">
                  <span>{person.name}</span>
                  <span className="mr-meeting-popover__sub">{person.email}{person.group === "friend" ? ` · ${t(K("people.friend"))}` : ""}</span>
                </span>
                {has(person) ? <span className="mr-meeting-popover__tick" aria-hidden="true">✓</span> : null}
              </button>
            ))}
            {!matches.length && !typedEmail ? <div className="mr-meeting-popover__note">{t(K("people.noMatch"))}</div> : null}
          </div>
          <div className="mr-meeting-popover__foot">
            <span className="mr-meeting-popover__zone">{t(K("people.calendarNote"))}</span>
            <GlassButton size="compact" variant="secondary" onClick={() => close(true)} data-testid="meeting-people-done">{t(K("when.done"))}</GlassButton>
          </div>
        </MeetingPopover>
      ) : null}
    </span>
  );
}

export { nextDay };
