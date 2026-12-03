"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { VibePresetArt } from "@/components/notebook/windows/VibePresetArt";
import type { VibeWindowEntry } from "@/lib/vibe-library-sdk";

export interface WindowGridWords {
  readonly search: string;
  readonly empty: string;
  readonly untitled: string;
}

function titleOf(entry: VibeWindowEntry, words: WindowGridWords): string {
  return entry.title || entry.default_title || words.untitled;
}

function metaOf(entry: VibeWindowEntry, locale: string): string {
  const parts: string[] = [];
  if (entry.language) parts.push(entry.language);
  const when = entry.updated_at ?? entry.created_at;
  if (when) {
    const date = new Date(when);
    if (!Number.isNaN(date.getTime())) parts.push(date.toLocaleDateString(locale || undefined, { month: "short", day: "numeric" }));
  }
  return parts.join(" · ");
}

export function WindowChooserGrid({
  entries,
  words,
  locale,
  onChoose,
  autoFocus = true,
}: {
  entries: readonly VibeWindowEntry[];
  words: WindowGridWords;
  locale: string;
  onChoose: (entry: VibeWindowEntry) => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const grid = useRef<HTMLUListElement | null>(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter((entry) => titleOf(entry, words).toLowerCase().includes(q)) : entries;
  }, [entries, query, words]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (!autoFocus) return;
    grid.current?.querySelector<HTMLElement>("[data-window-card]")?.focus({ preventScroll: true });
  }, [autoFocus]);
  const columns = () => {
    const first = grid.current?.querySelector<HTMLElement>("[data-window-card]");
    const width = grid.current?.clientWidth ?? 0;
    return first && width ? Math.max(1, Math.round(width / (first.offsetWidth + 12))) : 1;
  };
  const move = (to: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, to));
    setActive(next);
    grid.current?.querySelectorAll<HTMLElement>("[data-window-card]")[next]?.focus();
  };
  return (
    <div className="mr-window-grid">
      {entries.length > 6 ? (
        <input
          className="mr-window-grid__search"
          type="search"
          placeholder={words.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); move(0); }
            if (event.key === "Enter" && shown[0]) { event.preventDefault(); onChoose(shown[0]); }
          }}
          data-testid="window-grid-search"
        />
      ) : null}
      {shown.length ? (
        <ul
          ref={grid}
          className="mr-window-grid__cards"
          role="listbox"
          onKeyDown={(event) => {
            const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() }[event.key];
            if (step !== undefined) { event.preventDefault(); move(active + step); }
            else if ((event.key === "Enter" || event.key === " ") && shown[active]) { event.preventDefault(); onChoose(shown[active]); }
          }}
        >
          {shown.map((entry, index) => (
            <li key={entry.page_id} className="mr-window-grid__item" style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
              <button
                type="button"
                className="mr-window-grid__card"
                role="option"
                aria-selected={index === active}
                tabIndex={index === active ? 0 : -1}
                data-window-card=""
                data-testid="window-embed-choice"
                data-art-host=""
                onFocus={() => setActive(index)}
                onClick={() => onChoose(entry)}
              >
                <span className="mr-window-grid__art">
                  <VibePresetArt templateId={entry.template_id} cover={entry.cover} />
                </span>
                <span className="mr-window-grid__body">
                  <span className="mr-window-grid__title" title={titleOf(entry, words)}>{titleOf(entry, words)}</span>
                  <span className="mr-window-grid__meta">{metaOf(entry, locale)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mr-window-chooser__empty">{words.empty}</div>
      )}
    </div>
  );
}

/** The grid mounted in `host` (a dialog built without React); its unmount. */
export function mountWindowChooserGrid(
  host: HTMLElement,
  props: { entries: readonly VibeWindowEntry[]; words: WindowGridWords; locale: string; onChoose: (entry: VibeWindowEntry) => void; autoFocus?: boolean },
): () => void {
  const root = createRoot(host);
  root.render(<WindowChooserGrid {...props} />);
  return () => queueMicrotask(() => root.unmount());
}
