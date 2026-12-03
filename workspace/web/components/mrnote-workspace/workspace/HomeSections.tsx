"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { useWindowManagerActions } from "@/components/notebook/WindowManager";
import { apiGet, apiPost } from "@/lib/api";
import { updateChatTask } from "@/lib/messaging-sdk";
import { requestMessagesIntent } from "@/lib/workspace-alerts";
import { batchRecords } from "@/lib/databases/api";
import { notifyDatabaseChanged } from "@/lib/databases/realtime";
import { parseObjectAddress } from "@/lib/workspace-objects/address";
import { revealObjectByLocate } from "@/lib/workspace-objects/references";
import { MY_TASKS_VIEW, OFFICE_HOME_SHOW_EVENT, takeMyTasksAsk, type OfficeHomeShowDetail } from "@/lib/mrnote-workspace/workspace/events";

import { UpcomingList } from "./UpcomingList";
import styles from "./HomeSections.module.css";
import { Checkbox } from "@/components/ui/FieldControls";

export interface TaskItem {
  readonly address: string;
  readonly source: "database" | "document" | "conversation";
  readonly title: string;
  readonly database_id?: string;
  readonly database_title?: string;
  readonly record_id?: string;
  readonly page_title?: string;
  readonly notebook_id?: string;
  readonly notebook_title?: string;
  /** A conversation's task (消息's 任务, source "conversation"): its conversation, named for this reader. */
  readonly thread_id?: string;
  readonly thread_title?: string;
  readonly task_id?: string;
  readonly status: { readonly name?: string; readonly color?: string; readonly group?: string } | null;
  readonly due: { readonly start?: string; readonly end?: string } | null;
  readonly done: { readonly kind: "status" | "checkbox" | "todo" | "chat_task"; readonly property_id?: string; readonly value?: unknown } | null;
  /** What marking it done replaced: written back by Undo. */
  readonly undo?: { readonly property_id: string; readonly value: unknown } | null;
}

function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export type TaskGroup = "overdue" | "today" | "next7" | "later" | "noDate" | "conversation";
const GROUPS: readonly TaskGroup[] = ["overdue", "today", "next7", "later", "noDate", "conversation"];

 
export function taskGroup(item: TaskItem, today: string): TaskGroup {
  // 消息's conversation tasks are a group of their own (来自会话): they have no due date
  if (item.source === "conversation") return "conversation";
  const start = (item.due?.start ?? "").slice(0, 10);
  if (!start) return "noDate";
  if (start < today) return "overdue";
  if (start === today) return "today";
  const week = new Date(`${today}T00:00:00`);
  week.setDate(week.getDate() + 7);
  return start <= localDay(week) ? "next7" : "later";
}

/** Marking a task done, or taking that back: the owners' own writes (a table's or database's record batch, a
 * document's to-do check), each an ordinary edit with its history. */
async function writeDone(item: TaskItem, done: boolean): Promise<void> {
  if (!item.done) return;
  if (item.done.kind === "chat_task") {
    // the conversation's own task API, with the conversation's permissions
    if (!item.thread_id || !item.task_id) return;
    await updateChatTask(item.thread_id, item.task_id, { status: done ? "done" : "open" });
    return;
  }
  if (item.done.kind === "todo") {
    await apiPost("/api/v1/objects/todos/check", { address: item.address, checked: done });
    return;
  }
  if (!item.database_id || !item.record_id || !item.done.property_id) return;
  const value = done ? item.done.value : item.undo && item.undo.property_id === item.done.property_id ? item.undo.value : item.done.kind === "checkbox" ? false : null;
  await batchRecords(item.database_id, { update: [{ id: item.record_id, values: { [item.done.property_id]: value } }] });
  notifyDatabaseChanged(item.database_id);
}

/**
 * "My tasks": on the home a card of the notebook's first twelve; `expanded` (the sidebar's 我的任务, the home's
 * "Show all"), every workspace's tasks grouped by due date, each naming its workspace.
 */
export function MyTasks({ notebookId, expanded = false, onExpand, hideEmpty = false, onShown }: {
  readonly notebookId: string;
  readonly expanded?: boolean;
  readonly onExpand?: () => void;
   
  readonly hideEmpty?: boolean;
  readonly onShown?: (shown: boolean) => void;
}) {
  const t = useTranslations("console-notebooks");
  const tConsole = useTranslations("console");
  const windows = useWindowManagerActions();
  const locale = useLocale();
  const [items, setItems] = useState<TaskItem[] | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [lastDone, setLastDone] = useState<{ item: TaskItem; at: number } | null>(null);
  const load = useCallback(() => {
    const scope = expanded ? "scope=all" : `notebook_id=${encodeURIComponent(notebookId)}`;
    apiGet<{ items: TaskItem[] }>(`/api/v1/mrnote-workspace/my-tasks?${scope}&today=${localDay(new Date())}`)
      .then((answer) => setItems(Array.isArray(answer?.items) ? answer.items : []))
      .catch(() => setItems([]));
  }, [notebookId, expanded]);
  useEffect(() => {
    load();
    window.addEventListener("mr:database-changed", load);
    return () => window.removeEventListener("mr:database-changed", load);
  }, [load]);
  useEffect(() => {
    if (!lastDone) return;
    const timer = window.setTimeout(() => setLastDone((current) => (current === lastDone ? null : current)), 6000);
    return () => window.clearTimeout(timer);
  }, [lastDone]);
  // (the last task just marked done keeps the card while its Undo is offered)
  const shown = !hideEmpty || expanded || Boolean(items?.length) || lastDone !== null;
  useEffect(() => onShown?.(shown), [onShown, shown]);
  const today = localDay(new Date());
  const day = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const setBusyFor = (address: string, on: boolean) =>
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(address); else next.delete(address);
      return next;
    });
  const complete = async (item: TaskItem) => {
    if (!item.done) return;
    
    setItems((current) => current?.filter((entry) => entry.address !== item.address) ?? current);
    setBusyFor(item.address, true);
    try {
      await writeDone(item, true);
      setLastDone({ item, at: Date.now() });
    } catch {
      setItems((current) => (current && !current.some((entry) => entry.address === item.address) ? [...current, item] : current));
    } finally {
      setBusyFor(item.address, false);
    }
  };
  const undo = async () => {
    const item = lastDone?.item;
    if (!item) return;
    setLastDone(null);
    try {
      await writeDone(item, false);
      setItems((current) => (current && !current.some((entry) => entry.address === item.address) ? [...current, item] : current));
      load();
    } catch {
      // the task stays done; the list says so
    }
  };
  const open = (item: TaskItem) => {
    if (item.source === "conversation") {
      // its conversation, in the one Messages window (an open one switches to it)
      if (!item.thread_id) return;
      requestMessagesIntent({ threadId: item.thread_id });
      windows.openWindow({ type: "message_thread", title: tConsole("messages.title"), meta: { notebookId, threadId: item.thread_id } });
      return;
    }
    const address = parseObjectAddress(item.address);
    if (address) revealObjectByLocate(address, { mode: "classic", select: true });
  };
  const row = (item: TaskItem) => {
    const start = item.due?.start ?? "";
    const overdue = Boolean(start) && start.slice(0, 10) < today;
    const where = item.source === "database" ? item.database_title : item.source === "conversation" ? item.thread_title : item.page_title;
    return (
      <li key={item.address} className={styles.task} data-testid="office-home-task">
        <Checkbox
          className={styles.check}
          checked={false}
          disabled={!item.done || busy.has(item.address)}
          aria-label={t("mrnoteWorkspace.workspace.home.markDone", { title: item.title || t("common.untitled") })}
          onChange={() => void complete(item)}
        />
        <button type="button" className={styles.taskBody} onClick={() => open(item)}>
          <span className={styles.taskTitle}>{item.title || t("common.untitled")}</span>
          <span className={styles.taskWhere}>{expanded && item.notebook_title ? `${item.notebook_title} · ${where ?? ""}` : where}</span>
        </button>
        {item.status?.name ? <span className={styles.status}>{item.status.name}</span> : null}
        {start ? (
          <span className={styles.due} data-overdue={overdue || undefined}>
            {start.slice(0, 10) === today ? t("mrnoteWorkspace.workspace.upcoming.today") : day.format(new Date(`${start.slice(0, 10)}T00:00:00`))}
          </span>
        ) : null}
      </li>
    );
  };
  const grouped = expanded && items
    ? GROUPS.map((group) => ({ group, list: items.filter((item) => taskGroup(item, today) === group) })).filter((entry) => entry.list.length > 0)
    : null;
  return (
    <section hidden={!shown} className={styles.card} aria-labelledby="office-home-my-tasks" data-testid="office-home-my-tasks" data-expanded={expanded || undefined}>
      <h2 id="office-home-my-tasks" className={styles.heading} tabIndex={-1}>
        {expanded ? t("mrnoteWorkspace.workspace.tasks.everyWorkspace") : t("mrnoteWorkspace.workspace.home.myTasks")}
        {!expanded && onExpand && items && items.length > 0 ? (
          <button type="button" className={styles.more} data-testid="office-home-tasks-all" onClick={onExpand}>
            {t("mrnoteWorkspace.workspace.tasks.showAll")}
          </button>
        ) : null}
      </h2>
      {lastDone ? (
        <p className={styles.undoNote} role="status" data-testid="office-home-task-undo">
          {t("mrnoteWorkspace.workspace.tasks.markedDone", { title: lastDone.item.title || t("common.untitled") })}
          <button type="button" className={styles.more} onClick={() => void undo()}>{t("mrnoteWorkspace.workspace.tasks.undo")}</button>
        </p>
      ) : null}
      {items === null ? (
        <div className={styles.loading} aria-busy="true" />
      ) : items.length === 0 ? (
        <p className={styles.note}>{t("mrnoteWorkspace.workspace.home.noTasks")}</p>
      ) : grouped ? (
        grouped.map(({ group, list }) => (
          <div key={group} className={styles.group} data-testid={`office-home-tasks-${group}`}>
            <h3 className={styles.groupHeading} data-overdue={group === "overdue" || undefined}>
              {group === "today" ? t("mrnoteWorkspace.workspace.upcoming.today") : t(`mrnoteWorkspace.workspace.tasks.${group}` as never)}
              <span className={styles.count}>{list.length}</span>
            </h3>
            <ul className={styles.list}>{list.map(row)}</ul>
          </div>
        ))
      ) : (
        <ul className={styles.list}>{items.slice(0, 12).map(row)}</ul>
      )}
    </section>
  );
}

export default function HomeSections({ notebookId }: { readonly notebookId: string }) {
  const t = useTranslations("console-notebooks");
  const tc = useTranslations("console");
  const { openWindow } = useWindowManagerActions();
  const openCalendar = () => openWindow({ type: "calendar", title: t("calendar.windowTitle"), meta: { notebookId } });
  // the sidebar's 我的任务 (mr-office-home-show {view: "my-tasks"}): every workspace's tasks, by due date, in view
  const [tasksExpanded, setTasksExpanded] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  
  const [upcoming, setUpcoming] = useState<number | null>(null);
  const [tasksShown, setTasksShown] = useState(false);
  const expandTasks = useCallback(() => {
    setTasksExpanded(true);
    window.requestAnimationFrame(() => {
      const heading = rowRef.current?.querySelector<HTMLElement>("#office-home-my-tasks");
      heading?.scrollIntoView({ block: "start", behavior: "smooth" });
      heading?.focus({ preventScroll: true });
    });
  }, []);
  useEffect(() => {
    const onShow = (event: Event) => {
      if ((event as CustomEvent<OfficeHomeShowDetail>).detail?.view !== MY_TASKS_VIEW) return;
      takeMyTasksAsk();
      expandTasks();
    };
    if (takeMyTasksAsk()) expandTasks();
    window.addEventListener(OFFICE_HOME_SHOW_EVENT, onShow);
    return () => window.removeEventListener(OFFICE_HOME_SHOW_EVENT, onShow);
  }, [expandTasks]);
  return (
    <div
      ref={rowRef}
      hidden={!upcoming && !tasksShown}
      className={styles.row}
      data-testid="office-home-sections"
      data-tasks-expanded={tasksExpanded || undefined}
    >
      <section hidden={!upcoming} className={styles.card} aria-labelledby="office-home-upcoming" data-testid="office-home-upcoming">
        <h2 id="office-home-upcoming" className={styles.heading}>
          {t("mrnoteWorkspace.workspace.section.upcoming")}
          <button type="button" className={styles.more} onClick={openCalendar}>
            {tc("nav.calendar")}
          </button>
        </h2>
        <UpcomingList limit={5} days={7} notebookId={notebookId} onOpenCalendar={openCalendar} onCount={setUpcoming} />
      </section>
      <MyTasks notebookId={notebookId} expanded={tasksExpanded} onExpand={expandTasks} hideEmpty onShown={setTasksShown} />
    </div>
  );
}
