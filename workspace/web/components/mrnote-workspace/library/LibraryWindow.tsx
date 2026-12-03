"use client";












/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";

import UserAvatar from "@/components/console/UserAvatar";
import { WorkspaceSidebarIcon } from "@/components/console/WorkspaceSidebarIcons";
import { Popover, MenuItem, MenuLabel, MenuSeparator } from "@/components/databases/ui";
import { AgentIcon } from "@/components/mrnote-workspace/agents/AgentIcon";
import { openNewAgent } from "@/components/mrnote-workspace/agents/AgentsSidebarSection";
import { noteDraggedPage } from "@/components/mrnote-workspace/workspace/WorkspaceTree";
import type { WorkspaceSidebarPage } from "@/components/mrnote-workspace/workspace/WorkspaceSidebar";
import { PageTypeArtwork } from "@/components/notebook/PageTypeArtwork";
import { useWindowManagerActions, useWindows } from "@/components/notebook/WindowManager";
import { PageIconGlyph } from "@/components/mrnote-workspace/workspace/PageIconGlyph";
import { ArrowDown, ArrowUp, Check, ChevronRight, GripVertical, ListFilter, Lock, Search, SlidersHorizontal, Star, Trash2, X, FolderInput } from "@/components/office-ribbon/icons/houseIcons";
import { ToastAction } from "@/components/ui/toast";
import { Checkbox } from "@/components/ui/FieldControls";
import { toast } from "@/hooks/use-toast";
import { useNotebookRecentPages } from "@/hooks/useNotebookRecentPages";
import { apiGet } from "@/lib/api";
import { AGENTS_CHANGED_EVENT, listAgents, type Agent } from "@/lib/mrnote-workspace/agents";
import { dispatchNotebookPagesChanged, flushPendingDocuments, NOTEBOOK_PAGES_CHANGED_EVENT } from "@/lib/notebook-events";
import {
  LIBRARY_COLUMNS,
  LIBRARY_KINDS,
  LIBRARY_SHOW_TAB_EVENT,
  LIBRARY_TABS,
  LIBRARY_VISITED_EVENT,
  fetchLibrary,
  fetchLibraryPeople,
  libraryWhen,
  nextSort,
  useLibraryPrefs,
  writeLibraryPrefs,
  type EditedWithin,
  type LibraryColumn,
  type LibraryItem,
  type LibraryKind,
  type LibrarySort,
  type LibrarySortKey,
  type LibraryTab,
} from "@/lib/mrnote-workspace/workspace/library";
import { createPageInside, moveToTrash, pushSidebarUndo, restoreFromTrash, undoSidebar } from "@/lib/mrnote-workspace/workspace/page-actions";
import { writeSidebarPrefs, useSidebarPrefs } from "@/lib/mrnote-workspace/workspace/sidebar-prefs";
import type { SharedPerson } from "@/lib/mrnote-workspace/workspace/sidebar-sharing";
import { inverseMoves } from "@/lib/mrnote-workspace/workspace/tree-model";
import { avatarFromWire } from "@/lib/user-avatar";
import { pageAddress } from "@/lib/workspace-objects/address";
import { applyPageMoves, PAGE_TREE_DRAG_MIME, planPageDrop, type PageMove, type TreePage } from "@/lib/workspace-objects/page-tree";
import { objectTransferPayload, writeObjectTransfer } from "@/lib/workspace-objects/references";

import styles from "./LibraryWindow.module.css";

const MoveToPicker = dynamic(() => import("@/components/mrnote-workspace/workspace/WorkspaceTreeMenus").then((module) => module.MoveToPicker), { ssr: false });

type T = (key: string, values?: Record<string, string | number>) => string;

/** A row of the table: a page (at its depth under an unfolded parent) or an agent. */
type Row =
  | { readonly key: string; readonly type: "page"; readonly item: LibraryItem; readonly depth: number }
  | { readonly key: string; readonly type: "agent"; readonly agent: Agent };

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 250;
const SKELETON_ROWS = 8;

function favoriteAddress(notebookId: string, pageId: string): string {
  return `mr://${notebookId.toLowerCase()}/${pageId.toLowerCase()}`;
}

/** The columns the window's width leaves room for (SPEC §3: < 720 px no Source / Created; < 520 px one time). */
function columnsFor(width: number, chosen: readonly LibraryColumn[], tab: LibraryTab): LibraryColumn[] {
  let shown = [...chosen];
  if (width > 0 && width < 720) shown = shown.filter((column) => column !== "source" && column !== "created");
  if (width > 0 && width < 520) {
    const time: LibraryColumn = tab === "recents" ? "visited" : "edited";
    shown = shown.includes(time) ? [time] : shown.filter((column) => column === "edited" || column === "visited").slice(0, 1);
  }
  return shown;
}

const COLUMN_SORT: Record<LibraryColumn, LibrarySortKey> = { creator: "creator", source: "title", edited: "edited", visited: "visited", created: "created" };
const COLUMN_WIDTH: Record<LibraryColumn, string> = {
  creator: "minmax(120px, 0.9fr)",
  source: "minmax(120px, 1fr)",
  edited: "minmax(104px, 0.7fr)",
  visited: "minmax(104px, 0.7fr)",
  created: "minmax(104px, 0.7fr)",
};

export function libraryKindLabel(kind: LibraryKind, t: T): string {
  switch (kind) {
    case "database": return t("db.createDatabase");
    case "handwriting": return t("mrnoteWorkspace.library.kind.handwriting");
    case "whiteboard": return t("mrnoteWorkspace.library.kind.whiteboard");
    case "meeting": return t("mrnoteWorkspace.library.kind.meeting");
    case "window": return t("vibeLibrary.title");
    default: return t(`pageLibrary.types.${kind}`);
  }
}

export function libraryTabLabel(tab: LibraryTab, t: T): string {
  switch (tab) {
    case "recents": return t("mrnoteWorkspace.library.tab.recents");
    case "favorites": return t("mrnoteWorkspace.workspace.section.favorites");
    case "shared": return t("mrnoteWorkspace.workspace.section.shared");
    case "private": return t("mrnoteWorkspace.workspace.section.private");
    case "meetings": return t("mrnoteWorkspace.meeting.title.default");
    case "agents": return t("mrnoteWorkspace.agents.section");
    default: return t("vibeLibrary.title");
  }
}

/** A page's icon: the one chosen for it (MR's picture, an uploaded one, an older emoji), else MR's artwork for its kind. */
export function LibraryPageIcon({ item, className }: { readonly item: Pick<LibraryItem, "icon" | "kind" | "page_type" | "page_variant">; readonly className?: string }) {
  if (item.icon) {
    return (
      <span className={`${styles.art} ${className ?? ""}`} aria-hidden="true">
        <PageIconGlyph token={item.icon} emojiClassName={`${styles.emoji} ${className ?? ""}`}
          fallback={<PageTypeArtwork pageType={item.page_type} variant={item.kind === "database" ? "database" : item.page_variant} />} />
      </span>
    );
  }
  if (item.kind === "meeting") return <WorkspaceSidebarIcon kind="calendar" size={18} aria-hidden="true" className={className} />;
  if (item.kind === "window") return <WorkspaceSidebarIcon kind="vibe-library" size={18} aria-hidden="true" className={className} />;
  if (item.kind === "whiteboard") return <WorkspaceSidebarIcon kind="pages" size={18} aria-hidden="true" className={className} />;
  return (
    <span className={`${styles.art} ${className ?? ""}`} aria-hidden="true">
      <PageTypeArtwork pageType={item.page_type} variant={item.kind === "database" ? "database" : item.page_variant} />
    </span>
  );
}

/** What a kind looks like with no page (the type filter's icons). */
function kindSample(kind: LibraryKind): Pick<LibraryItem, "icon" | "kind" | "page_type" | "page_variant"> {
  const pageType = kind === "window" ? "code" : kind === "database" ? "spreadsheet" : kind === "meeting" || kind === "handwriting" || kind === "whiteboard" ? "document" : kind;
  return { kind, page_type: pageType, page_variant: kind === "handwriting" ? "handwriting" : null, icon: null };
}

interface Listing {
  readonly items: LibraryItem[];
  readonly people: Record<string, SharedPerson>;
  readonly next: string | null;
  readonly shownSort: LibrarySort;
}

export default function LibraryWindow({ windowId, notebookId }: { readonly windowId: string; readonly notebookId: string }) {
  const tn = useTranslations("console-notebooks");
  const t: T = useCallback((key, values) => tn(key as never, values as never), [tn]);
  const locale = useLocale();
  const prefs = useLibraryPrefs();
  const sidebarPrefs = useSidebarPrefs();
  const { openWindow, closeWindow } = useWindowManagerActions();
  const windows = useWindows();
  const windowsRef = useRef(windows);
  useEffect(() => {
    windowsRef.current = windows;
  }, [windows]);
  const tab = prefs.tab;
  const isAgents = tab === "agents";

  // ---- the window's width: which columns fit ----
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const columns = useMemo(() => columnsFor(width, prefs.columns, tab), [prefs.columns, tab, width]);
  const compact = width > 0 && width < 560;

  // ---- search, filters ----
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query]);
  const [kinds, setKinds] = useState<ReadonlySet<LibraryKind>>(() => new Set());
  const [creator, setCreator] = useState<"anyone" | "me">("anyone");
  const [edited, setEdited] = useState<EditedWithin>("any");
  const filtered = kinds.size > 0 || creator !== "anyone" || edited !== "any";
  const [menu, setMenu] = useState<{ kind: "filter" | "display"; anchor: HTMLElement } | null>(null);

  // ---- the listing ----
  // each answer is kept with the question it answers: a different tab or question shows the skeleton, not the last answer
  const [answered, setAnswered] = useState<(Listing & { readonly for: object }) | null>(null);
  const [failedFor, setFailedFor] = useState<object | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reload, setReload] = useState(0);
  const request = useMemo(
    () => ({ notebookId, tab: tab as Exclude<LibraryTab, "agents">, q: debounced, sort: prefs.sort, kinds: [...kinds], creator: creator === "me" ? "me" : null, edited }),
    [creator, debounced, edited, kinds, notebookId, prefs.sort, tab],
  );
  const listing = answered && answered.for === request ? answered : null;
  const failed = failedFor === request && !listing;
  useEffect(() => {
    if (isAgents) return undefined;
    const controller = new AbortController();
    void fetchLibrary({ ...request, limit: PAGE_SIZE, signal: controller.signal })
      .then((answer) => {
        if (controller.signal.aborted) return;
        setFailedFor(null);
        setAnswered({ for: request, items: answer.items, people: answer.people, next: answer.next_cursor, shownSort: { key: answer.sort, dir: answer.dir } });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedFor(request);
      });
    return () => controller.abort();
  }, [isAgents, reload, request]);
  const loadMore = useCallback(() => {
    if (!listing?.next || loadingMore) return;
    setLoadingMore(true);
    void fetchLibrary({ ...request, limit: PAGE_SIZE, cursor: listing.next })
      .then((answer) => setAnswered((current) => (current && current.for === request ? {
        ...current,
        items: [...current.items, ...answer.items.filter((item) => !current.items.some((held) => held.id === item.id))],
        people: { ...current.people, ...answer.people },
        next: answer.next_cursor,
      } : current)))
      .catch(() => toast({ title: t("mrnoteWorkspace.library.loadFailed") }))
      .finally(() => setLoadingMore(false));
  }, [listing, loadingMore, request, t]);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && loadMore(), { rootMargin: "240px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore]);
  // the pages changed elsewhere (made, moved, renamed, trashed), or a page was opened (Recents)
  useEffect(() => {
    let timer: number | null = null;
    const later = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => setReload((value) => value + 1), 400);
    };
    const onPages = (event: Event) => {
      const detail = (event as CustomEvent<{ notebookId?: string; pageId?: string }>).detail;
      if (detail?.pageId || (detail?.notebookId && detail.notebookId !== notebookId)) return;
      later();
    };
    const onVisit = () => tab === "recents" && later();
    window.addEventListener(NOTEBOOK_PAGES_CHANGED_EVENT, onPages);
    window.addEventListener(LIBRARY_VISITED_EVENT, onVisit);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener(NOTEBOOK_PAGES_CHANGED_EVENT, onPages);
      window.removeEventListener(LIBRARY_VISITED_EVENT, onVisit);
    };
  }, [notebookId, tab]);
  useEffect(() => {
    const show = (event: Event) => {
      const next = (event as CustomEvent<{ tab?: LibraryTab }>).detail?.tab;
      if (next) setReload((value) => value + 1);
    };
    window.addEventListener(LIBRARY_SHOW_TAB_EVENT, show);
    return () => window.removeEventListener(LIBRARY_SHOW_TAB_EVENT, show);
  }, []);

  // ---- agents (their own list: the sidebar's) ----
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [agentPeople, setAgentPeople] = useState<Record<string, SharedPerson>>({});
  useEffect(() => {
    if (!isAgents) return undefined;
    let live = true;
    const load = () =>
      void listAgents(notebookId)
        .then((found) => {
          if (!live) return;
          setAgents(found);
          const makers = [...new Set(found.map((agent) => agent.created_by).filter(Boolean))];
          void fetchLibraryPeople(notebookId, makers).then((people) => live && setAgentPeople(people)).catch(() => undefined);
        })
        .catch(() => live && setAgents([]));
    load();
    window.addEventListener(AGENTS_CHANGED_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(AGENTS_CHANGED_EVENT, load);
    };
  }, [isAgents, notebookId]);

  // ---- unfolded rows: their sub-pages, read when unfolded ----
  const [expanded, setExpanded] = useState<ReadonlyMap<string, LibraryItem[] | null>>(() => new Map());
  const [childPeople, setChildPeople] = useState<Record<string, SharedPerson>>({});
  const toggleExpanded = (item: LibraryItem) => {
    if (expanded.has(item.id)) {
      setExpanded((current) => {
        const next = new Map(current);
        next.delete(item.id);
        return next;
      });
      return;
    }
    setExpanded((current) => new Map(current).set(item.id, null));
    void fetchLibrary({ notebookId, tab: "all", parentId: item.id, limit: 100 })
      .then((answer) => {
        setChildPeople((people) => ({ ...people, ...answer.people }));
        setExpanded((held) => (held.has(item.id) ? new Map(held).set(item.id, answer.items) : held));
      })
      .catch(() => setExpanded((held) => (held.has(item.id) ? new Map(held).set(item.id, []) : held)));
  };

  // ---- the rows as drawn (unfolded sub-pages under their page) ----
  const rows = useMemo<Row[]>(() => {
    if (isAgents) {
      const needle = debounced.toLocaleLowerCase();
      return (agents ?? [])
        .filter((agent) => !needle || agent.name.toLocaleLowerCase().includes(needle))
        .filter((agent) => creator === "anyone" || agent.your_level === "owner")
        .map((agent) => ({ key: `agent:${agent.id}`, type: "agent" as const, agent }));
    }
    const out: Row[] = [];
    const walk = (items: readonly LibraryItem[], depth: number, path: string) => {
      for (const item of items) {
        out.push({ key: `${path}/${item.id}`, type: "page", item, depth });
        const children = expanded.get(item.id);
        if (children && depth < 6) walk(children, depth + 1, `${path}/${item.id}`);
      }
    };
    walk(listing?.items ?? [], 0, "");
    return out;
  }, [agents, creator, debounced, expanded, isAgents, listing]);
  const people = useMemo(() => ({ ...(listing?.people ?? {}), ...childPeople, ...agentPeople }), [agentPeople, childPeople, listing]);

  // ---- selection ----
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null);
  // a different tab or question: nothing chosen or unfolded carries over (adjusted while rendering, React's way)
  const [selectionFor, setSelectionFor] = useState<object>(request);
  if (selectionFor !== request) {
    setSelectionFor(request);
    setSelected(new Set());
    setExpanded(new Map());
  }
  const pageRows = useMemo(() => rows.filter((row): row is Extract<Row, { type: "page" }> => row.type === "page"), [rows]);
  const itemById = useMemo(() => new Map(pageRows.map((row) => [row.item.id, row.item])), [pageRows]);
  const toggleRow = (id: string, on: boolean, range: boolean) => {
    // read now: the updater below may run after the anchor has moved to this row
    const order = pageRows.map((row) => row.item.id);
    const from = anchorRef.current ? order.indexOf(anchorRef.current) : -1;
    const to = order.indexOf(id);
    setSelected((current) => {
      const next = new Set(current);
      if (range && from >= 0 && to >= 0) {
        for (let at = Math.min(from, to); at <= Math.max(from, to); at++) {
          if (on) next.add(order[at]);
          else next.delete(order[at]);
        }
      } else if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    anchorRef.current = id;
  };
  const allSelected = pageRows.length > 0 && pageRows.every((row) => selected.has(row.item.id));
  const someSelected = !allSelected && pageRows.some((row) => selected.has(row.item.id));

  // ---- actions ----
  const openPage = (item: Pick<LibraryItem, "id" | "title" | "page_type" | "page_variant">) =>
    openWindow({
      type: "note",
      title: item.title || t("common.untitled"),
      meta: { notebookId, pageId: item.id, pageType: item.page_type || "document", ...(item.page_variant ? { pageVariant: item.page_variant } : {}) },
    });
  const openAgent = (agent: Agent) => openWindow({ type: "agent", title: agent.name, meta: { notebookId, agentId: agent.id } });
  const newPage = () => {
    if (isAgents) {
      openNewAgent(openWindow, notebookId, t("mrnoteWorkspace.agents.new"));
      return;
    }
    void createPageInside(notebookId, null, tab === "shared" ? "shared" : "private")
      .then((created) => openWindow({ type: "note", title: created.title || t("common.untitled"), meta: { notebookId, pageId: created.id, pageType: created.page_type || "document" } }))
      .catch(() => toast({ title: t("mrnoteWorkspace.workspace.trash.failed") }));
  };
  const offerUndo = (label: string, undo: () => Promise<void> | void) => {
    pushSidebarUndo({ label, undo });
    toast({
      title: label,
      action: (
        <ToastAction altText={t("mrnoteWorkspace.workspace.undo.action")} onClick={() => void undoSidebar()} data-testid="library-undo">
          {t("mrnoteWorkspace.workspace.undo.action")}
        </ToastAction>
      ),
    });
  };
  /** The chosen pages without those under another chosen one (a page carries its sub-pages). */
  const chosenRoots = (): LibraryItem[] => {
    const chosen = [...selected].map((id) => itemById.get(id)).filter((item): item is LibraryItem => Boolean(item));
    const ids = new Set(chosen.map((item) => item.id));
    return chosen.filter((item) => !item.parent_page_id || !ids.has(item.parent_page_id));
  };
  const selectedAddresses = [...selected].map((id) => favoriteAddress(notebookId, id));
  const allFavorite = selected.size > 0 && selectedAddresses.every((address) => sidebarPrefs.favorites.includes(address));
  const bulkFavorite = () => {
    const addresses = selectedAddresses;
    writeSidebarPrefs((current) => ({
      ...current,
      favorites: allFavorite
        ? current.favorites.filter((address) => !addresses.includes(address))
        : [...current.favorites, ...addresses.filter((address) => !current.favorites.includes(address))],
    }));
    toast({ title: t(allFavorite ? "mrnoteWorkspace.library.unfavorited" : "mrnoteWorkspace.library.favorited", { count: addresses.length }) });
    setSelected(new Set());
    if (tab === "favorites") setReload((value) => value + 1);
  };
  const bulkTrash = () => {
    const roots = chosenRoots();
    if (!roots.length) return;
    void (async () => {
      await flushPendingDocuments(4000);
      const gone = new Set<string>();
      for (const item of roots) {
        const trashed = await moveToTrash(notebookId, item.id);
        (trashed.length ? trashed : [item.id]).forEach((id) => gone.add(id));
      }
      for (const windowState of windowsRef.current) {
        const pageId = windowState.meta?.pageId;
        if (pageId && gone.has(pageId) && (!windowState.meta?.notebookId || windowState.meta.notebookId === notebookId)) closeWindow(windowState.id);
      }
    })().then(
      () => {
        setSelected(new Set());
        offerUndo(t("mrnoteWorkspace.workspace.undo.trashed"), async () => {
          for (const item of roots) await restoreFromTrash(notebookId, item.id);
        });
      },
      () => toast({ title: t("mrnoteWorkspace.workspace.trash.failed") }),
    );
  };
  // every page of the 工作区, for Move to's choice and plan (read when it opens)
  const [moveOpen, setMoveOpen] = useState(false);
  const allPages = useNotebookRecentPages(moveOpen ? notebookId : "");
  const treePages = (allPages ?? []) as unknown as (WorkspaceSidebarPage & TreePage)[];
  const moveTo = (targetId: string | null) => {
    const roots = chosenRoots();
    setMoveOpen(false);
    if (!roots.length || !allPages) return;
    let working: TreePage[] = treePages.map((page) => ({ ...page }));
    const moves: PageMove[] = [];
    for (const item of roots) {
      const planned = targetId
        ? planPageDrop(working, item.id, targetId, "inside")
        : [{ id: item.id, parent_page_id: null, sort_order: Math.max(0, ...working.filter((page) => !page.parent_page_id).map((page) => page.sort_order ?? 0)) + 10 }];
      if (!planned) continue;
      moves.push(...planned);
      working = working.map((page) => {
        const move = planned.find((entry) => entry.id === page.id);
        return move ? { ...page, parent_page_id: move.parent_page_id, sort_order: move.sort_order } : page;
      });
    }
    if (!moves.length) return;
    const back = inverseMoves(treePages, moves);
    void applyPageMoves(treePages, moves).then((done) => {
      dispatchNotebookPagesChanged(notebookId);
      if (!done) {
        toast({ title: t("mrnoteWorkspace.workspace.undo.failed") });
        return;
      }
      setSelected(new Set());
      offerUndo(t("mrnoteWorkspace.workspace.undo.moved"), async () => {
        // the pages as they are now (each move gave its page a new version)
        const now = await apiGet<{ items?: TreePage[] }>(`/api/v1/notebooks/${encodeURIComponent(notebookId)}/pages`).catch(() => null);
        await applyPageMoves(now?.items ?? working, back);
        dispatchNotebookPagesChanged(notebookId);
      });
    });
  };

  // ---- a row dragged out: onto the sidebar's tree, Favorites, Trash, a document, the canvas ----
  const dragStart = (event: ReactDragEvent<HTMLElement>, item: LibraryItem) => {
    noteDraggedPage(item.id);
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData(PAGE_TREE_DRAG_MIME, item.id);
    writeObjectTransfer(event.dataTransfer, objectTransferPayload(pageAddress(notebookId, item.id), { title: item.title, kind: "page" }));
  };

  // ---- sorting ----
  const shownSort: LibrarySort = prefs.sort ?? listing?.shownSort ?? { key: tab === "recents" ? "visited" : "edited", dir: "desc" };
  const sortBy = (key: LibrarySortKey) => writeLibraryPrefs((current) => ({ ...current, sort: nextSort(current.sort, key, shownSort) }));
  const header = (label: string, key: LibrarySortKey | null, testId: string, className?: string) => {
    const active = key !== null && shownSort.key === key;
    const content = (
      <>
        <span className={styles.headLabel}>{label}</span>
        {active ? (shownSort.dir === "asc" ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : null}
      </>
    );
    return (
      <div
        role="columnheader"
        className={`${styles.th} ${className ?? ""}`}
        aria-sort={active ? (shownSort.dir === "asc" ? "ascending" : "descending") : undefined}
        data-testid={testId}
      >
        {key && !isAgents ? (
          <button type="button" className={styles.sortButton} onClick={() => sortBy(key)} data-active={active || undefined}>
            {content}
          </button>
        ) : (
          <span className={styles.sortButton}>{content}</span>
        )}
      </div>
    );
  };
  const columnLabel = (column: LibraryColumn) =>
    isAgents && column === "edited"
      ? t("mrnoteWorkspace.library.col.lastRun")
      : t(column === "creator" ? "mrnoteWorkspace.workspace.quickFind.creator" : `mrnoteWorkspace.library.col.${column}`);
  const shownColumns = isAgents ? columns.filter((column) => column === "creator" || column === "source" || column === "edited") : columns;
  const gridTemplate = `40px minmax(200px, 2.4fr) ${shownColumns.map((column) => COLUMN_WIDTH[column]).join(" ")}`.trim();

  // ---- cells ----
  const personCell = (id: string | null) => {
    const person = id ? people[id] : undefined;
    if (!person) return <span className={styles.muted}>—</span>;
    return (
      <span className={styles.person}>
        <UserAvatar size={20} name={person.name || "?"} accentColor={person.accent_color ?? null} avatar={avatarFromWire(person)} />
        <span className={styles.ellipsis}>{person.name}</span>
      </span>
    );
  };
  const timeCell = (iso: string | null | undefined) =>
    iso ? (
      <time dateTime={iso} title={new Date(iso).toLocaleString(locale)} className={styles.time}>
        {libraryWhen(iso, locale)}
      </time>
    ) : (
      <span className={styles.muted}>—</span>
    );
  const sourceCell = (item: LibraryItem) => {
    const source = item.source;
    if (source.kind === "private") {
      return (
        <span className={styles.source}>
          <Lock size={14} aria-hidden="true" className={styles.sourceGlyph} />
          <span className={styles.ellipsis}>{t("mrnoteWorkspace.workspace.section.private")}</span>
        </span>
      );
    }
    if (source.kind === "workspace") {
      return (
        <span className={styles.source}>
          <WorkspaceSidebarIcon kind="notebooks" size={16} aria-hidden="true" />
          <span className={styles.ellipsis}>{source.title || t("common.untitled")}</span>
        </span>
      );
    }
    return (
      <button
        type="button"
        className={`${styles.source} ${styles.sourceLink}`}
        onClick={() => source.id && openPage({ id: source.id, title: source.title ?? "", page_type: source.page_type ?? "document", page_variant: source.page_variant })}
      >
        <span className={styles.sourceArt} aria-hidden="true">
          <PageTypeArtwork pageType={source.page_type ?? "document"} variant={source.kind === "database" ? "database" : source.page_variant} />
        </span>
        <span className={styles.ellipsis}>{source.title || t("common.untitled")}</span>
      </button>
    );
  };

  const pageRow = (row: Extract<Row, { type: "page" }>) => {
    const { item, depth } = row;
    const title = item.title || t("common.untitled");
    const open = expanded.has(item.id);
    const on = selected.has(item.id);
    return (
      <div
        key={row.key}
        role="row"
        className={styles.tr}
        style={{ gridTemplateColumns: gridTemplate }}
        data-selected={on || undefined}
        data-testid="library-row"
        data-page-id={item.id}
        data-kind={item.kind}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest("button, input")) return;
          openPage(item);
        }}
      >
        <div role="gridcell" className={styles.gutter}>
          <span
            className={styles.handle}
            draggable
            onDragStart={(event) => dragStart(event, item)}
            onDragEnd={() => noteDraggedPage(null)}
            title={t("mrnoteWorkspace.library.drag")}
            aria-hidden="true"
            data-testid="library-row-handle"
          >
            <GripVertical size={14} />
          </span>
          <Checkbox
            className={styles.check}
            checked={on}
            aria-label={t("mrnoteWorkspace.library.selectRow", { title })}
            onClick={(event: ReactMouseEvent<HTMLInputElement>) => {
              event.stopPropagation();
              toggleRow(item.id, !on, event.shiftKey);
            }}
            onChange={() => undefined}
            data-testid="library-row-check"
          />
        </div>
        <div role="gridcell" className={styles.nameCell} style={{ paddingInlineStart: 4 + depth * 22 }}>
          {item.child_count > 0 ? (
            <button
              type="button"
              className={styles.disclosure}
              data-open={open || undefined}
              aria-expanded={open}
              aria-label={t(open ? "mrnoteWorkspace.library.collapse" : "mrnoteWorkspace.library.expand")}
              onClick={() => toggleExpanded(item)}
              data-testid="library-row-expand"
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <span className={styles.disclosureSpace} aria-hidden="true" />
          )}
          <LibraryPageIcon item={item} className={styles.rowIcon} />
          <button type="button" className={styles.title} onClick={() => openPage(item)} title={title} data-testid="library-row-title">
            {title}
          </button>
          <button type="button" className={styles.openButton} onClick={() => openPage(item)} data-testid="library-row-open">
            {t("mrnoteWorkspace.workspace.library.open")}
          </button>
        </div>
        {shownColumns.map((column) => (
          <div role="gridcell" key={column} className={styles.td} data-column={column}>
            {column === "creator"
              ? personCell(item.created_by)
              : column === "source"
                ? sourceCell(item)
                : column === "edited"
                  ? timeCell(item.last_edited_at)
                  : column === "visited"
                    ? timeCell(item.last_visited_at)
                    : timeCell(item.created_at)}
          </div>
        ))}
        {open && expanded.get(item.id) === null ? <div className={styles.childLoading} aria-hidden="true" /> : null}
      </div>
    );
  };

  const agentRow = (row: Extract<Row, { type: "agent" }>) => {
    const { agent } = row;
    return (
      <div key={row.key} role="row" className={styles.tr} style={{ gridTemplateColumns: gridTemplate }} data-testid="library-agent-row">
        <div role="gridcell" className={styles.gutter} />
        <div role="gridcell" className={styles.nameCell}>
          <span className={styles.disclosureSpace} aria-hidden="true" />
          <AgentIcon icon={agent.icon} className={styles.agentIcon} />
          <button type="button" className={styles.title} onClick={() => openAgent(agent)} title={agent.name}>
            {agent.name || t("mrnoteWorkspace.agents.untitled")}
          </button>
          <button type="button" className={styles.openButton} onClick={() => openAgent(agent)}>
            {t("mrnoteWorkspace.workspace.library.open")}
          </button>
        </div>
        {shownColumns.map((column) => (
          <div role="gridcell" key={column} className={styles.td} data-column={column}>
            {column === "creator" ? (
              personCell(agent.created_by)
            ) : column === "source" ? (
              <span className={styles.source}>
                {agent.your_level === "owner" ? <Lock size={14} aria-hidden="true" className={styles.sourceGlyph} /> : null}
                <span className={styles.ellipsis}>
                  {t(agent.your_level === "owner" ? "mrnoteWorkspace.workspace.section.private" : "mrnoteWorkspace.workspace.section.shared")}
                </span>
              </span>
            ) : (
              timeCell(agent.last_run_at)
            )}
          </div>
        ))}
      </div>
    );
  };

  // ---- the view ----
  const loading = isAgents ? agents === null : listing === null && !failed;
  const empty = !loading && !failed && rows.length === 0;
  const tabs = LIBRARY_TABS.map((value) => ({ value, label: libraryTabLabel(value, t) }));
  const setTab = (value: LibraryTab) => {
    if (value === tab) return;
    writeLibraryPrefs((current) => ({ ...current, tab: value, sort: null }));
    setSearchOpen(false);
    setQuery("");
  };
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  const toolbar: ReactNode = (
    <div className={styles.tools}>
      <button
        type="button"
        className={styles.tool}
        data-on={filtered || undefined}
        aria-haspopup="dialog"
        aria-label={t("mrnoteWorkspace.workspace.quickFind.filters")}
        title={t("mrnoteWorkspace.workspace.quickFind.filters")}
        onClick={(event) => setMenu({ kind: "filter", anchor: event.currentTarget })}
        data-testid="library-filter"
      >
        <ListFilter size={16} aria-hidden="true" />
        {compact ? null : <span>{t("mrnoteWorkspace.workspace.quickFind.filters")}</span>}
      </button>
      {searchOpen || query ? (
        <span className={styles.searchField}>
          <Search size={14} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder={t("mrnoteWorkspace.library.search")}
            aria-label={t("mrnoteWorkspace.library.search")}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setQuery("");
                setSearchOpen(false);
              }
            }}
            onBlur={() => !query && setSearchOpen(false)}
            data-testid="library-search"
          />
        </span>
      ) : (
        <button
          type="button"
          className={styles.tool}
          aria-label={t("mrnoteWorkspace.library.search")}
          title={t("mrnoteWorkspace.library.search")}
          onClick={() => setSearchOpen(true)}
          data-testid="library-search-open"
        >
          <Search size={16} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className={styles.tool}
        aria-haspopup="dialog"
        aria-label={t("mrnoteWorkspace.library.display")}
        title={t("mrnoteWorkspace.library.display")}
        onClick={(event) => setMenu({ kind: "display", anchor: event.currentTarget })}
        data-testid="library-display"
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <div ref={rootRef} className={styles.root} data-testid="library-window" data-window-id={windowId} data-compact={compact || undefined}>
      <header className={styles.head}>
        <span className={styles.headIcon} aria-hidden="true">
          <WorkspaceSidebarIcon kind="pages" size={26} />
        </span>
        <h1 className={styles.heading}>{t("mrnoteWorkspace.library.title")}</h1>
        <button type="button" className={styles.newPage} onClick={newPage} data-testid="library-new-page">
          {isAgents ? t("mrnoteWorkspace.agents.new") : t("mrnoteWorkspace.workspace.newPage")}
        </button>
      </header>
      <div className={styles.bar}>
        <div className={styles.tabs} role="tablist" aria-label={t("mrnoteWorkspace.library.title")}>
          {tabs.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              data-on={tab === value || undefined}
              className={styles.tab}
              onClick={() => setTab(value)}
              data-testid={`library-tab-${value}`}
            >
              {label}
            </button>
          ))}
        </div>
        {toolbar}
      </div>
      <div className={styles.tableScroll} role="grid" aria-busy={loading || undefined} aria-rowcount={rows.length + 1} data-testid="library-table">
        <div role="row" className={`${styles.tr} ${styles.headRow}`} style={{ gridTemplateColumns: gridTemplate }}>
          <div role="columnheader" className={styles.gutter}>
            {isAgents ? null : (
              <Checkbox
                className={styles.check}
                data-visible={selected.size > 0 || undefined}
                checked={allSelected}
                ref={(node) => {
                  if (node) node.indeterminate = someSelected;
                }}
                aria-label={t("mrnoteWorkspace.library.selectAll")}
                onChange={(event) => setSelected(event.target.checked ? new Set(pageRows.map((row) => row.item.id)) : new Set())}
                data-testid="library-select-all"
              />
            )}
          </div>
          {header(t("mrnoteWorkspace.library.col.name"), "title", "library-head-name", styles.nameHead)}
          {shownColumns.map((column) => (
            <Fragment key={column}>{header(columnLabel(column), column === "source" ? null : COLUMN_SORT[column], `library-head-${column}`)}</Fragment>
          ))}
        </div>
        {loading
          ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
              <div key={index} className={`${styles.tr} ${styles.skeletonRow}`} style={{ gridTemplateColumns: gridTemplate }} aria-hidden="true" data-testid="library-skeleton">
                <span />
                <span className={styles.skeletonBar} style={{ width: `${55 + ((index * 17) % 35)}%` }} />
                {shownColumns.map((column) => <span key={column} className={styles.skeletonBar} style={{ width: "60%" }} />)}
              </div>
            ))
          : null}
        {failed ? (
          <div className={styles.empty} data-testid="library-failed">
            <p>{t("mrnoteWorkspace.library.loadFailed")}</p>
            <button type="button" className={styles.emptyAction} onClick={() => { setFailedFor(null); setReload((value) => value + 1); }}>
              {t("mrnoteWorkspace.library.retry")}
            </button>
          </div>
        ) : null}
        {empty ? (
          <div className={styles.empty} data-testid="library-empty">
            <span className={styles.emptyArt} aria-hidden="true">
              <WorkspaceSidebarIcon kind="pages" size={40} />
            </span>
            <p>{debounced || filtered ? t("mrnoteWorkspace.library.empty.filtered") : t(`mrnoteWorkspace.library.empty.${tab}`)}</p>
            {debounced || filtered ? (
              <button
                type="button"
                className={styles.emptyAction}
                onClick={() => {
                  setQuery("");
                  setKinds(new Set());
                  setCreator("anyone");
                  setEdited("any");
                }}
              >
                {t("mrnoteWorkspace.library.filter.clear")}
              </button>
            ) : tab === "recents" || tab === "favorites" || tab === "meetings" || tab === "windows" ? null : (
              <button type="button" className={styles.emptyAction} onClick={newPage}>
                {isAgents ? t("mrnoteWorkspace.agents.new") : t("mrnoteWorkspace.workspace.newPage")}
              </button>
            )}
          </div>
        ) : null}
        {rows.map((row) => (row.type === "page" ? pageRow(row) : agentRow(row)))}
        {!isAgents && listing?.next ? (
          <div ref={sentinelRef} className={`${styles.tr} ${styles.skeletonRow}`} style={{ gridTemplateColumns: gridTemplate }} aria-hidden="true">
            <span />
            <span className={styles.skeletonBar} style={{ width: "40%" }} />
          </div>
        ) : null}
      </div>
      {selected.size > 0 ? (
        <div className={styles.bulk} role="toolbar" aria-label={t("mrnoteWorkspace.library.selected", { count: selected.size })} data-testid="library-bulk">
          <span className={styles.bulkCount}>{t("mrnoteWorkspace.library.selected", { count: selected.size })}</span>
          <button type="button" className={styles.bulkButton} onClick={bulkFavorite} data-testid="library-bulk-favorite">
            <Star size={14} aria-hidden="true" />
            <span>{t(allFavorite ? "mrnoteWorkspace.workspace.favorite.remove" : "mrnoteWorkspace.workspace.favorite.add")}</span>
          </button>
          <button type="button" className={styles.bulkButton} onClick={() => setMoveOpen(true)} data-testid="library-bulk-move">
            <FolderInput size={14} aria-hidden="true" />
            <span>{t("mrnoteWorkspace.workspace.menu.moveTo")}</span>
          </button>
          <button type="button" className={`${styles.bulkButton} ${styles.bulkDanger}`} onClick={bulkTrash} data-testid="library-bulk-trash">
            <Trash2 size={14} aria-hidden="true" />
            <span>{t("mrnoteWorkspace.workspace.menu.trash")}</span>
          </button>
          <button
            type="button"
            className={styles.bulkClose}
            aria-label={t("mrnoteWorkspace.library.clearSelection")}
            title={t("mrnoteWorkspace.library.clearSelection")}
            onClick={() => setSelected(new Set())}
            data-testid="library-bulk-clear"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {menu?.kind === "filter" ? (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} width={260} label={t("mrnoteWorkspace.workspace.quickFind.filters")} testId="library-filter-menu">
          {isAgents ? null : (
            <>
              <MenuLabel>{t("mrnoteWorkspace.library.filter.type")}</MenuLabel>
              {LIBRARY_KINDS.map((kind) => (
                <MenuItem
                  key={kind}
                  active={kinds.has(kind)}
                  icon={<LibraryPageIcon item={kindSample(kind)} className={styles.menuArt} />}
                  hint={kinds.has(kind) ? <Check size={14} aria-hidden="true" /> : null}
                  onSelect={() => setKinds((current) => {
                    const next = new Set(current);
                    if (!next.delete(kind)) next.add(kind);
                    return next;
                  })}
                  testId={`library-filter-kind-${kind}`}
                >
                  {libraryKindLabel(kind, t)}
                </MenuItem>
              ))}
              <MenuSeparator />
            </>
          )}
          <MenuLabel>{t("mrnoteWorkspace.workspace.quickFind.creator")}</MenuLabel>
          {(["anyone", "me"] as const).map((value) => (
            <MenuItem key={value} active={creator === value} hint={creator === value ? <Check size={14} aria-hidden="true" /> : null} onSelect={() => setCreator(value)} testId={`library-filter-creator-${value}`}>
              {t(`mrnoteWorkspace.workspace.quickFind.${value}`)}
            </MenuItem>
          ))}
          {isAgents ? null : (
            <>
              <MenuSeparator />
              <MenuLabel>{t("mrnoteWorkspace.workspace.quickFind.edited")}</MenuLabel>
              {(["any", "week", "month", "year"] as const).map((value) => (
                <MenuItem key={value} active={edited === value} hint={edited === value ? <Check size={14} aria-hidden="true" /> : null} onSelect={() => setEdited(value)} testId={`library-filter-edited-${value}`}>
                  {t(`mrnoteWorkspace.workspace.quickFind.within.${value}`)}
                </MenuItem>
              ))}
            </>
          )}
          {filtered ? (
            <>
              <MenuSeparator />
              <MenuItem onSelect={() => { setKinds(new Set()); setCreator("anyone"); setEdited("any"); }} testId="library-filter-clear">
                {t("mrnoteWorkspace.library.filter.clear")}
              </MenuItem>
            </>
          ) : null}
        </Popover>
      ) : null}
      {menu?.kind === "display" ? (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} width={240} label={t("mrnoteWorkspace.library.display")} testId="library-display-menu">
          <MenuLabel>{t("mrnoteWorkspace.library.display")}</MenuLabel>
          <MenuItem active disabled onSelect={() => undefined} hint={<Check size={14} aria-hidden="true" />}>
            {t("mrnoteWorkspace.library.col.name")}
          </MenuItem>
          {LIBRARY_COLUMNS.map((column) => {
            const on = prefs.columns.includes(column);
            return (
              <MenuItem
                key={column}
                active={on}
                hint={on ? <Check size={14} aria-hidden="true" /> : null}
                onSelect={() => writeLibraryPrefs((current) => ({
                  ...current,
                  columns: on ? current.columns.filter((entry) => entry !== column) : LIBRARY_COLUMNS.filter((entry) => entry === column || current.columns.includes(entry)),
                }))}
                testId={`library-display-${column}`}
              >
                {t(column === "creator" ? "mrnoteWorkspace.workspace.quickFind.creator" : `mrnoteWorkspace.library.col.${column}`)}
              </MenuItem>
            );
          })}
        </Popover>
      ) : null}
      {moveOpen && allPages && chosenRoots()[0] ? (
        <MoveToPicker
          page={treePages.find((page) => page.id === chosenRoots()[0].id) ?? ({ ...chosenRoots()[0], sort_order: 0 } as unknown as WorkspaceSidebarPage)}
          pages={(() => {
            // no chosen page, nor anything under one, is a place to move them to
            const blocked = new Set(chosenRoots().map((item) => item.id));
            let grew = true;
            while (grew) {
              grew = false;
              for (const page of treePages) {
                if (page.parent_page_id && blocked.has(page.parent_page_id) && !blocked.has(page.id)) {
                  blocked.add(page.id);
                  grew = true;
                }
              }
            }
            const first = chosenRoots()[0].id;
            return treePages.filter((page) => page.id === first || !blocked.has(page.id));
          })()}
          onClose={() => setMoveOpen(false)}
          onChoose={moveTo}
        />
      ) : null}
    </div>
  );
}
