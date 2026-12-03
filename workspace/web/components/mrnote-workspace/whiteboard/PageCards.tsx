"use client";













/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslations } from "next-intl";

import type { BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";
import { PAGE_CARD_SIZE, type PageCardPlace, type PageMapStore } from "@/lib/mrnote-workspace/whiteboard/page-map";

/** The page map the cards are drawn from: the shared board's (SharedPageMap) or a local one (tests). */
export type PageMapLike = Pick<PageMapStore, "all" | "get" | "perform" | "undo" | "forget" | "subscribe">;
import { objectIconSvg } from "@/components/console/editor/native-document/object-graph/objectIcons";
import { fetchPageSummaries } from "@/lib/mrnote-workspace/whiteboard/client";
import { reducedMotionNow } from "@/lib/reduce-motion";

import { BoardCard, type BoardCardStore } from "./BoardCard";
import styles from "./whiteboard.module.css";

export interface PageInfo {
  readonly id: string;
  readonly title?: string | null;
  readonly page_type?: string | null;
  readonly parent_page_id?: string | null;
  readonly updated_at?: string | null;
}

interface Props {
  store: PageMapLike;
  notebookId: string;
  pages: ReadonlyMap<string, PageInfo>;
  childCount(pageId: string): number;
  selected: string | null;
  scale(): number;
  onSelect(pageId: string | null): void;
  onOpen(pageId: string, place: PageCardPlace): void;
  onNewChild(pageId: string): void;
  /** Pages folded into their folder's card: not drawn. */
  hidden?: ReadonlySet<string>;
  /** A card a click opens (a tab's card from the switch: its window comes back where it is). */
  opensOnClick?(pageId: string): boolean;
}

export function PageCards(props: Props) {
  const places = useSyncExternalStore(
    useCallback((listener: () => void) => props.store.subscribe(listener), [props.store]),
    () => props.store.all(),
    () => props.store.all(),
  );
  // their first words, all at once
  useEffect(() => {
    // every card's status (readable, no access, gone) and the shown cards' words: one request
    const ids = Object.keys(places);
    requestSummaries(
      props.notebookId,
      ids.map((id) => ({ id, updated_at: props.pages.get(id)?.updated_at ?? null })),
    );
  }, [places, props.notebookId, props.pages]);
  const version = useSyncExternalStore(subscribeSummaries, () => summaryVersion, () => 0);
  // a card whose page the server says is gone (deleted, archived, not this notebook's) leaves this device's map
  useEffect(() => {
    const gone = Object.keys(places).filter((id) => summaries.get(id)?.status === "gone");
    if (gone.length) props.store.forget(gone);
  }, [places, props.store, version]);
  return (
    <>
      {Object.entries(places).map(([pageId, place]) => {
        if (props.hidden?.has(pageId)) return null;
        const page = props.pages.get(pageId);
        if (!page) {
          // a page this reader may not open: a neutral card, no title, nothing to open (§13); a gone one is dropped
          return summaries.get(pageId)?.status === "no_access" ? <NoAccessCard key={pageId} pageId={pageId} place={place} /> : null;
        }
        return (
          <PageCard
            key={pageId}
            {...props}
            pageId={pageId}
            place={place}
            page={page}
            summary={place.view === "card" ? (summaries.get(pageId)?.text ?? "") : ""}
          />
        );
      })}
    </>
  );
}

// ---- growing out of the parent and back (SUBPAGES-ON-CANVAS-DESIGN §3): from the parent's right edge, one after
// another; none with reduced motion --------------------------------------------------------------------------------
const growing = new Map<string, { from: { x: number; y: number }; index: number }>();
const ENTER_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const EXIT_EASE = "cubic-bezier(0.4, 0, 1, 1)";

/** Cards about to be placed by Expand: each grows out of `from` (the parent's right edge, world units) in turn. */
export function markGrowing(ids: readonly string[], from: { x: number; y: number }): void {
  if (reducedMotionNow()) return;
  ids.forEach((id, index) => growing.set(id, { from, index }));
}

/** Collapse: the cards go back into `to` (the parent's right edge); resolves when they are there (at once with reduced motion). */
export function shrinkCards(ids: readonly string[], to: { x: number; y: number }): Promise<void> {
  if (reducedMotionNow() || typeof document === "undefined") return Promise.resolve();
  const runs = ids.flatMap((id) => {
    const node = document.querySelector<HTMLElement>(`[data-page-card="${CSS.escape(id)}"]`);
    if (!node || typeof node.animate !== "function") return [];
    const from = node.style.transform;
    const animation = node.animate(
      [
        { transform: from, opacity: 1 },
        { transform: `translate(${to.x}px, ${to.y - node.offsetHeight * 0.3}px) scale(0.6)`, opacity: 0 },
      ],
      { duration: 160, easing: EXIT_EASE, fill: "forwards" },
    );
    return [animation.finished.catch(() => undefined)];
  });
  return Promise.all(runs).then(() => undefined);
}

// ---- the cards' first words: every card on the canvas asked for in ONE request, kept for the session, asked again
// for a page that changed (its updated_at) -- never a request a card --------------------------------------------
const summaries = new Map<string, { status: "readable" | "no_access" | "gone"; text: string; updatedAt: string | null }>();
const asked = new Set<string>();
const summaryListeners = new Set<() => void>();
let summaryVersion = 0;

export function requestSummaries(notebookId: string, pages: readonly { id: string; updated_at?: string | null }[]): void {
  const want = pages.filter((page) => {
    const known = summaries.get(page.id);
    // kept unless the page changed since (times compared as times: the two answers write them differently)
    if (known && (!page.updated_at || !known.updatedAt || Date.parse(known.updatedAt) >= Date.parse(page.updated_at) - 1000)) return false;
    return !asked.has(`${page.id}@${page.updated_at ?? ""}`);
  });
  if (!want.length) return;
  want.forEach((page) => asked.add(`${page.id}@${page.updated_at ?? ""}`));
  for (let at = 0; at < want.length; at += 200) {
    void fetchPageSummaries(notebookId, want.slice(at, at + 200).map((page) => page.id))
      .then((answer) => {
        for (const [id, summary] of Object.entries(answer)) summaries.set(id, { status: summary.status ?? "readable", text: summary.text ?? "", updatedAt: summary.updated_at ?? null });
        summaryVersion += 1;
        summaryListeners.forEach((listener) => listener());
      })
      .catch(() => undefined);
  }
}

function subscribeSummaries(listener: () => void): () => void {
  summaryListeners.add(listener);
  return () => summaryListeners.delete(listener);
}

/** For tests: forget the session's summaries. */
export function resetSummariesForTest(): void {
  summaries.clear();
  asked.clear();
}

function NoAccessCard({ pageId, place }: { pageId: string; place: PageCardPlace }) {
  const t = useTranslations("console-notebooks");
  return (
    <div
      className={styles.pageCard}
      data-page-card={pageId}
      data-no-access=""
      data-testid="whiteboard-page-card-no-access"
      style={{ transform: `translate(${place.x}px, ${place.y}px)`, width: place.w, height: Math.min(place.h, 96) }}
    >
      <div className={styles.pageCardNoAccess}>
        <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: objectIconSvg("lock") }} />
        {t("mrnoteWorkspace.whiteboard.pageCardNoAccess")}
      </div>
    </div>
  );
}

const PageCard = memo(function PageCard(props: Props & { pageId: string; place: PageCardPlace; page: PageInfo; summary: string }) {
  const t = useTranslations("console-notebooks");
  const k = (key: string, values?: Record<string, string | number>) => t(`mrnoteWorkspace.whiteboard.${key}`, values);
  const { store, pageId, place, page } = props;
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const selected = props.selected === pageId;
  const title = page.title?.trim() || t("common.untitled");
  const count = props.childCount(pageId);
  const [grow] = useState(() => growing.get(pageId) ?? null);
  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (!grow || !node || typeof node.animate !== "function") return;
    growing.delete(pageId);
    node.animate(
      [
        { transform: `translate(${grow.from.x}px, ${grow.from.y - place.h * 0.3}px) scale(0.6)`, opacity: 0 },
        { transform: `translate(${place.x}px, ${place.y}px)`, opacity: 1 },
      ],
      { duration: 300, delay: grow.index * 30, easing: ENTER_EASE, fill: "backwards" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the card comes
  }, []);
  const summary = props.summary;

  /** A press moves it (or, from the corner, sizes it); kept on release as one step. */
  const press = (event: ReactPointerEvent, how: "move" | "size") => {
    if (event.button !== 0) return;
    const target = event.target as Element;
    if (how === "move" && target.closest("button, [data-page-card-control], .mr-object__body")) return;
    event.stopPropagation();
    event.preventDefault();
    props.onSelect(pageId);
    const node = nodeRef.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    const x0 = event.clientX;
    const y0 = event.clientY;
    const scale = props.scale() || 1;
    let next = place;
    const move = (each: PointerEvent) => {
      const dx = Math.round((each.clientX - x0) / scale);
      const dy = Math.round((each.clientY - y0) / scale);
      next =
        how === "move"
          ? { ...place, x: place.x + dx, y: place.y + dy }
          : { ...place, w: Math.max(160, place.w + dx), h: Math.max(96, place.h + dy) };
      node.style.transform = `translate(${next.x}px, ${next.y}px)`;
      node.style.width = `${next.w}px`;
      node.style.height = `${next.h}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      if (next !== place) store.perform({ [pageId]: next });
      else if (how === "move" && props.opensOnClick?.(pageId)) props.onOpen(pageId, place);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };

  const setView = (view: PageCardPlace["view"]) => {
    if (view === place.view) return;
    const size = PAGE_CARD_SIZE[view];
    store.perform({ [pageId]: { ...place, view, w: size.w, h: size.h } });
  };

  // the embed: the page drawn by the shared host, as an object card is (its store is this card's)
  const element: BoardElement = {
    id: `page-card-${pageId}`,
    kind: "card",
    xywh: [place.x, place.y, place.w, place.h],
    z: "a",
    group_id: null,
    data: { address: `mr://${props.notebookId}/${pageId}`, mode: "snapshot" },
    version: 1,
  };
  const cardStore: BoardCardStore = {
    editable: true,
    perform: (ops) => {
      if (ops.some((op) => op.op === "delete")) store.perform({ [pageId]: null });
    },
    performQuiet: () => undefined,
  };

  return (
    <div
      ref={nodeRef}
      className={styles.pageCard}
      data-page-card={pageId}
      data-view={place.view}
      data-selected={selected ? "" : undefined}
      data-testid="whiteboard-page-card"
      data-growing={grow ? "" : undefined}
      style={{ transform: `translate(${place.x}px, ${place.y}px)`, width: place.w, height: place.h }}
      onPointerDown={(event) => press(event, "move")}
      onDoubleClick={(event) => {
        event.stopPropagation();
        props.onOpen(pageId, place);
      }}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "Enter") props.onOpen(pageId, place);
        else if ((event.key === "Delete" || event.key === "Backspace") && selected) {
          event.preventDefault();
          event.stopPropagation();
          store.perform({ [pageId]: null });
        }
      }}
    >
      <div className={styles.pageCardHead}>
        <span className={styles.pageCardIcon} aria-hidden="true" dangerouslySetInnerHTML={{ __html: objectIconSvg(page.page_type === "document" || !page.page_type ? "page" : page.page_type) }} />
        <span className={styles.pageCardTitle} title={title}>{title}</span>
        <span className={styles.pageCardViews} role="radiogroup" aria-label={k("pageCardView")} data-page-card-control="">
          {(["card", "embed"] as const).map((view) => (
            <button
              key={view}
              type="button"
              role="radio"
              aria-checked={place.view === view}
              className={styles.pageCardView}
              onClick={() => setView(view)}
              data-testid={`whiteboard-page-card-view-${view}`}
            >
              {k(`pageCardView_${view}`)}
            </button>
          ))}
        </span>
      </div>
      {place.view === "embed" ? (
        <div className={styles.pageCardEmbed}>
          <BoardCard store={cardStore} element={element} notebookId={props.notebookId} />
        </div>
      ) : (
        <div className={styles.pageCardBody}>
          {summary ? <p className={styles.pageCardSummary} data-testid="whiteboard-page-card-summary">{summary}</p> : <span className={styles.pageCardHint}>{k("pageCardOpenHint")}</span>}
          {count > 0 ? <span className={styles.pageCardCount}>{k("subpageCount", { count })}</span> : null}
        </div>
      )}
      {selected ? (
        <>
          <button
            type="button"
            className={styles.grow}
            data-side="right"
            aria-label={k("newSubpage")}
            title={k("newSubpage")}
            data-testid="whiteboard-page-card-new-child"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              props.onNewChild(pageId);
            }}
          >
            +
          </button>
          <div className={styles.resize} data-corner="se" data-testid="whiteboard-page-card-resize" onPointerDown={(event) => press(event, "size")} />
        </>
      ) : null}
    </div>
  );
});
