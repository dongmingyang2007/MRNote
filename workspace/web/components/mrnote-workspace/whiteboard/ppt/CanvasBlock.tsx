"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { PresentationBlockView } from "@/components/notebook/contents/presentation/PresentationBlockView";
import { defaultPresentationTheme } from "@/lib/presentation-theme";
import type { BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";
import { blockWords, elementBlock } from "@/lib/mrnote-workspace/whiteboard/ppt/block-element";
import { iconColor, isIconBlock, isPictureBlock } from "@/lib/mrnote-workspace/whiteboard/ppt/picture";
import { canvasImageUrl } from "@/lib/mrnote-workspace/whiteboard/client";
import { EMU_PER_PX } from "@/lib/mrnote-workspace/whiteboard/ppt/canvas-deck-host";
import { emptyPlaceholderPromptBlock, layoutPlaceholderPrompt } from "@/lib/presentation/text-editing-host";
import { smartArtLabelAtDrawnSize } from "@/lib/presentation/text-layout-css";
import type { PresentationBlock, PresentationTextBlock } from "@/components/console/editor/native-document/documentCommands";

const THEME = defaultPresentationTheme();

/** A SmartArt label or a Name and Title box: the shapes PowerPoint shows "[Text]" in while they are empty. */
function isSmartArtPromptSlot(block: PresentationBlock): boolean {
  const record = block as unknown as Record<string, unknown>;
  return record.smartArtRole === "label" || typeof record.smartArtTitleIndex === "number";
}

/**
 * Where a picture or icon block's drawing comes from (CANVAS-PPT-PORT P3): the block keeps no `src` -- a picture's is
 * its attachment's address, an icon's the library's SVG in its Graphics Fill (the deck's own Insert > Icons drawing,
 * `officeIconSvg`). Undefined for any other block; null while it is being found.
 */
function useBlockSource(element: BoardElement): string | null | undefined {
  const picture = isPictureBlock(element);
  const icon = isIconBlock(element);
  const attachment = picture ? String(element.data.attachment ?? "") : "";
  const iconId = icon ? String(element.data.icon ?? "") : "";
  const color = icon ? iconColor(element) : "";
  const [source, setSource] = useState<{ key: string; src: string } | null>(null);
  const key = picture ? `a:${attachment}` : icon ? `i:${iconId}:${color}` : "";
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    const found = picture
      ? canvasImageUrl(attachment)
      : Promise.all([import("@/lib/office-icons/catalog"), import("@/lib/office-icons/icon-svg")]).then(([catalog, svg]) => {
          const entry = catalog.officeIconCatalog().find((each) => each.id === iconId);
          const markup = entry ? svg.officeIconSvg(entry, color) : null;
          if (!markup) throw new Error("icon");
          return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
        });
    void found.then((src) => {
      if (live) setSource({ key, src });
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [attachment, color, iconId, key, picture]);
  if (!key) return undefined;
  return source?.key === key ? source.src : null;
}

/** An empty SmartArt shape's "[Text]" prompt as the deck fits it in its shape (null: not an empty prompt slot). */
function promptBlock(element: BoardElement, t: (key: string) => string): PresentationBlock | null {
  const own = elementBlock(element);
  if (!own || !isSmartArtPromptSlot(own) || blockWords(element) !== "") return null;
  const [, , w, h] = element.xywh;
  const sized = { ...own, width: Math.round(w * EMU_PER_PX), height: Math.round(h * EMU_PER_PX) } as PresentationBlock;
  const prompt = layoutPlaceholderPrompt(sized, t);
  return prompt ? (emptyPlaceholderPromptBlock(sized as PresentationTextBlock, prompt) as PresentationBlock) : null;
}

const promptSize = (block: PresentationBlock | null): number | null => {
  const size = ((block as unknown as { style?: { fontSize?: unknown } } | null)?.style ?? {}).fontSize;
  return typeof size === "number" && size > 0 ? size : null;
};

/** A prompt block drawn at `size` (its paragraphs' own sizes too). */
function promptAt(block: PresentationBlock, size: number): PresentationBlock {
  const record = block as unknown as Record<string, unknown>;
  const style = (record.style ?? {}) as Record<string, unknown>;
  const paragraphs = (record.paragraphs as Record<string, unknown>[] | undefined)?.map((paragraph) => {
    const own = paragraph.style as Record<string, unknown> | undefined;
    return own && typeof own.fontSize === "number" ? { ...paragraph, style: { ...own, fontSize: size } } : paragraph;
  });
  return { ...record, style: { ...style, fontSize: size }, ...(paragraphs ? { paragraphs } : {}) } as unknown as PresentationBlock;
}

export default function CanvasBlock({ element, promptSiblings, promptHidden, fitScale }: {
  element: BoardElement;
  

  promptSiblings?: () => readonly BoardElement[];
  /** The graphic is not being worked on (nothing of it selected): its empty shapes are drawn empty, as a show or a
   *  file has them -- PowerPoint shows "[Text]" while the graphic is being edited only. */
  promptHidden?: boolean;
  


  fitScale?: number | null;
}) {
  const source = useBlockSource(element);
  const [, , w, h] = element.xywh;
  const t = useTranslations("console-notebooks");
  const prompt = useMemo(() => {
    const own = promptHidden ? null : promptBlock(element, t);
    if (!own) return null;
    // the graphic's one size, its prompts fitted with its words (PowerPoint's): the label's own size at that scale
    const labelSize = ((elementBlock(element) as unknown as { style?: { fontSize?: unknown } } | null)?.style ?? {}).fontSize;
    if (typeof fitScale === "number" && typeof labelSize === "number" && labelSize > 0) return promptAt(own, Math.max(1, Math.round(labelSize * fitScale * 100) / 100));
    // one size for the graphic: the smallest any of its empty shapes fits the prompt at
    let size = promptSize(own);
    for (const sibling of promptSiblings?.() ?? []) {
      if (sibling.id === element.id) continue;
      const each = promptSize(promptBlock(sibling, t));
      if (each !== null && (size === null || each < size)) size = each;
    }
    return size !== null ? promptAt(own, size) : own;
  }, [element, fitScale, promptHidden, promptSiblings, t]);
  const block = useMemo(() => {
    if (prompt) return prompt;
    const own = elementBlock(element);
    return own && typeof fitScale === "number" && fitScale < 1 ? smartArtLabelAtDrawnSize(own, fitScale) : own;
  }, [element, fitScale, prompt]);
  const bounds = useMemo(() => ({ width: Math.max(1, w), height: Math.max(1, h) }), [w, h]);
  const drawn = useMemo(() => {
    if (!block) return block;
    if (typeof source === "string") return { ...block, src: source } as PresentationBlock;
    // a shape's own size: its preset is worked out at it (a block without one is a 100 px square, stretched to the box:
    
    return block.type === "shape" ? ({ ...block, width: Math.round(Math.max(1, w) * EMU_PER_PX), height: Math.round(Math.max(1, h) * EMU_PER_PX) } as PresentationBlock) : block;
  }, [block, h, source, w]);
  if (!block || !drawn) return null;
  // a picture or icon whose drawing is still being found: the board's pending picture
  if (source === null) return <span data-board-block={block.type} data-pending="" style={{ position: "absolute", inset: 0, background: "rgb(0 0 0 / 0.04)", borderRadius: 4 }} aria-hidden="true" />;
  return (
    <div data-board-block={block.type} data-smartart-prompt={prompt ? "" : undefined} style={{ position: "absolute", inset: 0 }}>
      <PresentationBlockView block={drawn} bounds={bounds} theme={THEME} fillParent staticMedia showAnimations={false} />
    </div>
  );
}
