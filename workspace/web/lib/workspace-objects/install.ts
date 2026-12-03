/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { afterFirstScreen } from "@/lib/mrnote-workspace/after-first-screen";

import { getObjectAdapter, registerObjectAdapter } from "./adapters";
import { installDefaultObjectAdapters, serverListObjects } from "./default-adapters";
import { dateMentionProvider, registerMentionProvider } from "./mention-registry";
import { pageObjectAdapter } from "./page-adapter";
import { CORE_MENTION_PROVIDERS } from "./core-mention-providers";

export interface WorkspaceTodoLabels {
  title?: string;
  done?: string;
  person?: string;
  date?: string;
  page?: string;
  parent?: string;
  children?: string;
}

let installed = false;
let later: Promise<void> | null = null;
let todoLabels: WorkspaceTodoLabels | null = null;

/** The parts that wait for the first screen; the promise is for callers that need them now. */
export function loadWorkspaceObjectExtras(): Promise<void> {
  later ??= Promise.all([
    import("./todos-collection"),
    import("./publish"),
    
    // (an embed drawn before it shows the server's stand-in and is drawn again when the adapter arrives)
    import("@/lib/vibe-window/embed-insert"),
    
    import("@/lib/mrnote-workspace/agent-embed"),
  ]).then(([todos, publish, windows, agents]) => {
    todos.registerWorkspaceTodos();
    if (todoLabels) todos.setWorkspaceTodoLabels(todoLabels);
    publish.registerPublishItems();
    windows.installWindowEmbeds();
    agents.installAgentEmbeds();
  });
  return later;
}

/**
 * Install the foundation's defaults once: the page adapter (unless an editor
 * registered a fuller one first), the stand-in adapters and the date mention
 * now; the to-do collection and the publish items after the first screen.
 * Safe to call from every editor's setup.
 */
export function installWorkspaceObjectDefaults(): void {
  if (installed) return;
  installed = true;
  if (!getObjectAdapter("page")) registerObjectAdapter("page", { ...pageObjectAdapter, listObjects: serverListObjects });
  installDefaultObjectAdapters();
  registerMentionProvider(dateMentionProvider);
  
  // listed dates alone until a document had been opened)
  for (const provider of CORE_MENTION_PROVIDERS) registerMentionProvider(provider);
  afterFirstScreen(() => {
    void loadWorkspaceObjectExtras().catch(() => {
      // The chunk did not arrive (offline): asked again by the next caller.
      later = null;
    });
  });
}

/**
 * The to-do collection's column names in the reader's language, given by the
 * editor that knows the language; they reach the collection when it loads.
 */
export function setWorkspaceTodoLabelsWhenLoaded(labels: WorkspaceTodoLabels): void {
  todoLabels = { ...todoLabels, ...labels };
  if (later) void later.then(() => import("./todos-collection")).then((todos) => todos.setWorkspaceTodoLabels(labels)).catch(() => undefined);
}

export function resetWorkspaceObjectInstallForTest(): void {
  installed = false;
  later = null;
  todoLabels = null;
}
