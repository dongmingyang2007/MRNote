/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { openAppPageHref } from "@/lib/answer-citation-links";
import { localizedAppHref } from "@/lib/chat-memory";
import { listFirstClassCalendarEvents, type FirstClassCalendarEvent } from "@/lib/calendar-api";
import { dispatchNotebookPagesChanged } from "@/lib/notebook-events";

export type MeetingEvent = Pick<
  FirstClassCalendarEvent,
  | "id" | "event_group_id" | "title" | "start_at" | "end_at" | "all_day" | "meeting_url" | "attendees" | "series_master_id" | "is_occurrence"
  | "occurrence_original_start" | "description" | "location_name" | "location_address" | "recurrence_rule" | "organizer_user_id"
>;

/** The event's own row (a series' master for an occurrence) and which occurrence: what the server keys a notes page by. */
export function meetingNoteTarget(event: MeetingEvent): { eventId: string; occurrence: string } {
  if (event.is_occurrence) {
    return { eventId: event.series_master_id || event.id.split(":occ:")[0], occurrence: (event.occurrence_original_start || event.start_at).slice(0, 40) };
  }
  return { eventId: event.id, occurrence: "" };
}

export function meetingNoteKey(event: MeetingEvent): string {
  return `${event.event_group_id}|${meetingNoteTarget(event).occurrence}`;
}

/** A meeting link that may be opened: http(s) only. */
export function joinableMeetingUrl(event: Pick<MeetingEvent, "meeting_url">): string | null {
  const raw = (event.meeting_url ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

// ---- a meeting, and what kind -------------------------------------------------------------------------------------

// the server's _MEETING_LINK (agent_events.py), less a link to one of the app's own pages (a reference, not a call)
const MEETING_LINK = /https?:\/\/|meet\.|zoom\.|teams\.|腾讯会议|飞书会议|会议号/iu;
const APP_PAGE_LINK = /(?:https?:\/\/[^\s<>"']*)?\/(?:app|workspace)\/notebooks\/[^\s<>"']*|mr:\/\/[^\s<>"']*/giu;

/** The people of an event: its organizer and attendees, each once (an attendee by account, else by address). */
function peopleIds(event: Pick<MeetingEvent, "attendees" | "organizer_user_id">): string[] {
  const ids = new Set<string>();
  if (event.organizer_user_id) ids.add(String(event.organizer_user_id));
  for (const person of event.attendees ?? []) {
    const id = person.user_id || person.email || "";
    if (id) ids.add(String(id));
  }
  return Array.from(ids);
}






export function isMeetingEvent(event: Pick<MeetingEvent, "attendees" | "organizer_user_id" | "meeting_url" | "location_name" | "location_address" | "description">): boolean {
  if (peopleIds(event).length >= 2) return true;
  if (joinableMeetingUrl(event)) return true;
  return [event.location_name, event.location_address, event.description].some((value) =>
    MEETING_LINK.test(String(value ?? "").replace(APP_PAGE_LINK, " ")),
  );
}

export type MeetingKind = "oneOnOne" | "standup" | "review" | "retro" | "interview" | "client" | "general";

const KIND_WORDS: readonly [MeetingKind, RegExp][] = [
  ["interview", /面试|面谈|候选人|招聘|interview|candidate|screening/iu],
  
  // 需求评审 was given 做得好的/待改进): the retro's words first only when the title says one
  ["retro", /复盘|回顾|总结会|retro(?:spective)?|post-?mortem|lessons\s+learned/iu],
  ["review", /评审|审查|审核|走查|评估会|review|walk-?through|design\s+crit/iu],
  ["standup", /站会|晨会|早会|日会|每日同步|stand-?up|daily|scrum/iu],
  ["client", /客户|销售|商务|拜访|洽谈|client|customer|sales|prospect/iu],
  ["oneOnOne", /一对一|1\s*对\s*1|\b1\s*[:：-]\s*1\b|\b1\s*on\s*1\b|one[\s-]on[\s-]one/iu],
];

/**
 * The kind of a meeting, by a small fixed rule: its title's words first (面试/interview, 复盘/retro, 评审/review,
 * 站会/standup/daily, 客户/client/sales, 1:1), else two people in all (the person and one other) is a 1:1, else
 * a general meeting.
 */
export function meetingKind(event: Pick<MeetingEvent, "title" | "attendees" | "organizer_user_id">): MeetingKind {
  const title = String(event.title ?? "");
  for (const [kind, words] of KIND_WORDS) if (words.test(title)) return kind;
  return peopleIds(event).length === 2 ? "oneOnOne" : "general";
}

// ---- the notes pages there are ------------------------------------------------------------------------------------

/** The notes pages these events already have in this notebook: key → page id. */
export async function meetingNotesFor(notebookId: string, events: readonly MeetingEvent[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const keys = Array.from(new Set(events.filter((event) => event.event_group_id).map(meetingNoteKey))).slice(0, 60);
  if (!keys.length) return found;
  const params = new URLSearchParams({ notebook_id: notebookId });
  for (const key of keys) params.append("key", key);
  const answer = await apiGet<{ items?: { event_group_id: string; occurrence_start: string; page_id: string }[] }>(
    `/api/v1/mrnote-workspace/meeting-notes?${params.toString()}`,
  );
  for (const item of answer?.items ?? []) found.set(`${item.event_group_id}|${item.occurrence_start}`, item.page_id);
  return found;
}

const sameTitle = (a: string | null | undefined, b: string | null | undefined) => {
  const norm = (value: string | null | undefined) => String(value ?? "").trim().replace(/\s+/gu, " ").toLowerCase();
  return norm(a) !== "" && norm(a) === norm(b);
};

const seriesOf = (event: Pick<MeetingEvent, "id" | "series_master_id">) => event.series_master_id || event.id.split(":occ:")[0];

/** How far back the previous meeting is looked for (a monthly meeting's last one, and some). */
const PREVIOUS_LOOKBACK_DAYS = 92;

export interface PreviousNotes {
  readonly pageId: string;
  readonly startAt: string;
  readonly allDay: boolean;
}

/**
 * The notes of the meeting before this one, in this notebook: the latest earlier occurrence of its series, or
 * else of an event of the same title, that has a notes page here. Null when there is none (or it cannot be read).
 */
export async function previousMeetingNotes(notebookId: string, event: MeetingEvent): Promise<PreviousNotes | null> {
  const start = Date.parse(event.start_at);
  if (!Number.isFinite(start)) return null;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const earlier = await listFirstClassCalendarEvents({
    rangeStart: new Date(start - PREVIOUS_LOOKBACK_DAYS * 86_400_000).toISOString(),
    rangeEnd: new Date(start).toISOString(),
    displayTimezone: zone,
    query: String(event.title ?? "").trim().slice(0, 100) || undefined,
  });
  const series = seriesOf(event);
  const mine = meetingNoteKey(event);
  const candidates = earlier
    .filter((other) => Date.parse(other.start_at) < start && meetingNoteKey(other) !== mine)
    .filter((other) => other.status !== "cancelled" && other.status !== "superseded")
    .filter((other) => seriesOf(other) === series || sameTitle(other.title, event.title))
    // the same series before the same title, the latest first
    .sort((a, b) => Number(seriesOf(b) === series) - Number(seriesOf(a) === series) || Date.parse(b.start_at) - Date.parse(a.start_at))
    .slice(0, 60);
  if (!candidates.length) return null;
  const pages = await meetingNotesFor(notebookId, candidates);
  for (const other of candidates) {
    const pageId = pages.get(meetingNoteKey(other));
    if (pageId) return { pageId, startAt: other.start_at, allDay: other.all_day };
  }
  return null;
}

type Node = Record<string, unknown>;

/** The most to-dos carried over from the meeting before. */
const MAX_CARRIED = 20;

/**
 * The to-dos of a page that are still open, as the task items to start the next meeting's action items with: every
 * unchecked one with words in it (the AI summary's action items too), each once, new block ids, no citations of the
 * old recording.
 */
export function openActionItems(content: unknown): Node[] {
  const items: Node[] = [];
  const seen = new Set<string>();
  const words = (node: unknown): string => {
    if (!node || typeof node !== "object") return "";
    const value = node as { text?: unknown; content?: unknown[]; attrs?: { label?: unknown } };
    if (typeof value.text === "string") return value.text;
    if (typeof value.attrs?.label === "string") return `@${value.attrs.label}`;
    return Array.isArray(value.content) ? value.content.map(words).join("") : "";
  };
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || items.length >= MAX_CARRIED) return;
    const value = node as Node & { content?: unknown[]; attrs?: Record<string, unknown> };
    if (value.type === "taskItem") {
      // (a person said as a mention or as typed "@name" is the same item)
      const said = words((value.content ?? [])[0]).trim().replace(/\s+/gu, " ");
      if (value.attrs?.checked !== true && said && !seen.has(said)) {
        seen.add(said);
        items.push(fresh(value) as Node);
      }
      return; // (its own sub-items go with it)
    }
    for (const child of value.content ?? []) walk(child);
  };
  walk(content);
  return items;
}

/** A copy of stored nodes with new block ids and without meeting citations (they name the old recording). */
function fresh(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  const value = node as Node & { content?: unknown[]; attrs?: Record<string, unknown> };
  const copy: Node = { ...value };
  if (value.attrs) copy.attrs = { ...value.attrs, ...("block_id" in value.attrs ? { block_id: blockId() } : {}), ...(value.type === "taskItem" ? { checked: false } : {}) };
  if (Array.isArray(value.content)) {
    copy.content = value.content.filter((child) => !(child && typeof child === "object" && (child as Node).type === "mrMeetingCite")).map(fresh);
  }
  return copy;
}

/** The app's pages a description links to (`/app/notebooks/<notebook>?openPage=<page>` or `mr://<notebook>/<page>`), each once. */
export function linkedPages(description: string | null | undefined): { notebookId: string; pageId: string }[] {
  const found: { notebookId: string; pageId: string }[] = [];
  const seen = new Set<string>();
  const text = String(description ?? "");
  const add = (notebookId: string, pageId: string) => {
    const id = /^[A-Za-z0-9._~-]{1,128}$/u;
    if (!id.test(notebookId) || !id.test(pageId)) return;
    const key = `${notebookId.toLowerCase()}/${pageId.toLowerCase()}`;
    if (seen.has(key) || found.length >= 12) return;
    seen.add(key);
    found.push({ notebookId: notebookId.toLowerCase(), pageId: pageId.toLowerCase() });
  };
  for (const match of text.matchAll(/\/(?:[a-z]{2}(?:-[A-Za-z0-9]{2,4})?\/)?(?:app|workspace)\/notebooks\/([^/?#\s]+)\/?\?[^\s<>"']*?\bopenPage=([^&#\s<>"']+)/gu)) {
    add(safeDecode(match[1]), safeDecode(match[2]));
  }
  for (const match of text.matchAll(/mr:\/\/([^/#?\s]+)\/([^/#?\s<>"']+)/gu)) add(safeDecode(match[1]), safeDecode(match[2]));
  return found;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// ---- the page --------------------------------------------------------------------------------------------------

export interface MeetingNotesWords {
  readonly when: string;
  readonly repeats: string;
  readonly location: string;
  readonly meetingLink: string;
  readonly join: string;
  readonly attendees: string;
  readonly previous: string;
  readonly carriedOver: string;
  readonly related: string;
  // the sections (general: agenda / discussion / decisions / action items)
  readonly agenda: string;
  readonly discussion: string;
  readonly decisions: string;
  readonly actionItems: string;
  readonly catchUp: string;
  readonly followUp: string;
  readonly yesterday: string;
  readonly today: string;
  readonly blockers: string;
  readonly wentWell: string;
  readonly toImprove: string;
  readonly actions: string;
  readonly reviewItems: string;
  readonly conclusions: string;
  readonly openQuestions: string;
  readonly candidate: string;
  readonly focusAreas: string;
  readonly assessment: string;
  readonly decision: string;
  readonly background: string;
  readonly needs: string;
  readonly objections: string;
  readonly nextSteps: string;
}

const WORD_KEYS: readonly (keyof MeetingNotesWords)[] = [
  "when", "repeats", "location", "meetingLink", "join", "attendees", "previous", "carriedOver", "related",
  "agenda", "discussion", "decisions", "actionItems", "catchUp", "followUp", "yesterday", "today", "blockers",
  "wentWell", "toImprove", "actions", "reviewItems", "conclusions", "openQuestions", "candidate", "focusAreas", "assessment", "decision", "background", "needs",
  "objections", "nextSteps",
];

 
export function meetingNotesWords(t: (key: string) => string): MeetingNotesWords {
  return Object.fromEntries(WORD_KEYS.map((key) => [key, t(`mrnoteWorkspace.workspace.meetingNotes.${key}`)])) as unknown as MeetingNotesWords;
}

const blockId = () =>
  "b" + (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "").slice(0, 10) : Math.random().toString(36).slice(2, 12));

const text = (value: string, marks?: Node[]): Node => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
const paragraph = (...content: Node[]): Node => ({ type: "paragraph", attrs: { block_id: blockId() }, ...(content.length ? { content } : {}) });
const heading = (value: string, level = 2, ...content: Node[]): Node => ({ type: "heading", attrs: { level, block_id: blockId() }, content: content.length ? content : [text(value)] });
const linkMark = (href: string): Node => ({ type: "link", attrs: { href, target: "_blank", rel: "noopener noreferrer" } });
const bold = [{ type: "bold" }];
const label = (value: string) => text(`${value}: `, bold);
const personMention = (userId: string, name: string): Node => ({ type: "mrMention", attrs: { mentionType: "person", value: userId, label: name, remind: "" } });
const pageLink = (notebookId: string, pageId: string): Node => ({ type: "mrLink", attrs: { address: `mr://${notebookId}/${pageId}`, kind: "", display: "", title: "" } });
const bullets = (items: Node[][] = [[]]): Node => ({
  type: "bulletList",
  attrs: { block_id: blockId() },
  content: items.map((inline) => ({ type: "listItem", attrs: { block_id: blockId() }, content: [paragraph(...inline)] })),
});
const todos = (carried: readonly Node[] = []): Node => ({
  type: "taskList",
  attrs: { block_id: blockId() },
  // the carried items first, then an empty one to write the next in
  content: [...carried, { type: "taskItem", attrs: { block_id: blockId(), checked: false }, content: [paragraph()] }],
});

/** Words with their http(s) addresses as links (a description as written). */
function linked(line: string): Node[] {
  const out: Node[] = [];
  let at = 0;
  for (const match of line.matchAll(/https?:\/\/[^\s<>"'()\]]*[^\s<>"'()\].,;:!?。，；：！？）】」』]/gu)) {
    const start = match.index ?? 0;
    if (start > at) out.push(text(line.slice(at, start)));
    out.push(text(match[0], [linkMark(match[0])]));
    at = start + match[0].length;
  }
  if (at < line.length) out.push(text(line.slice(at)));
  return out;
}

/** The time of the meeting, in the reader's language: "Thu, 27 Nov, 09:00 – 10:00" (a day for an all-day event). */
export function meetingWhen(event: Pick<MeetingEvent, "start_at" | "end_at" | "all_day">, locale: string, timeZone?: string): string {
  const start = new Date(event.start_at);
  if (Number.isNaN(start.getTime())) return "";
  const zone = timeZone ? { timeZone } : {};
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", ...zone });
  if (event.all_day) return day.format(start);
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", ...zone });
  const end = event.end_at ? new Date(event.end_at) : null;
  if (!end || Number.isNaN(end.getTime()) || end <= start) return `${day.format(start)} ${time.format(start)}`;
  const dayKey = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", ...zone });
  // the range as the language writes one ("17:00–18:30", "5:00 – 6:30 PM")
  if (dayKey.format(start) === dayKey.format(end)) return `${day.format(start)} ${time.formatRange(start, end)}`;
  return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", ...zone }).formatRange(start, end);
}

/** How long it is, in the reader's words ("45 分钟", "1 hour, 30 minutes"); "" for an all-day or open-ended event. */
export function meetingLength(event: Pick<MeetingEvent, "start_at" | "end_at" | "all_day">, locale: string): string {
  if (event.all_day || !event.end_at) return "";
  const minutes = Math.round((Date.parse(event.end_at) - Date.parse(event.start_at)) / 60_000);
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  const unit = (value: number, name: "hour" | "minute") => new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "long" }).format(value);
  const parts = [Math.floor(minutes / 60) ? unit(Math.floor(minutes / 60), "hour") : "", minutes % 60 ? unit(minutes % 60, "minute") : ""].filter(Boolean);
  try {
    return new Intl.ListFormat(locale, { type: "unit", style: "long" }).format(parts);
  } catch {
    return parts.join(" ");
  }
}

/** The reader's zone as the page says it ("GMT", "GMT+8"). */
function zoneName(at: Date, locale: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZoneName: "short", ...(timeZone ? { timeZone } : {}) }).formatToParts(at).find((part) => part.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** What the page is made with besides the event: the meeting before's notes and its open to-dos, the AI block. */
export interface MeetingNotesContext {
  /** The notebook the page is in (its links to pages there). */
  readonly notebookId?: string;
  readonly previous?: PreviousNotes | null;
  /** The previous notes' unchecked to-dos (`openActionItems`). */
  readonly carried?: readonly Node[];
  /** How the series repeats, in words ("每周三"); null for a single event. */
  readonly cadence?: string | null;
  /** The AI meeting notes block of this event (idle). */
  readonly aiBlock?: Node;
  /** For tests: the zone the times are said in (default the reader's). */
  readonly timeZone?: string;
  /** The body is a meeting page's notes: its header already says the time and the attendees. */
  readonly inMeetingPage?: boolean;
}

type Section = { readonly word: keyof MeetingNotesWords; readonly as: "text" | "list" | "todo" };

const SECTIONS: Record<Exclude<MeetingKind, "standup">, readonly Section[]> = {
  general: [{ word: "agenda", as: "list" }, { word: "discussion", as: "list" }, { word: "decisions", as: "list" }, { word: "actionItems", as: "todo" }],
  oneOnOne: [{ word: "catchUp", as: "text" }, { word: "discussion", as: "list" }, { word: "followUp", as: "todo" }],
  review: [{ word: "reviewItems", as: "list" }, { word: "conclusions", as: "list" }, { word: "openQuestions", as: "list" }, { word: "actions", as: "todo" }],
  retro: [{ word: "wentWell", as: "list" }, { word: "toImprove", as: "list" }, { word: "actions", as: "todo" }],
  interview: [{ word: "candidate", as: "text" }, { word: "focusAreas", as: "list" }, { word: "assessment", as: "list" }, { word: "decision", as: "text" }],
  client: [{ word: "background", as: "text" }, { word: "needs", as: "list" }, { word: "objections", as: "list" }, { word: "nextSteps", as: "todo" }],
};

/** At most this many people get their own standup round (more: one round for everyone). */
const STANDUP_ROUNDS = 12;

/** The event's people as the page names them: a person mention for an account, else the name or address. */
function attendeeNodes(event: MeetingEvent): Node[][] {
  const seen = new Set<string>();
  const out: Node[][] = [];
  for (const person of event.attendees ?? []) {
    const name = (person.display_name || person.email || "").trim();
    const key = person.user_id || person.email || name;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(person.user_id ? [personMention(person.user_id, name || person.user_id)] : [text(name)]);
  }
  return out;
}

/** The starter body of an event's notes page: header, what carries over, the AI block, the kind's sections. */
export function meetingNotesBody(event: MeetingEvent, words: MeetingNotesWords, locale: string, context: MeetingNotesContext = {}): Node {
  const blocks: Node[] = [];
  const kind = meetingKind(event);

  // the header: the event's facts, then its description as written
  const facts: Node[] = [];
  const when = context.inMeetingPage ? "" : meetingWhen(event, locale, context.timeZone);
  if (when) {
    const length = meetingLength(event, locale);
    const zone = event.all_day ? "" : zoneName(new Date(event.start_at), locale, context.timeZone);
    facts.push(paragraph(label(words.when), text([when, zone].filter(Boolean).join(" ") + (length ? ` (${length})` : ""))));
  }
  if (context.cadence) facts.push(paragraph(label(words.repeats), text(context.cadence)));
  const place = [event.location_name, event.location_address].map((value) => String(value ?? "").trim()).filter(Boolean);
  if (place.length) facts.push(paragraph(label(words.location), ...linked(Array.from(new Set(place)).join(", "))));
  const link = joinableMeetingUrl(event);
  if (link) {
    let host = "";
    try {
      host = new URL(link).host;
    } catch {
      // (joinable: a URL)
    }
    facts.push(paragraph(label(words.meetingLink), text(words.join, [linkMark(link)]), ...(host ? [text(` (${host})`)] : [])));
  }
  const people = attendeeNodes(event);
  if (people.length && !context.inMeetingPage) facts.push(paragraph(label(words.attendees), ...people.flatMap((person, index) => (index ? [text(" "), ...person] : person))));
  const description = String(event.description ?? "").replace(/\r\n?/gu, "\n").trim().slice(0, 20_000);
  const described = description ? description.split("\n").map((line) => paragraph(...linked(line))) : [];
  if (facts.length || described.length) {
    blocks.push({ type: "callout", attrs: { block_id: blockId(), variant: "info" }, content: [...facts, ...described] });
  }

  // what carries over
  const actionSection = kind === "standup" ? null : SECTIONS[kind].find((section) => section.as === "todo") ?? null;
  const carried = context.carried ?? [];
  if (context.previous && context.notebookId) {
    const at = meetingWhen({ start_at: context.previous.startAt, end_at: null, all_day: true }, locale, context.timeZone);
    blocks.push(paragraph(label(words.previous), pageLink(context.notebookId, context.previous.pageId), ...(at ? [text(` · ${at}`)] : [])));
    if (carried.length && !actionSection) blocks.push(heading(words.carriedOver, 3), todos(carried));
  }
  const related = linkedPages(event.description);
  if (related.length) blocks.push(heading(words.related, 3), bullets(related.map((page) => [pageLink(page.notebookId, page.pageId)])));

  if (context.aiBlock) blocks.push(context.aiBlock);

  // the kind's sections
  if (kind === "standup") {
    const round = () => bullets([[label(words.yesterday)], [label(words.today)], [label(words.blockers)]]);
    if (people.length > 1 && people.length <= STANDUP_ROUNDS) {
      for (const person of people) blocks.push(heading("", 3, ...person), round());
    } else {
      blocks.push(round());
    }
  } else {
    for (const section of SECTIONS[kind]) {
      blocks.push(heading(words[section.word]));
      if (section.as === "text") blocks.push(paragraph());
      else if (section.as === "list") blocks.push(bullets());
      else blocks.push(todos(section === actionSection ? carried : []));
    }
  }
  return { type: "doc", content: blocks };
}

function openNotesPage(notebookId: string, pageId: string): void {
  const href = localizedAppHref(`/app/notebooks/${encodeURIComponent(notebookId)}?openPage=${encodeURIComponent(pageId)}`);
  if (!openAppPageHref(href)) window.location.assign(href);
}

/** The meeting before's notes and their open to-dos; nothing when they cannot be read (the page is made anyway). */
async function carryOver(notebookId: string, event: MeetingEvent): Promise<{ previous: PreviousNotes | null; carried: Node[] }> {
  try {
    const previous = await previousMeetingNotes(notebookId, event);
    if (!previous) return { previous: null, carried: [] };
    const page = await apiGet<{ content_json?: unknown }>(`/api/v1/pages/${encodeURIComponent(previous.pageId)}`).catch(() => null);
    return { previous, carried: openActionItems(page?.content_json) };
  } catch {
    return { previous: null, carried: [] };
  }
}

/**
 * Opens the event's notes page, making it first when it has none. Two presses at once (two windows,
 * two devices) end on one page: the server keeps the first link and the second page is removed.
 */
export async function openMeetingNotes(input: {
  readonly notebookId: string;
  readonly event: MeetingEvent;
  readonly existingPageId?: string | null;
  readonly untitled: string;
  readonly words: MeetingNotesWords;
  readonly locale: string;
  /** How the event repeats, in words (`recurrenceCadence`), for the header. */
  readonly cadence?: string | null;
   
  readonly transcribe?: { readonly block: Node; readonly request: (pageId: string) => void };
   
  readonly labels?: Record<string, string>;
}): Promise<string> {
  const { notebookId, event } = input;
  if (input.existingPageId) {
    input.transcribe?.request(input.existingPageId);
    openNotesPage(notebookId, input.existingPageId);
    return input.existingPageId;
  }
  // (a light module: no editor code)
  const meetings = await import("@/lib/mrnote-workspace/meetings/events");
  
  // meetings", linked to the event (its date, attendees) -- which starts at once (JOIN_MAKES_MEETING_PAGE; off: the
  // notes page with a block below, as before)
  if ((input.transcribe || process.env.NEXT_PUBLIC_MRNOTE_WORKSPACE === "1") && meetings.JOIN_MAKES_MEETING_PAGE) {
    
    // with the meeting's block in it, "Join and transcribe" a meeting page): the event's template -- its facts the
    // header does not show, what carries over, the kind's sections -- is the notes part of the page's meeting
    const { emptyMeetingNotes } = await import("@/components/mrnote-workspace/meetings/meetingBlockJson");
    const { previous, carried } = await carryOver(notebookId, event);
    const body = meetingNotesBody(event, input.words, input.locale, { notebookId, previous, carried, cadence: input.cadence ?? null, inMeetingPage: true });
    const notes = (body.content as Node[] | undefined) ?? [];
    const block = emptyMeetingNotes((event.title || "").trim());
    const parts = (block.content as Node[]).map((part) =>
      (part.attrs as { part?: string } | undefined)?.part === "notes" && notes.length ? { ...part, content: notes } : part,
    );
    const pageId = await meetings.meetingPageForEvent(notebookId, event, input.labels, {
      ...block,
      attrs: { ...(block.attrs as Node), event: JSON.stringify(meetings.eventLinkOf(event)) },
      content: parts,
    });
    dispatchNotebookPagesChanged(notebookId);
    input.transcribe?.request(pageId);
    openNotesPage(notebookId, pageId);
    return pageId;
  }
  
  let aiBlock = input.transcribe?.block;
  if (!aiBlock && process.env.NEXT_PUBLIC_MRNOTE_WORKSPACE === "1") {
    const { emptyMeetingNotes } = await import("@/components/mrnote-workspace/meetings/meetingBlockJson");
    const block = emptyMeetingNotes((event.title || "").trim());
    aiBlock = { ...block, attrs: { ...(block.attrs as Node), event: JSON.stringify(meetings.eventLinkOf(event)) } };
  }
  const { previous, carried } = await carryOver(notebookId, event);
  const page = await apiPost<{ id: string }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/pages`, {
    title: (event.title || "").trim() || input.untitled,
    page_type: "document",
    content_json: meetingNotesBody(event, input.words, input.locale, { notebookId, previous, carried, cadence: input.cadence ?? null, aiBlock }),
  });
  const target = meetingNoteTarget(event);
  let pageId = page.id;
  try {
    const linked = await apiPost<{ page_id: string; linked: boolean }>("/api/v1/mrnote-workspace/meeting-notes", {
      notebook_id: notebookId,
      event_id: target.eventId,
      occurrence_start: target.occurrence,
      page_id: page.id,
    });
    if (!linked.linked && linked.page_id !== page.id) {
      pageId = linked.page_id;
      await apiDelete(`/api/v1/pages/${encodeURIComponent(page.id)}`).catch(() => undefined);
    }
  } catch {
    // not remembered (the event gone, the calendar off): the page stands as an ordinary page and opens
  }
  dispatchNotebookPagesChanged(notebookId);
  input.transcribe?.request(pageId);
  openNotesPage(notebookId, pageId);
  return pageId;
}
