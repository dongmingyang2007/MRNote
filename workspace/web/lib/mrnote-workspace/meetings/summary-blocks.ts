/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

import { SAVED_WITHOUT_HISTORY_META } from "@/components/console/editor/native-document/readOnlyTransactionAuthority";
import { MR_MEETING_CITE, MR_MEETING_NOTES, MR_MEETING_PART } from "@/components/mrnote-workspace/meetings/meetingNotesSpecs";
import { MR_MENTION } from "@/components/console/editor/native-document/workspaceObjectNodes";

import type { AgendaItem, MeetingSummary, SummaryPoint, SummaryQuote, SummaryTable } from "./api";

type Json = Record<string, unknown>;

const blockId = () =>
  "b" + (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/gu, "").slice(0, 10) : Math.random().toString(36).slice(2, 12));

const RICH = /\*\*(?<bold>.+?)\*\*|\[(?<label>[^\]\n]{1,200})\]\((?<href>https?:\/\/[^\s)]{1,2000})\)|(?<url>https?:\/\/[^\s<>()\]]*[^\s<>()\].,;:!?。，；：！？）】」』])/gu;

const linkMark = (href: string): Json => ({ type: "link", attrs: { href, target: "_blank", rel: "noopener noreferrer nofollow" } });

/** A point's words as text nodes: **bold**, [label](url) and a bare url as links (server twin: `rich_inline`). */
export function richInline(text: string, marks: Json[] = []): Json[] {
  const out: Json[] = [];
  let at = 0;
  for (const match of text.matchAll(new RegExp(RICH.source, "gu"))) {
    const start = match.index ?? 0;
    if (start > at) out.push(textNode(text.slice(at, start), marks));
    const groups = match.groups ?? {};
    if (groups.bold !== undefined) out.push(...richInline(groups.bold, [...marks, { type: "bold" }]));
    else if (groups.href !== undefined) out.push(textNode(groups.label ?? groups.href, [...marks, linkMark(groups.href)]));
    else if (groups.url !== undefined) out.push(textNode(groups.url, [...marks, linkMark(groups.url)]));
    at = start + match[0].length;
  }
  if (at < text.length) out.push(textNode(text.slice(at), marks));
  return out.filter((node) => node.text);
}

function textNode(text: string, marks: Json[]): Json {
  return marks.length ? { type: "text", text, marks } : { type: "text", text };
}

const mention = (mentionType: "person" | "date", value: string, label: string): Json => ({ type: MR_MENTION, attrs: { mentionType, value, label, remind: "" } });
const cite = (refs: number[]): Json => ({ type: MR_MEETING_CITE, attrs: { refs: refs.slice(0, 8).join(",") } });
const refsOf = (cites: number[] | undefined) => (cites ?? []).filter((ref) => Number.isInteger(ref) && ref >= 0).slice(0, 8);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];





export function dueLabel(due: string, words: string, thisYear = new Date().getFullYear()): string {
  const found = /^(\d{4})-(\d{2})-(\d{2})/u.exec(due);
  if (!found) return due;
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  if (month < 1 || month > 12) return due;
  const otherYear = year !== thisYear;
  if (/[\u3040-\u30ff\u4e00-\u9fff]/u.test(words)) return otherYear ? `${year}年${month}月${day}日` : `${month}月${day}日`;
  if (/[\uac00-\ud7af]/u.test(words)) return otherYear ? `${year}년 ${month}월 ${day}일` : `${month}월 ${day}일`;
  return otherYear ? `${MONTHS[month - 1]} ${day}, ${year}` : `${MONTHS[month - 1]} ${day}`;
}

/** A point's line; a to-do reads "@person task @date" with mentions (so 我的任务 and the calendar list it). */
function pointInline(point: SummaryPoint): Json[] {
  const text = String(point.text ?? "").trim();
  let content: Json[] = text ? richInline(text) : [];
  const assignee = String(point.assignee ?? "").trim();
  if (assignee && content.length) {
    content = point.assignee_id
      ? [mention("person", point.assignee_id, assignee), { type: "text", text: " " }, ...content]
      
      : [{ type: "text", text: `@${assignee}`, marks: [{ type: "bold" }] }, { type: "text", text: " " }, ...content];
  }
  const due = String(point.due ?? "").trim();
  if (due && content.length) content.push({ type: "text", text: " " }, mention("date", due, dueLabel(due, text)));
  const refs = refsOf(point.cites);
  if (refs.length && content.length) content.push(cite(refs));
  return content;
}

const paragraph = (content: Json[]): Json => ({ type: "paragraph", attrs: { block_id: blockId() }, ...(content.length ? { content } : {}) });

function item(point: SummaryPoint, task: boolean): Json {
  const body: Json[] = [paragraph(pointInline(point))];
  const children = (point.children ?? []).filter((child) => pointInline(child).length);
  if (children.length) {
    body.push({
      type: "bulletList",
      attrs: { block_id: blockId() },
      content: children.map((child) => ({ type: "listItem", attrs: { block_id: blockId() }, content: [paragraph(pointInline(child))] })),
    });
  }
  return task
    ? { type: "taskItem", attrs: { block_id: blockId(), checked: false }, content: body }
    : { type: "listItem", attrs: { block_id: blockId() }, content: body };
}

function table(value: SummaryTable): Json | null {
  const columns = (value.columns ?? []).map(String);
  const rows = (value.rows ?? []).filter((row) => row && Array.isArray(row.cells));
  if (columns.length < 2 || !rows.length) return null;
  const cell = (type: string, inline: Json[]): Json => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [paragraph(inline)] });
  const body: Json[] = [{ type: "tableRow", content: columns.map((column) => cell("tableHeader", richInline(column, [{ type: "bold" }]))) }];
  for (const row of rows) {
    const cells = [...row.cells.slice(0, columns.length).map((text) => String(text ?? "")), ...Array(Math.max(0, columns.length - row.cells.length)).fill("")];
    const inlines = cells.map((text) => richInline(text));
    const refs = refsOf(row.cites);
    if (refs.length) {
      let last = 0;
      inlines.forEach((inline, index) => { if (inline.length) last = index; });
      inlines[last] = [...inlines[last], cite(refs)];
    }
    body.push({ type: "tableRow", content: inlines.map((inline) => cell("tableCell", inline)) });
  }
  return { type: "table", attrs: { block_id: blockId() }, content: body };
}

function quote(value: SummaryQuote): Json {
  const inline: Json[] = [{ type: "text", text: `“${String(value.text ?? "").trim()}”` }];
  if (value.speaker) inline.push({ type: "text", text: ` — ${value.speaker}`, marks: [{ type: "italic" }] });
  const refs = refsOf(value.cites);
  if (refs.length) inline.push(cite(refs));
  return { type: "blockquote", attrs: { block_id: blockId() }, content: [paragraph(inline)] };
}

/** The Summary part's blocks (server twin: `document.summary_blocks`): the overview as paragraphs, then each
 * section -- its title (an emoji before it) as a heading, its table, its points as a list (to-dos as a task list)
 * with a second level where they have one, its quotes as quote blocks. Only nodes and marks the editor has. */
export function summaryBlocks(summary: MeetingSummary): Json[] {
  const blocks: Json[] = [];
  for (const point of summary.overview ?? []) {
    const inline = pointInline(point);
    if (inline.length) blocks.push(paragraph(inline));
  }
  for (const section of summary.sections ?? []) {
    const items = (section.items ?? []).filter((entry) => pointInline(entry).length);
    const grid = section.table ? table(section.table) : null;
    const quotes = (section.quotes ?? []).filter((entry) => String(entry?.text ?? "").trim());
    const note = String(section.note ?? "").trim();
    if (!items.length && !grid && !quotes.length && !note) continue;
    const title = String(section.title ?? "").trim();
    const emoji = String(section.emoji ?? "").trim();
    if (title) blocks.push({ type: "heading", attrs: { level: 3, block_id: blockId() }, content: [{ type: "text", text: emoji ? `${emoji} ${title}` : title }] });
    // what the section says when nothing was said for it ("无待办事项"): a line, never a task
    if (note) blocks.push(paragraph(richInline(note)));
    if (grid) blocks.push(grid);
    if (items.length) {
      const task = section.kind === "action_items";
      blocks.push({ type: task ? "taskList" : "bulletList", attrs: { block_id: blockId() }, content: items.map((entry) => item(entry, task)) });
    }
    blocks.push(...quotes.map(quote));
  }
  return blocks.length ? blocks : [paragraph([])];
}

/** Where the block of this recording is in the document (null: not in this page). */
export function findMeetingBlock(doc: ProseMirrorNode, meetingId: string): { pos: number; node: ProseMirrorNode } | null {
  let found: { pos: number; node: ProseMirrorNode } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.type.name === MR_MEETING_NOTES) {
      if (String(node.attrs.meetingId || "") === meetingId) found = { pos, node };
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Writes `summary` (version `version`) into the block: its Summary part replaced, the notes untouched, in
 * one step of Undo. False when the block is gone or already holds that version.
 */
export function applyMeetingSummary(editor: Editor, input: { meetingId: string; summary: MeetingSummary; version: number; template: string }): boolean {
  if (editor.isDestroyed) return false;
  const found = findMeetingBlock(editor.state.doc, input.meetingId);
  if (!found || Number(found.node.attrs.summaryVersion || 0) >= input.version) return false;
  const schema = editor.schema;
  const partType = schema.nodes[MR_MEETING_PART];
  if (!partType) return false;
  let summaryPart: ProseMirrorNode;
  try {
    summaryPart = schema.nodeFromJSON({ type: MR_MEETING_PART, attrs: { part: "summary" }, content: summaryBlocks(input.summary) });
    summaryPart.check();
  } catch {
    return false;
  }
  let notes: ProseMirrorNode | null = null;
  found.node.forEach((child) => {
    if (child.type === partType && child.attrs.part === "notes") notes = child;
  });
  let notesPart = notes ?? partType.createAndFill({ part: "notes" });
  if (!notesPart) return false;
  
  // 待改进 / 行动 left blank under a written summary; the server's write does the same, document.with_summary)
  try {
    const json = notesPart.toJSON() as { content?: unknown[] };
    const kept = withoutEmptySections(json.content ?? []);
    if (kept.length !== (json.content ?? []).length) {
      notesPart = schema.nodeFromJSON({ ...json, content: kept.length ? kept : [{ type: "paragraph" }] });
    }
  } catch {
    // (the notes as they are)
  }
  const replaced = found.node.type.create(
    { ...found.node.attrs, summaryVersion: input.version, status: "done", template: input.template },
    [summaryPart, notesPart],
    found.node.marks,
  );
  const tr = editor.state.tr.replaceWith(found.pos, found.pos + found.node.nodeSize, replaced);
  // a calendar notes page made as a document: its template's empty sections after the meeting too (top level only)
  const doc = tr.doc;
  const blockEnd = found.pos + replaced.nodeSize;
  if (tr.doc.resolve(found.pos).depth === 0 && blockEnd < doc.content.size) {
    const after: unknown[] = [];
    doc.nodesBetween(blockEnd, doc.content.size, (node, pos) => {
      if (pos >= blockEnd) after.push(node.toJSON());
      return false;
    });
    const kept = withoutEmptySections(after);
    if (kept.length !== after.length) {
      try {
        const fragment = schema.nodeFromJSON({ type: "doc", content: kept.length ? kept : [{ type: "paragraph" }] }).content;
        tr.replaceWith(blockEnd, doc.content.size, fragment);
      } catch {
        // (the page as it is)
      }
    }
  }
  editor.view.dispatch(tr);
  return true;
}

type JsonNode = { type?: string; attrs?: { level?: number }; content?: unknown[]; text?: string };

function jsonText(node: unknown): string {
  const value = node as JsonNode;
  if (!value || typeof value !== "object") return "";
  if (typeof value.text === "string") return value.text;
  return (value.content ?? []).map(jsonText).join("");
}

const EMPTY_KINDS = new Set(["paragraph", "bulletList", "orderedList", "taskList", "listItem", "taskItem"]);

/** The blocks without a heading whose section holds nothing but empty blocks (a template's blank bullet or to-do). */
export function withoutEmptySections(nodes: readonly unknown[]): unknown[] {
  const out: unknown[] = [];
  const level = (node: unknown) => Number((node as JsonNode).attrs?.level ?? 1);
  const isHeading = (node: unknown) => (node as JsonNode)?.type === "heading";
  for (let at = 0; at < nodes.length; ) {
    const node = nodes[at];
    if (isHeading(node)) {
      let end = at + 1;
      while (end < nodes.length && !(isHeading(nodes[end]) && level(nodes[end]) <= level(node))) end += 1;
      const body = nodes.slice(at + 1, end);
      if (!body.some(isHeading) && body.every((child) => EMPTY_KINDS.has(String((child as JsonNode)?.type)) && !jsonText(child).trim())) {
        at = end;
        continue;
      }
    }
    out.push(node);
    at += 1;
  }
  return out;
}

/** The block's attributes changed by the window (state written as it goes), out of Undo. */
export function setMeetingAttrs(editor: Editor, meetingId: string | null, pos: number | null, attrs: Record<string, unknown>): boolean {
  if (editor.isDestroyed) return false;
  let target: { pos: number; node: ProseMirrorNode } | null = null;
  if (meetingId) target = findMeetingBlock(editor.state.doc, meetingId);
  if (!target && pos !== null) {
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name === MR_MEETING_NOTES) target = { pos, node };
  }
  if (!target) return false;
  const next = { ...target.node.attrs, ...attrs };
  if (Object.keys(attrs).every((key) => target!.node.attrs[key] === attrs[key])) return false;
  // out of Undo, yet the document's to save (as a copied button's id: without the mark a collaborative page
  // treats the write as the view's own upkeep and never saves it)
  editor.view.dispatch(editor.state.tr.setNodeMarkup(target.pos, undefined, next).setMeta("addToHistory", false).setMeta(SAVED_WITHOUT_HISTORY_META, true));
  return true;
}


/** An agenda's lines as the notes write them: "10:00–10:05  开场：评审目标 (5 min) · 刘总". */
export function agendaLines(items: readonly AgendaItem[], locale: string): string[] {
  let minutes: (value: number) => string;
  try {
    const format = new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" });
    minutes = (value) => format.format(value);
  } catch {
    minutes = (value) => `${value} min`;
  }
  return items.map((item) =>
    [item.from && item.to ? `${item.from}–${item.to}  ` : "", item.title, ` (${minutes(item.minutes)})`, item.owner ? ` · ${item.owner}` : ""].join(""),
  );
}

/**
 * The drafted agenda put in the meeting block's notes (at `pos`): under the notes' own agenda heading when they
 * have one (what was under it before is replaced: an empty template section, or an agenda drafted before), else as
 * a new section at the head of the notes. The person's change: in Undo.
 */
export function insertMeetingAgenda(editor: Editor, pos: number, heading: string, lines: readonly string[]): boolean {
  if (editor.isDestroyed || !lines.length) return false;
  const block = editor.state.doc.nodeAt(pos);
  if (!block || block.type.name !== MR_MEETING_NOTES) return false;
  let notesAt = -1;
  let notes: ProseMirrorNode | null = null;
  block.forEach((child, offset) => {
    if (child.type.name === MR_MEETING_PART && child.attrs.part === "notes") {
      notes = child;
      notesAt = pos + 1 + offset;
    }
  });
  if (!notes || notesAt < 0) return false;
  const notesNode = notes as ProseMirrorNode;
  let section: ProseMirrorNode;
  try {
    section = editor.schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: heading }] },
        { type: "orderedList", content: lines.map((line) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: line }] }] })) },
      ],
    });
  } catch {
    return false;
  }
  // the notes' own agenda section: its heading and what follows it up to the next heading of its level or above
  let from = -1;
  let to = -1;
  let level = 0;
  notesNode.forEach((child, offset) => {
    const at = notesAt + 1 + offset;
    if (from < 0 && child.type.name === "heading" && child.textContent.trim() === heading.trim()) {
      from = at;
      level = Number(child.attrs.level || 2);
      to = at + child.nodeSize;
      return;
    }
    if (from >= 0 && to === at) {
      if (child.type.name === "heading" && Number(child.attrs.level || 2) <= level) return;
      to = at + child.nodeSize;
    }
  });
  const onlyEmpty = notesNode.childCount === 1 && !notesNode.textContent.trim() && notesNode.firstChild?.type.name === "paragraph";
  const tr = from >= 0
    ? editor.state.tr.replaceWith(from, to, section.content)
    : onlyEmpty
      ? editor.state.tr.replaceWith(notesAt + 1, notesAt + notesNode.nodeSize - 1, section.content)
      : editor.state.tr.insert(notesAt + 1, section.content);
  editor.view.dispatch(tr);
  return true;
}
