"use client";













/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { Extension, type AnyExtension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Slice } from "@tiptap/pm/model";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@tiptap/pm/view";
import { createRoot, type Root } from "react-dom/client";

import { documentHostAddress } from "@/components/console/editor/native-document/object-graph/documentHost";
import { openObjectPicker } from "@/components/console/editor/native-document/object-graph/objectPicker";
import { toast } from "@/hooks/use-toast";
import { apiDelete, apiPost } from "@/lib/api";
import { openAppPageHref } from "@/lib/answer-citation-links";
import { localizedAppHref } from "@/lib/chat-memory";
import { dispatchNotebookPagesChanged } from "@/lib/notebook-events";
import type { MeetingSummary } from "@/lib/mrnote-workspace/meetings/api";
import { eventLinkOf, linkPageEvent, readEventLink } from "@/lib/mrnote-workspace/meetings/events";
import {
  MEETING_SCHEDULE_TO_CALENDAR, deleteCalendarEvent, guestsOfNames, linkOfEvent, meetingGuests, meetingMembers, meetingRange, peopleOfEvent, peopleOfNames,
  readCalendarEvent, scheduleFailureKey, wallTime, writeMeetingEvent, type MeetingPerson,
} from "@/lib/mrnote-workspace/meetings/schedule";
import { nextHalfHour } from "./MeetingPageChrome";
import type { MeetingEvent } from "@/lib/mrnote-workspace/workspace/meeting-notes";
import { MEETING_INLINE_PROMOTES, MEETING_INSERT_MAKES_PAGE, MEETINGS_AS_PAGES, localNow, meetingLabels, meetingPagesApi, type MeetingPageInfo } from "@/lib/mrnote-workspace/meetings/pages";
import type { MeetingTab } from "@/lib/mrnote-workspace/meetings/state";
import { applyMeetingSummary, insertMeetingAgenda, setMeetingAttrs } from "@/lib/mrnote-workspace/meetings/summary-blocks";
import { pageAddress, parseObjectAddress } from "@/lib/workspace-objects/address";
import { registerInsertItems, type InsertContext, type InsertItem } from "@/lib/workspace-objects/insert-registry";

import { MeetingNotesPanel } from "./MeetingNotesPanel";
import { MeetingPanelBoundary } from "./MeetingPanelBoundary";
import type { MeetingMode } from "./MeetingPageChrome";
import { meetingLocale, meetingTranslator, withMeetingIntl } from "./meetingWords";
import { MEETING_CITE_EVENT, MR_MEETING_NOTES, MR_MEETING_PART, MrMeetingCiteSpec, MrMeetingNotesSpec, MrMeetingPartSpec, citeRefs, emptyMeetingNotes, type MrMeetingNotesAttrs } from "./meetingNotesSpecs";
import { meetingBlockWanted, meetingIntentFor, takeMeetingIntent } from "./meetingIntent";

import "./meetingNotes.css";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface MeetingNotesRuntime {
  translate: Translate;
  getLocale(): string;
  /** A guest, a print surface: the block is read, nothing is recorded. */
  interactive: boolean;
  pageId(editorDom: Element | null): string | null;
  notebookId(editorDom: Element | null): string | null;
}

export { MEETING_CITE_EVENT };
const MEETING_REFRESH_EVENT = "mrai:meeting-refresh";
const windowId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));
const WINDOW_ID = typeof window !== "undefined" ? windowId() : "server";

class MeetingNotesView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private chrome: HTMLElement;
  private transcript: HTMLElement;
  private footer: HTMLElement;
  private root: Root;
  /** Where the block is (CONTRACTS 15.3.1): known once the page's meeting header is read. */
  private mode: MeetingMode = "inline";
  private meeting: MeetingPageInfo | null = null;
  private meetingFor: string | null = null;
  /** Gone from the editor: an answer arriving later (the meeting's header) draws nothing (its root is unmounted). */
  private destroyed = false;
  /** The block's event has been read once since it was drawn (followEvent). */
  private followed = false;
  private tab: MeetingTab | null = null;
  private highlight: number[] = [];

  constructor(
    private node: ProseMirrorNode,
    private view: EditorView,
    private getPos: () => number | undefined,
    private editor: Editor,
    private runtime: MeetingNotesRuntime,
  ) {
    this.dom = document.createElement("div");
    this.dom.className = "mr-meeting";
    this.dom.setAttribute("data-mr-meeting", "");
    this.dom.dataset.testid = "meeting-notes-block";
    this.chrome = document.createElement("div");
    this.chrome.className = "mr-meeting__chrome";
    this.chrome.contentEditable = "false";
    this.chrome.setAttribute("data-mr-mount-boundary", "meeting");
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "mr-meeting__parts";
    this.transcript = document.createElement("div");
    this.transcript.className = "mr-meeting__transcript";
    this.transcript.contentEditable = "false";
    this.transcript.setAttribute("data-mr-mount-boundary", "meeting");
    this.footer = document.createElement("div");
    this.footer.className = "mr-meeting__footer";
    this.footer.contentEditable = "false";
    this.footer.setAttribute("data-mr-mount-boundary", "meeting");
    this.dom.append(this.chrome, this.contentDOM, this.transcript, this.footer);
    this.dom.addEventListener(MEETING_CITE_EVENT, this.onCite as EventListener);
    // the editor turns editable after the view is made (a shared page once it is in step): draw again then
    this.dom.addEventListener(MEETING_REFRESH_EVENT, this.refresh);
    this.root = createRoot(this.chrome);
    this.render();
    this.readMeeting();
    void this.followEvent();
  }

  private refresh = () => {
    this.readMeeting();
    this.render();
    // (a shared page turns editable after its room is in step: the block's event is read then)
    void this.followEvent();
  };

  /** A meeting embedded elsewhere is drawn by a synced block's editor (its DOM says so). */
  private embedded(): boolean {
    return this.view.dom.classList.contains("mr-synced-block");
  }

  private words() {
    return meetingTranslator(this.view.dom, this.runtime.translate);
  }

  /**
   * Is this block its meeting's page (its own block there: "page"), that page embedded here ("embedded"), or a block
   * typed into an ordinary page ("inline")? The page's meeting header says (null: not a meeting's page).
   */
  private readMeeting(fresh = false): void {
    if (!MEETINGS_AS_PAGES) return;
    const pageId = this.runtime.pageId(this.view.dom);
    if (!pageId) return;
    if (!fresh && this.meetingFor === pageId) return;
    this.meetingFor = pageId;
    void meetingPagesApi.info(pageId, fresh).then((info) => {
      if (this.meetingFor !== pageId) return;
      const own = !!info && (!info.block?.block_id || !this.node.attrs.block_id || info.block.block_id === this.node.attrs.block_id);
      this.meeting = own ? info : null;
      this.mode = own ? (this.embedded() ? "embedded" : "page") : "inline";
      this.dom.dataset.meetingMode = this.mode;
      this.render();
    }, () => undefined);
  }

  private patchMeeting = async (patch: { title?: string; date?: string; attendees?: string }) => {
    const pageId = this.meeting?.page_id;
    if (!pageId) return;
    this.meeting = await meetingPagesApi.update(pageId, patch);
    if (patch.title !== undefined) dispatchNotebookPagesChanged(this.meeting.notebook_id);
    this.render();
  };

  /** 关联日历: an inline block keeps the event in its own attribute; a meeting page links it (its date, attendees too). */
  private linkEvent = async (event: MeetingEvent | null) => {
    const t = this.words();
    if (this.mode === "inline" || !this.meeting) {
      this.userAttrs({ event: event ? JSON.stringify(eventLinkOf(event)) : "" });
      return;
    }
    try {
      this.meeting = await linkPageEvent(this.meeting.page_id, event);
      this.render();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      toast({ title: t(code === "meeting_event_has_notes" ? "mrnoteWorkspace.meeting.error.eventHasNotes" : "mrnoteWorkspace.meeting.error.linkEvent") });
    }
  };

  /**
   * Its time and attendees set on the meeting: its calendar event made (or changed) through the calendar's own API, then
   * held as the meeting's -- an inline block's `event` attribute (out of Undo: the calendar has no undo), a meeting
   * page's link (its row then follows the event, on the server). CONTRACTS 15.3.1 v1.3.
   */
  private schedule = async (patch: { start?: string; end?: string; allDay?: boolean; people?: MeetingPerson[] }) => {
    const t = this.words();
    const inline = this.mode === "inline" || !this.meeting;
    const link = inline ? readEventLink(this.node.attrs.event) : null;
    const notebookId = this.runtime.notebookId(this.view.dom);
    const known = notebookId ? await meetingMembers(notebookId) : [];
    const self = known.find((person) => person.isSelf)?.userId ?? null;
    const heldAllDay = inline ? !!link?.allDay : !!this.meeting?.event?.all_day;
    const allDay = patch.allDay ?? heldAllDay;
    const heldStart = inline ? (link?.allDay ? link.start ?? "" : wallTime(link?.start)) : this.meeting?.date ?? "";
    const heldEnd = inline ? (link?.allDay ? link.end ?? "" : wallTime(link?.end)) : wallTime(this.meeting?.event?.end_at);
    const fresh = nextHalfHour();
    let start = patch.start ?? (heldStart || fresh.start);
    let end = patch.end ?? (heldEnd || (patch.start ? "" : fresh.end)) ?? "";
    if (allDay) {
      start = start.slice(0, 10);
      end = (end || start).slice(0, 10);
    } else {
      if (start.length === 10) start = `${start}T09:00`;
      if (!end || end.length === 10) end = localNow(new Date(new Date(start).getTime() + 3_600_000));
      
      const range = meetingRange(start.slice(0, 10), start.slice(11, 16), end.slice(11, 16), end.slice(0, 10));
      start = range.start;
      end = range.end;
    }
    const names = inline ? link?.attendees ?? [] : (this.meeting?.attendees ?? "").split(",").map((name) => name.trim()).filter(Boolean);
    const people = patch.people
      ?? (inline ? link?.people : this.meeting?.event ? peopleOfEvent(this.meeting.event) : undefined)
      ?? peopleOfNames(names, known);
    const title = (inline ? String(this.node.attrs.title || "") : this.meeting?.title || "") || t("mrnoteWorkspace.meeting.title.new");
    try {
      const event = await writeMeetingEvent(inline ? link?.id ?? null : this.meeting?.event?.id ?? null, { title, start, end, people, allDay }, self);
      // guests by address alone stay on the meeting (the calendar invites MR accounts only)
      const guests = patch.people ? meetingGuests(patch.people) : inline ? link?.guests ?? [] : guestsOfNames(names);
      if (inline) {
        this.attrsPatch({ event: JSON.stringify({ ...linkOfEvent(event, link?.occurrence ?? ""), ...(guests.length ? { guests } : {}) }) });
      } else if (this.meeting) {
        this.meeting = this.meeting.event ? await meetingPagesApi.info(this.meeting.page_id, true) ?? this.meeting : await linkPageEvent(this.meeting.page_id, event);
        const listed = [...peopleOfEvent(event).map((person) => person.name), ...guests.map((guest) => guest.email ?? guest.name)].join(", ");
        if (this.meeting && listed !== this.meeting.attendees) this.meeting = await meetingPagesApi.update(this.meeting.page_id, { attendees: listed });
        this.render();
      }
    } catch (error) {
      
      toast({ title: t("mrnoteWorkspace.meeting.error.schedule"), description: t(`mrnoteWorkspace.meeting.${scheduleFailureKey(error)}`) });
    }
  };

  /** An inline block's event changed in the calendar (its time, its people) or gone from it: the block follows. */
  private followEvent = async () => {
    const link = readEventLink(this.node.attrs.event);
    if (!MEETING_SCHEDULE_TO_CALENDAR || !link || this.followed || this.mode !== "inline" || !this.runtime.interactive || !this.view.editable) return;
    this.followed = true;
    try {
      const event = await readCalendarEvent(link.id);
      if (this.destroyed) return;
      if (!event) {
        this.attrsPatch({ event: "" });
        return;
      }
      const now = { ...linkOfEvent(event, link.occurrence), ...(link.guests?.length ? { guests: link.guests } : {}) };
      // (a new id too: the event moved in the calendar is its successor row)
      if (now.id !== link.id || now.start !== link.start || now.end !== link.end || now.title !== link.title || now.attendees.join("|") !== link.attendees.join("|")) {
        this.attrsPatch({ event: JSON.stringify(now) });
      }
    } catch {
      // offline: the next open follows
    }
  };

  /** 已归档到: the meeting page filed in another table-database of its notebook. */
  private refile = async (databaseId: string) => {
    const t = this.words();
    if (!this.meeting) return;
    try {
      this.meeting = await apiPost<MeetingPageInfo>(`/api/v1/mrnote-workspace/meeting-pages/${encodeURIComponent(this.meeting.page_id)}/refile`, { database_id: databaseId });
      dispatchNotebookPagesChanged(this.meeting.notebook_id);
      this.render();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      toast({ title: t(code === "meeting_target_lacks_column" ? "mrnoteWorkspace.meeting.error.refileColumns" : "mrnoteWorkspace.meeting.error.refile") });
    }
  };

  private partText = (part: "summary" | "notes"): string => {
    let text = "";
    this.node.forEach((child) => {
      if (child.type.name === MR_MEETING_PART && child.attrs.part === part) text = child.textBetween(0, child.content.size, "\n", " ");
    });
    return text;
  };

  /** "以全页打开": the meeting's page in a window of its own; a block typed in before meetings were pages is made one. */
  private openPage = async () => {
    const t = this.words();
    if (this.mode !== "inline" && this.meeting) {
      openMeetingPage(this.meeting.notebook_id, this.meeting.page_id);
      return;
    }
    const pos = this.getPos();
    const hostPage = this.runtime.pageId(this.view.dom);
    const notebookId = this.runtime.notebookId(this.view.dom);
    if (typeof pos !== "number" || !hostPage || !notebookId || !this.view.editable || !MEETINGS_AS_PAGES || !MEETING_INLINE_PROMOTES) return;
    try {
      const made = await meetingPagesApi.promote({
        host_page_id: hostPage,
        block: this.node.toJSON() as Record<string, unknown>,
        labels: meetingLabels(t, meetingLocale(this.view.dom, this.runtime.getLocale())),
      });
      // the block is now the meeting's page, embedded where it was: one step (its words are on the page now)
      const at = this.getPos();
      const current = typeof at === "number" ? this.view.state.doc.nodeAt(at) : null;
      if (typeof at === "number" && current?.type.name === MR_MEETING_NOTES) {
        const embedType = this.view.state.schema.nodes.mrCoedit;
        if (embedType) this.view.dispatch(this.view.state.tr.replaceWith(at, at + current.nodeSize, embedType.create({ address: made.address, kind: "page" })));
      }
      dispatchNotebookPagesChanged(notebookId);
      openMeetingPage(made.notebook_id, made.page_id);
    } catch {
      toast({ title: t("mrnoteWorkspace.meeting.error.openPage") });
    }
  };

  private deleteMeeting = async (withEvent = false) => {
    const t = this.words();
    
    const eventId = this.mode === "inline" || !this.meeting ? readEventLink(this.node.attrs.event)?.id : this.meeting.event?.id;
    if (withEvent && eventId) await deleteCalendarEvent(eventId).catch(() => toast({ title: t("mrnoteWorkspace.meeting.error.schedule") }));
    if (this.mode === "inline" || !this.meeting) {
      const pos = this.getPos();
      if (typeof pos === "number" && this.view.editable) this.view.dispatch(this.view.state.tr.delete(pos, pos + this.node.nodeSize).setMeta(MEETING_REMOVE_META, true));
      return;
    }
    const meeting = this.meeting;
    try {
      if (this.mode === "embedded") removeEmbedOf(this.view.dom, meeting);
      await apiDelete(`/api/v1/mrnote-workspace/meeting-pages/${encodeURIComponent(meeting.page_id)}`);
      dispatchNotebookPagesChanged(meeting.notebook_id);
      toast({ title: t("mrnoteWorkspace.meeting.deleted") });
      if (this.mode === "page" && meeting.filed) openMeetingPage(meeting.notebook_id, meeting.filed.page_id);
    } catch {
      toast({ title: t("mrnoteWorkspace.meeting.error.delete") });
    }
  };

  private onCite = (event: CustomEvent<{ refs: number[] }>) => {
    this.highlight = event.detail?.refs ?? [];
    this.setTab("transcript");
  };

  setTab = (tab: MeetingTab) => {
    if (this.tab === tab && this.dom.dataset.tab === tab) return;
    this.tab = tab;
    this.dom.dataset.tab = tab;
    if (tab !== "transcript") this.highlight = [];
    this.render();
  };

  /** The tab follows a caret moved into a hidden part. */
  revealPart(part: "summary" | "notes"): void {
    if (this.tab !== part) this.setTab(part);
  }

  private attrsPatch = (patch: Partial<MrMeetingNotesAttrs>) => {
    const pos = this.getPos();
    setMeetingAttrs(this.editor, (this.node.attrs.meetingId as string) || null, typeof pos === "number" ? pos : null, patch);
  };

  private userAttrs = (patch: Partial<MrMeetingNotesAttrs>) => {
    const pos = this.getPos();
    if (typeof pos !== "number" || !this.view.editable) return;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current || current.type.name !== MR_MEETING_NOTES) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...patch }));
  };

  private insertAgenda = (heading: string, lines: readonly string[]): boolean => {
    const pos = this.getPos();
    return typeof pos === "number" && insertMeetingAgenda(this.editor, pos, heading, lines);
  };

  private apply = (summary: MeetingSummary, version: number, template: string) =>
    applyMeetingSummary(this.editor, { meetingId: String(this.node.attrs.meetingId || ""), summary, version, template });

  private pickTemplate = async (): Promise<{ id: string; title: string } | null> => {
    const pageId = this.runtime.pageId(this.view.dom);
    const notebookId = this.runtime.notebookId(this.view.dom);
    if (!pageId || !notebookId) return null;
    const pick = await openObjectPicker({
      ownerDocument: this.view.dom.ownerDocument,
      host: pageAddress(notebookId, pageId),
      translate: this.runtime.translate,
      title: this.runtime.translate("mrnoteWorkspace.meeting.template.pickPage"),
      modes: ["link"],
      defaultMode: "link",
      pagesOnly: true,
      request: { editors: ["document"] },
    });
    const address = pick ? parseObjectAddress(pick.address) : null;
    return address ? { id: address.pageId, title: pick?.title ?? "" } : null;
  };

  private render(): void {
    if (this.destroyed) return;
    const editable = this.runtime.interactive && this.view.editable;
    if (this.tab) this.dom.dataset.tab = this.tab;
    const t = this.words();
    this.root.render(withMeetingIntl(this.view.dom,
      <MeetingPanelBoundary t={t}>
        <MeetingNotesPanel
          attrs={this.node.attrs as MrMeetingNotesAttrs}
          editable={editable}
          pageId={this.runtime.pageId(this.view.dom)}
          t={t}
          locale={meetingLocale(this.view.dom, this.runtime.getLocale())}
          mode={this.mode}
          meeting={this.meeting}
          onMeetingPatch={this.patchMeeting}
          onOpenPage={() => void this.openPage()}
          onDelete={(withEvent) => void this.deleteMeeting(withEvent)}
          onSchedule={MEETING_SCHEDULE_TO_CALENDAR ? (patch) => void this.schedule(patch) : undefined}
          notebookId={this.runtime.notebookId(this.view.dom)}
          partText={this.partText}
          insertAgenda={this.insertAgenda}
          footerHost={this.footer}
          canOpenPage={this.mode !== "page" && (this.mode !== "inline" || MEETING_INLINE_PROMOTES)}
          onEvent={(event) => void this.linkEvent(event)}
          onRefile={this.mode === "page" ? (id) => void this.refile(id) : undefined}
          tab={this.tab}
          onTab={this.setTab}
          transcriptHost={this.transcript}
          highlight={this.highlight}
          onAttrs={this.attrsPatch}
          onUserAttrs={this.userAttrs}
          applySummary={this.apply}
          pickTemplatePage={this.pickTemplate}
          windowId={WINDOW_ID}
          autoStart={this.view.editable && meetingIntentFor(this.runtime.pageId(this.view.dom), this.node.attrs.meetingId as string)}
          onAutoStarted={() => takeMeetingIntent(this.runtime.pageId(this.view.dom), this.node.attrs.meetingId as string)}
        />
      </MeetingPanelBoundary>,
    ));
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    const changed = node.attrs !== this.node.attrs;
    this.node = node;
    if (changed) this.render();
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target as Node | null;
    return !!target && (this.chrome.contains(target) || this.transcript.contains(target) || this.footer.contains(target));
  }

  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }): boolean {
    if (mutation.type === "selection") return false;
    const target = mutation.target;
    if (this.chrome.contains(target) || this.transcript.contains(target) || this.footer.contains(target)) return true;
    return mutation.type === "attributes" && target === this.dom;
  }

  destroy(): void {
    this.destroyed = true;
    this.dom.removeEventListener(MEETING_CITE_EVENT, this.onCite as EventListener);
    this.dom.removeEventListener(MEETING_REFRESH_EVENT, this.refresh);
    const root = this.root;
    // unmounting inside the editor's own update is not allowed by React: after it
    queueMicrotask(() => root.unmount());
  }
}

function citeView(runtime: MeetingNotesRuntime) {
  return ({ node }: { node: ProseMirrorNode }): NodeView => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mr-meeting__cite";
    button.contentEditable = "false";
    button.setAttribute("data-mr-meeting-cite", "");
    const refs = citeRefs(node.attrs.refs);
    button.textContent = refs.length ? String(refs[0] + 1) : "·";
    button.title = runtime.translate("mrnoteWorkspace.meeting.cite.label", { n: refs.map((ref) => ref + 1).join(", ") });
    button.setAttribute("aria-label", button.title);
    button.dataset.testid = "meeting-cite";
    const onPress = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      button.dispatchEvent(new CustomEvent(MEETING_CITE_EVENT, { bubbles: true, detail: { refs } }));
    };
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", onPress);
    return {
      dom: button,
      ignoreMutation: () => true,
      stopEvent: (event) => event.type === "click" || event.type === "mousedown",
    };
  };
}

/** Kill switch (on): what is typed or pasted onto a selected meeting block goes into its notes, never in its place. */
export const MEETING_BLOCK_KEPT = true;

/** A transaction's meta that says the meeting block's removal is meant (its settings menu's 删除). */
export const MEETING_REMOVE_META = "mrMeetingRemove";

function selectedMeeting(state: EditorState): { pos: number; node: ProseMirrorNode } | null {
  const selection = state.selection;
  return selection instanceof NodeSelection && selection.node.type.name === MR_MEETING_NOTES ? { pos: selection.from, node: selection.node } : null;
}

/** The end of the selected meeting block's Notes part: where what was typed onto the block goes. */
function notesEnd(state: EditorState, meeting: { pos: number; node: ProseMirrorNode }): number | null {
  let at: number | null = null;
  meeting.node.forEach((part, offset) => {
    if (part.type.name === MR_MEETING_PART && part.attrs.part === "notes") at = meeting.pos + 1 + offset + part.nodeSize - 2;
  });
  return at;
}

function intoNotes(state: EditorState, meeting: { pos: number; node: ProseMirrorNode }): Transaction | null {
  const end = notesEnd(state, meeting);
  if (end === null) return null;
  try {
    return state.tr.setSelection(TextSelection.near(state.doc.resolve(end), -1));
  } catch {
    return null;
  }
}

function meetingCount(doc: ProseMirrorNode): number {
  let count = 0;
  doc.descendants((node) => {
    if (node.type.name === MR_MEETING_NOTES) count += 1;
    return node.type.name !== MR_MEETING_NOTES;
  });
  return count;
}








export function meetingBlockKept(): Plugin {
  return new Plugin({
    key: new PluginKey("mrMeetingBlockKept"),
    filterTransaction(tr, state) {
      if (!MEETING_BLOCK_KEPT || !tr.docChanged || tr.getMeta(MEETING_REMOVE_META) || tr.getMeta("history$") || tr.getMeta("addToHistory") === false) return true;
      if (!selectedMeeting(state)) return true;
      const inserts = tr.steps.some((step) => {
        const slice = (step as unknown as { slice?: Slice }).slice;
        return !!slice && slice.content.size > 0;
      });
      return !(inserts && meetingCount(tr.doc) < meetingCount(state.doc));
    },
    props: {
      handleTextInput(view, _from, _to, text) {
        const meeting = MEETING_BLOCK_KEPT ? selectedMeeting(view.state) : null;
        if (!meeting) return false;
        const moved = intoNotes(view.state, meeting);
        if (!moved) return true;
        view.dispatch(moved.insertText(text).scrollIntoView());
        return true;
      },
      handlePaste(view, _event, slice) {
        const meeting = MEETING_BLOCK_KEPT ? selectedMeeting(view.state) : null;
        if (!meeting) return false;
        const moved = intoNotes(view.state, meeting);
        if (moved) view.dispatch(moved.replaceSelection(slice).scrollIntoView());
        return true;
      },
      handleKeyDown(view, event) {
        const meeting = MEETING_BLOCK_KEPT ? selectedMeeting(view.state) : null;
        if (!meeting || event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
        const moved = intoNotes(view.state, meeting);
        if (moved) view.dispatch(moved.scrollIntoView());
        return true;
      },
      handleDOMEvents: {
        // an IME composition starting on the selected block (Chinese, Japanese input): its words go into the Notes too
        compositionstart(view) {
          const meeting = MEETING_BLOCK_KEPT ? selectedMeeting(view.state) : null;
          if (!meeting) return false;
          const moved = intoNotes(view.state, meeting);
          if (moved) view.dispatch(moved);
          return false;
        },
      },
    },
  });
}





export function notesPlaceholder(runtime: Pick<MeetingNotesRuntime, "translate">): Plugin {
  let words: ((key: string) => string) | null = null;
  return new Plugin({
    key: new PluginKey("mrMeetingNotesPlaceholder"),
    view(view) {
      words = meetingTranslator(view.dom, runtime.translate);
      return { update(next) { words = meetingTranslator(next.dom, runtime.translate); } };
    },
    props: {
      decorations(state) {
        const t = words ?? runtime.translate;
        const K = (key: string) => t(`mrnoteWorkspace.meeting.${key}`);
        const pieces = [K("tips.title"), `1. ${K("tips.start")}`, `2. ${K("tips.notes")}`, `3. ${K("tips.stop")}`];
        // (no space after a full-width stop or colon: "使用方法：1. …。2. …")
        const text = pieces.reduce((all, piece) => (!all ? piece : /[。：:！？]$/u.test(all) ? all + piece : `${all} ${piece}`), "");
        // a block past its start (a microphone refused, a recording made): its button is no longer 开始转写, so the
        
        const started = K("tips.notes");
        let status = "";
        const found: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (node.type.name === MR_MEETING_NOTES) status = String(node.attrs.status || "");
          if (node.type.name !== MR_MEETING_PART) return node.type.name !== "paragraph";
          if (node.attrs.part !== "notes" || node.textContent.trim() || node.childCount !== 1) return false;
          const line = node.firstChild;
          if (line && line.type.name === "paragraph" && line.content.size === 0) {
            found.push(Decoration.node(pos + 1, pos + 1 + line.nodeSize, { class: "mr-meeting__placeholder", "data-placeholder": !status || status === "idle" ? text : started }));
          }
          return false;
        });
        return found.length ? DecorationSet.create(state.doc, found) : null;
      },
    },
  });
}

const followKey = new PluginKey("mrMeetingTabFollowsCaret");

/** The caret moved into the Summary or Notes part of a block whose tab hides it: that tab is shown. */
function tabFollowsCaret(runtime: MeetingNotesRuntime): Plugin {
  return new Plugin({
    key: followKey,
    view: (initial) => {
      let editable = initial.editable;
      let pageId: string | null = null;
      return {
      update(view, previous) {
        // the editor became editable (or moved to another page): every meeting block draws its controls again
        const nowPage = runtime.pageId(view.dom);
        if (view.editable !== editable || nowPage !== pageId) {
          editable = view.editable;
          pageId = nowPage;
          view.dom.querySelectorAll("[data-mr-meeting]").forEach((element) => element.dispatchEvent(new CustomEvent(MEETING_REFRESH_EVENT)));
        }
        if (previous && previous.selection.eq(view.state.selection)) return;
        // only a caret the person moved: a change of the document maps the selection too (the summary written
        
        if (previous && !previous.doc.eq(view.state.doc)) return;
        // ...and only in an editor the person is in (a press on the block's own buttons leaves a DOM selection the
        
        if (!view.hasFocus()) return;
        const { $from } = view.state.selection;
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const node = $from.node(depth);
          if (node.type.name !== MR_MEETING_PART) continue;
          const block = $from.node(depth - 1);
          if (block.type.name !== MR_MEETING_NOTES) return;
          const dom = view.nodeDOM($from.before(depth - 1));
          const owner = dom instanceof HTMLElement ? dom : null;
          const part = node.attrs.part === "summary" ? "summary" : "notes";
          if (owner && owner.dataset.tab && owner.dataset.tab !== part) {
            owner.dispatchEvent(new CustomEvent("mrai:meeting-reveal-part", { detail: { part } }));
          }
          return;
        }
      },
      };
    },
  });
}

function hasMeetingBlock(doc: ProseMirrorNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (found) return false;
    if (node.type.name === MR_MEETING_NOTES) found = true;
    return !found;
  });
  return found;
}

/** "Join and transcribe" opened a notes page with no meeting block: one is put in, above its first heading. */
function blockForIntent(runtime: MeetingNotesRuntime): Plugin {
  let scheduledFor: string | null = null;
  return new Plugin({
    view: (view) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const check = () => {
        const pageId = runtime.pageId(view.dom);
        if (!pageId || pageId === scheduledFor || !view.editable || hasMeetingBlock(view.state.doc)) return;
        scheduledFor = pageId;
        // the page's own content arrives after the editor shows it: look again once it has settled
        timer = setTimeout(() => {
          if (view.isDestroyed || runtime.pageId(view.dom) !== pageId || !view.editable || hasMeetingBlock(view.state.doc)) return;
          if (!meetingBlockWanted(pageId)) return;
          let at: number | null = null;
          view.state.doc.descendants((node, pos) => {
            if (at !== null) return false;
            if (node.type.name === "heading") at = pos;
            return at === null;
          });
          const block = view.state.schema.nodeFromJSON(emptyMeetingNotes());
          const target = at ?? view.state.doc.content.size - 1;
          try {
            view.dispatch(view.state.tr.insert(Math.max(1, target), block));
          } catch {
            // the place could not hold a block: the person inserts one with /meet
          }
        }, 1200);
      };
      check();
      return {
        update: check,
        destroy: () => {
          if (timer) clearTimeout(timer);
        },
      };
    },
  });
}

function openMeetingPage(notebookId: string, pageId: string): void {
  const href = localizedAppHref(`/app/notebooks/${encodeURIComponent(notebookId)}?openPage=${encodeURIComponent(pageId)}`);
  if (!openAppPageHref(href)) window.location.assign(href);
}

/** The embed of this meeting in the page around the synced block's editor, taken out of that page (one Undo step there). */
function removeEmbedOf(blockEditorDom: Element, meeting: MeetingPageInfo): void {
  const box = blockEditorDom.closest(".mr-object");
  const hostDom = box?.parentElement?.closest(".ProseMirror") as (Element & { editor?: Editor }) | null | undefined;
  const host = hostDom?.editor;
  if (!host || !host.isEditable) return;
  const wanted = `mr://${meeting.notebook_id}/${meeting.page_id}`;
  let found: { pos: number; size: number } | null = null;
  host.state.doc.descendants((node, pos) => {
    if (found) return false;
    if ((node.type.name === "mrCoedit" || node.type.name === "mrMirror") && String(node.attrs.address || "").toLowerCase() === wanted.toLowerCase()) found = { pos, size: node.nodeSize };
    return !found;
  });
  const at = found as { pos: number; size: number } | null;
  if (at) host.view.dispatch(host.state.tr.delete(at.pos, at.pos + at.size));
}






async function insertMeeting(editor: Editor): Promise<void> {
  const host = documentHostAddress(editor.view.dom);
  const inline = () => editor.chain().focus().insertContent(emptyMeetingNotes()).run();
  if (!MEETINGS_AS_PAGES || !MEETING_INSERT_MAKES_PAGE || !host) {
    inline();
    return;
  }
  const at = editor.state.selection.from;
  const t = meetingTranslator(editor.view.dom, (key) => key);
  try {
    const made = await meetingPagesApi.create({
      notebook_id: host.notebookId,
      host_page_id: host.pageId,
      labels: meetingLabels(t, meetingLocale(editor.view.dom, document.documentElement.lang || "en")),
    });
    if (editor.isDestroyed) return;
    editor.chain().focus().insertObjectReference({ mode: "coedit", address: made.address, kind: "page", at: Math.min(at, editor.state.doc.content.size) }).run();
    dispatchNotebookPagesChanged(host.notebookId);
  } catch {
    if (!editor.isDestroyed) inline();
  }
}

let insertItemsInstalled = false;

// The "/" item made once, at the module's top level: built inside installInsertItems, which the production build
// inlines into meetingNotesExtensions(runtime), its run shared that call's scope and kept the first document
// window's runtime -- its translator, bound to that window's React fiber -- for the page's whole life, every

const MEETING_NOTES_INSERT_ITEMS: InsertItem[] = [
  {
    id: "document.meetingNotes",
    group: "ai",
    labelKey: "mrnoteWorkspace.meeting.title.default",
    descriptionKey: "mrnoteWorkspace.meeting.slash.desc",
    icon: "microphone",
    keywords: ["meet", "meeting", "transcribe", "transcript", "record", "notes", "ai", "会议", "纪要", "转写", "录音", "笔记"],
    surfaces: ["document"],
    run: (context: InsertContext) => {
      const editor = (context.commands.editor as unknown as () => Editor)();
      // not inside another meeting block
      const { $from } = editor.state.selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) if ($from.node(depth).type.name === MR_MEETING_NOTES) return;
      void insertMeeting(editor);
    },
  },
];

function installInsertItems(): void {
  if (insertItemsInstalled) return;
  insertItemsInstalled = true;
  registerInsertItems(MEETING_NOTES_INSERT_ITEMS);
}

export function meetingNotesExtensions(runtime: MeetingNotesRuntime): AnyExtension[] {
  if (runtime.interactive) installInsertItems();
  return [
    MrMeetingNotesSpec.extend({
      addNodeView() {
        const editor = this.editor;
        return ({ node, view, getPos }) => {
          const nodeView = new MeetingNotesView(node, view, getPos as () => number | undefined, editor, runtime);
          nodeView.dom.addEventListener("mrai:meeting-reveal-part", ((event: CustomEvent<{ part: "summary" | "notes" }>) => nodeView.revealPart(event.detail.part)) as EventListener);
          return nodeView;
        };
      },
    }),
    MrMeetingPartSpec,
    MrMeetingCiteSpec.extend({
      addNodeView() {
        return citeView(runtime);
      },
    }),
    Extension.create({
      name: "mrMeetingNotesFollow",
      addProseMirrorPlugins() {
        return runtime.interactive
          ? [tabFollowsCaret(runtime), blockForIntent(runtime), meetingBlockKept(), notesPlaceholder(runtime)]
          : [tabFollowsCaret(runtime), meetingBlockKept()];
      },
    }),
  ];
}
