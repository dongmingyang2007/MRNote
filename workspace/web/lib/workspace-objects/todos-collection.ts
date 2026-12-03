/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiGet, apiPost } from "@/lib/api";
import { collectionRecord, registerCollectionAdapter, type CollectionAdapter, type CollectionChange, type CollectionHandle } from "@/lib/databases/collection-adapters";
import type { DatabaseRecord, DatabaseSchema, PropertyValue } from "@/lib/databases/types";

import { parseObjectAddress } from "./address";
import { notifyObjectChanged, subscribeObjectChanges } from "./resolve";

export const WORKSPACE_TODOS_KIND = "workspace.todos";

interface ServerTodo {
  id: string;
  address: string;
  kind: "task" | "mention";
  title: string;
  done: boolean;
  people: Array<{ id: string; name: string }>;
  date: string | null;
  page_id: string;
  page_title: string;
  /** The to-do it is nested in (an indented to-do list item), else null. */
  parent?: string | null;
}

const labels = { title: "To-do", done: "Done", person: "Person", date: "Date", page: "Page", parent: "Parent to-do", children: "Sub-to-dos" };

/** The hierarchy's two derived properties (DESIGN-subitems §13.9): read from the documents, never written back. */
export const TODO_PARENT = "parent";
export const TODO_CHILDREN = "subitems";
/** The relations' target: the collection itself. */
const TODOS_SELF = "todos";

/**
 * The column names in the reader's language (the editor that knows the
 * language gives them; a view opened before that shows the English ones).
 */
export function setWorkspaceTodoLabels(next: Partial<typeof labels>): void {
  for (const key of Object.keys(labels) as Array<keyof typeof labels>) {
    const value = next[key];
    if (typeof value === "string" && value.trim()) labels[key] = value;
  }
}

/** Property ids are part of saved views: they never change (their names follow the language). */
export function todoSchema(): DatabaseSchema {
  return {
    version: 1,
    properties: [
      { id: "title", name: labels.title, type: "title", config: {} },
      { id: "done", name: labels.done, type: "checkbox", config: {} },
      { id: "person", name: labels.person, type: "person", config: {} },
      { id: "date", name: labels.date, type: "date", config: {} },
      { id: "page", name: labels.page, type: "text", config: {} },
      // to-dos nested in to-dos: shown as sub-items when a view turns them on (useDatabase drops them otherwise)
      { id: TODO_PARENT, name: labels.parent, type: "relation", config: { database_id: TODOS_SELF, limit: 1, reverse_property_id: TODO_CHILDREN, derived: "parent" } as never },
      { id: TODO_CHILDREN, name: labels.children, type: "relation", config: { database_id: TODOS_SELF, reverse_property_id: TODO_PARENT, derived: "children" } as never },
    ],
  };
}

function sourceRef(notebookId: string): string {
  // The collection is the notebook's; its address is the page it was opened from.
  return `todos:${notebookId.toLowerCase()}`;
}

function toRecord(todo: ServerTodo, databaseId: string, index: number, below: ReadonlyMap<string, string[]>): DatabaseRecord {
  const values: Record<string, PropertyValue> = {
    title: todo.title,
    done: todo.done,
    person: todo.people.map((person) => person.id),
    page: todo.page_title,
    [TODO_PARENT]: todo.parent ? [todo.parent] : [],
    [TODO_CHILDREN]: below.get(todo.id) ?? [],
  };
  if (todo.date) values.date = { start: todo.date };
  return collectionRecord(databaseId, todo.id, values, { sort_key: index, page_id: null });
}

async function openTodos(notebookId: string): Promise<CollectionHandle> {
  const ref = sourceRef(notebookId);
  let todos: ServerTodo[] = [];
  let version = "";
  const listeners = new Set<(change: CollectionChange) => void>();
  const load = async () => {
    const answer = await apiGet<{ items: ServerTodo[]; version: string }>(`/api/v1/objects/todos?notebook_id=${encodeURIComponent(notebookId)}`);
    todos = Array.isArray(answer.items) ? answer.items : [];
    version = String(answer.version ?? "");
  };
  await load();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const reload = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const before = version;
      void load()
        .then(() => {
          if (version !== before) listeners.forEach((listener) => listener({ reset: true }));
        })
        .catch(() => undefined);
    }, 250);
  };
  // A document of this notebook was saved: its to-dos may have changed.
  let watched = new Map<string, () => void>();
  const watch = () => {
    const pages = new Set(todos.map((todo) => todo.page_id));
    for (const [pageId, stop] of watched) {
      if (!pages.has(pageId)) {
        stop();
        watched.delete(pageId);
      }
    }
    for (const pageId of pages) {
      if (!watched.has(pageId)) watched.set(pageId, subscribeObjectChanges({ notebookId: notebookId.toLowerCase(), pageId: pageId.toLowerCase() }, reload));
    }
  };
  watch();
  const onPages = () => reload();
  if (typeof window !== "undefined") window.addEventListener("mrnote:notebook-pages-changed", onPages);

  return {
    kind: WORKSPACE_TODOS_KIND,
    sourceRef: ref,
    writable: true,
    snapshot: () => {
      watch();
      const present = new Set(todos.map((todo) => todo.id));
      const below = new Map<string, string[]>();
      for (const todo of todos) if (todo.parent && present.has(todo.parent)) below.set(todo.parent, [...(below.get(todo.parent) ?? []), todo.id]);
      return { schema: todoSchema(), records: todos.map((todo, index) => toRecord(todo, ref, index, below)), version };
    },
    // the to-dos' own nesting (Word's list levels); moving one under another is the document's to do
    hierarchy: { parent: TODO_PARENT, children: TODO_CHILDREN },
    relations: {
      targets: () => [{ id: TODOS_SELF, title: "", schema: todoSchema() }],
      rows: (target) => (target === TODOS_SELF ? todos.map((todo) => ({ id: todo.id, title: todo.title })) : []),
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    recordAddress: (recordId) => todos.find((todo) => todo.id === recordId)?.address ?? "",
    // Only the tick is the view's to change; the words, the person and the date are the document's.
    writableProperties: () => ["done"],
    async update(recordId, values) {
      const todo = todos.find((entry) => entry.id === recordId);
      if (!todo) return { ok: false, reason: "not_found" };
      if (typeof values.done !== "boolean" || Object.keys(values).some((key) => key !== "done")) return { ok: false, reason: "read_only_property" };
      if (todo.kind !== "task") return { ok: false, reason: "not_a_task" };
      try {
        const answer = await apiPost<{ status: string; version?: string }>("/api/v1/objects/todos/check", { address: todo.address, checked: values.done });
        if (answer.status !== "ok") return { ok: false, reason: answer.status };
        todo.done = values.done;
        const address = parseObjectAddress(todo.address);
        // The document open in this window (and every mirror of the block) hears it.
        if (address) notifyObjectChanged({ address: { notebookId: address.notebookId, pageId: address.pageId }, reason: "content", version: answer.version ?? null });
        reload();
        return { ok: true };
      } catch {
        return { ok: false, reason: "offline" };
      }
    },
    dispose() {
      if (timer) clearTimeout(timer);
      watched.forEach((stop) => stop());
      watched = new Map();
      listeners.clear();
      if (typeof window !== "undefined") window.removeEventListener("mrnote:notebook-pages-changed", onPages);
    },
  };
}

export const workspaceTodosAdapter: CollectionAdapter = {
  kind: WORKSPACE_TODOS_KIND,
  labelKey: "mrnoteWorkspace.todos.title",
  // Every page of a notebook offers the notebook's to-dos.
  list: async (context) => [{ sourceRef: sourceRef(context.notebookId), title: "" }],
  open: (ref, context) => openTodos(ref.startsWith("todos:") ? ref.slice("todos:".length) : context.notebookId),
};

let registered = false;

export function registerWorkspaceTodos(): void {
  if (registered) return;
  registered = true;
  registerCollectionAdapter(WORKSPACE_TODOS_KIND, workspaceTodosAdapter);
}
