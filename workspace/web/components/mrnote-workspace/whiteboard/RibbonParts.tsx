"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { OfficeHomeCommand, OfficeHomeRibbonGroup } from "@/components/office-ribbon/OfficeHomeRibbon";

import styles from "./whiteboard.module.css";

export interface RibbonPart {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly node: ReactNode;
}

const FOLDED_WIDTH_GUESS = 72;

export function RibbonParts({ parts }: { parts: readonly RibbonPart[] }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const openWidths = useRef(new Map<string, number>());
  
  // folded part's width it opened, overflowed and folded again without end, "Maximum update depth exceeded")
  const foldedAt = useRef(new Map<string, { available: number; content: number }>());
  const [folded, setFolded] = useState<readonly string[]>([]);
  const [shown, setShown] = useState<string | null>(null);

  const fit = useCallback(() => {
    const track = trackRef.current;
    const ribbon = track?.parentElement;
    if (!track || !ribbon) return;
    // each part as drawn: an open one's width is kept for when it is folded, a folded one's for when it opens again
    let content = 0;
    let count = 0;
    const foldedWidths = new Map<string, number>();
    for (const node of Array.from(track.children) as HTMLElement[]) {
      const id = node.dataset.part;
      if (!id) continue;
      const width = node.getBoundingClientRect().width;
      content += width;
      count += 1;
      if (node.dataset.folded !== undefined) foldedWidths.set(id, width);
      else openWidths.current.set(id, width);
    }
    content += (Number.parseFloat(getComputedStyle(track).columnGap) || 0) * Math.max(0, count - 1);
    const style = getComputedStyle(ribbon);
    const max = Number.parseFloat(style.maxWidth);
    const available = (Number.isFinite(max) ? max : ribbon.clientWidth) - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0) - 2;
    setFolded((now) => {
      if (content > available + 1) {
        // the furthest open part along folds
        const open = parts.filter((part) => !now.includes(part.id));
        const last = open[open.length - 1];
        if (!last || open.length <= 1) return now;
        foldedAt.current.set(last.id, { available, content });
        return [...now, last.id];
      }
      // room: the first folded part opens again, when its open width fits in place of its own folded button, and the
      // ribbon has more room, or the rest of it is narrower, than when it folded
      const first = now[now.length - 1];
      if (first) {
        const width = openWidths.current.get(first);
        if (width === undefined) return now;
        const estimate = content - (foldedWidths.get(first) ?? FOLDED_WIDTH_GUESS) + width;
        const at = foldedAt.current.get(first);
        const changed = !at || available > at.available + 1 || estimate < at.content - 1;
        if (estimate <= available && changed) {
          foldedAt.current.delete(first);
          return now.slice(0, -1);
        }
      }
      return now;
    });
  }, [parts]);

  useLayoutEffect(() => {
    fit();
  });
  useLayoutEffect(() => {
    const onResize = () => fit();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fit]);
  // a press outside an open folded panel closes it
  useLayoutEffect(() => {
    if (!shown) return undefined;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(`[data-part="${shown}"], [data-radix-popper-content-wrapper], [role='menu'], [role='listbox'], [role='dialog']`)) return;
      setShown(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [shown]);

  return (
    <div ref={trackRef} className={`${styles.ribbonTrack} note-editor-ribbon-track`} data-folded-parts={folded.length || undefined}>
      {parts.map((part) =>
        folded.includes(part.id) ? (
          <div key={part.id} className={styles.ribbonPart} data-part={part.id} data-folded="" data-ribbon-inline-contents="">
            <OfficeHomeRibbonGroup label={part.label} testId={`whiteboard-ribbon-fold-${part.id}`}>
              <OfficeHomeCommand
                active={shown === part.id}
                ariaExpanded={shown === part.id}
                icon={part.icon}
                label={part.label}
                onClick={() => setShown((now) => (now === part.id ? null : part.id))}
                testId={`whiteboard-ribbon-fold-${part.id}-button`}
                variant="large"
              />
            </OfficeHomeRibbonGroup>
            {shown === part.id ? (
              <div className={styles.ribbonFoldPanel} role="group" aria-label={part.label} data-testid={`whiteboard-ribbon-fold-${part.id}-panel`}>
                {part.node}
              </div>
            ) : null}
          </div>
        ) : (
          <div key={part.id} className={styles.ribbonPart} data-part={part.id} data-ribbon-inline-contents="">
            {part.node}
          </div>
        ),
      )}
    </div>
  );
}
