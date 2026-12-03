/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * A deck text box on the canvas, formatted by the canvas ribbon's Font and Paragraph groups (CANVAS-PPT-PORT P5): the
 * ribbon reads the box as a canvas text box (`deckTextView`) and its patches are done the deck's way on the text box
 * selected whole -- Home's object path for the font (`homeObjectBlocksWithPatch`: face, size in points, bold, italic,
 * underline, colour on every run, as PowerPoint's Home formats a selected text box), the paragraph path for alignment
 * and line spacing (`textBlockWithParagraphFormat` on every paragraph), and WordArt / Text Outline / Text Effects as
 * the words' text paint (`formatTextBlockRunSelection`). Read back through Home's own state
 * (`presentationHomeObjectTextState`, `paragraphFormatSelectionState`): what the deck draws is what the ribbon shows.
 * Loaded with the ribbon (it holds the deck's text modules), not with the board.
 */
import type { PresentationBlock, PresentationTextBlock } from "@/components/console/editor/native-document/documentCommands";
import type { SmartArtNodeTextFormatPatch } from "@/lib/office-smartart/text-format";
import { officeWordArtRecipe } from "@/lib/office-wordart-gallery";
import type { OfficeTextPaint } from "@/lib/office-text-paint";
import { presentationHomeObjectTextState } from "@/lib/presentation-home-object-text";
import { textFromRuns } from "@/lib/presentation-runs";
import {
  listLibraryItemOfRow,
  POWERPOINT_BULLET_LIBRARY,
  rowsWithListLibraryItem,
  type PresentationListLibraryItem,
} from "@/lib/presentation-bullet-library";
import {
  formatTextBlockRunSelection,
  homeObjectBlocksWithPatch,
  paragraphFormatSelectionState,
  paragraphsWithRunsFromTextBlock,
  textBlockWithIndentShift,
  textBlockWithListCleared,
  textBlockWithListMarker,
  textBlockWithListRows,
  textBlockWithListToggle,
  textBlockWithParagraphFormat,
} from "@/lib/presentation-text-buttons";

import { docFromText, type BoardElement } from "../model";
import type { TextBoxPatch } from "../text-format";
import { runPatchOf } from "../text-runs";
import { blockFontPx, blockRuns } from "./block-element";

const HEX = /^#[0-9a-f]{6}$/i;

function blockOf(element: BoardElement): PresentationTextBlock {
  return { ...((element.data.block ?? {}) as Record<string, unknown>), id: element.id } as unknown as PresentationTextBlock;
}

/**
 * A deck text box as the canvas ribbon reads a canvas text box: its face, size (px), bold / italic / underline, colour
 * (Home's effective values: a value its words disagree on reads as none), alignment and line spacing, and its words.
 */
export function deckTextView(element: BoardElement): BoardElement {
  const block = blockOf(element);
  const state = presentationHomeObjectTextState({ text: [block as unknown as PresentationBlock] as never, charts: [] });
  const paragraph = paragraphFormatSelectionState(block, null);
  const runs = blockRuns(element);
  const { block: _block, legacy: _legacy, ...beside } = element.data;
  void _block;
  void _legacy;
  return {
    ...element,
    kind: "text",
    data: {
      ...beside,
      runs,
      doc: docFromText(textFromRuns(runs)),
      font_size: typeof state.fontSizePt === "number" && !state.fontSizeMixed ? Math.round(((state.fontSizePt * 4) / 3) * 100) / 100 : blockFontPx(element),
      ...(state.fontFamily && !state.fontFamilyMixed ? { font: state.fontFamily } : {}),
      ...(state.bold === true ? { bold: true } : {}),
      ...(state.italic === true ? { italic: true } : {}),
      ...(state.underline !== "none" && state.underline !== "mixed" ? { underline: true } : {}),
      ...(state.color && !state.colorMixed ? { color: state.color } : {}),
      ...(paragraph.align === "center" || paragraph.align === "right" ? { align: paragraph.align } : {}),
      ...(typeof paragraph.lineSpacing === "number" ? { line_height: paragraph.lineSpacing } : {}),
    },
  };
}

/**
 * The canvas ribbon's text box patch on a deck text box selected whole, as the data patch that writes it (its next
 * block, and the element's own keys beside it), or null when nothing it says applies.
 */
export function deckTextData(element: BoardElement, patch: TextBoxPatch): Record<string, unknown> | null {
  let block = blockOf(element);
  const before = block;
  // the Font group: Home's object path (sizes in points)
  const font: SmartArtNodeTextFormatPatch = {};
  if ("font" in patch) font.fontFamily = patch.font ?? undefined;
  if (typeof patch.font_size === "number") font.fontSizePt = Math.round(((patch.font_size * 3) / 4) * 100) / 100;
  if ("bold" in patch) font.bold = patch.bold === true;
  if ("italic" in patch) font.italic = patch.italic === true;
  if ("underline" in patch) font.underline = patch.underline === true ? "single" : undefined;
  const color = "text_fill" in patch ? patch.text_fill : "color" in patch ? patch.color : undefined;
  if (color !== undefined && (color === null || HEX.test(color))) font.color = color ?? undefined;
  if (Object.keys(font).length) {
    const written = homeObjectBlocksWithPatch([block as unknown as PresentationBlock], { text: [block as unknown as PresentationBlock] as never, charts: [] }, font);
    if (written?.[0]) block = written[0] as unknown as PresentationTextBlock;
  }
  // the Paragraph group: every paragraph's alignment / line spacing
  const paragraph: Record<string, unknown> = {};
  if (patch.align) paragraph.align = patch.align;
  if ("line_height" in patch) paragraph.lineSpacing = patch.line_height ?? undefined;
  if (Object.keys(paragraph).length) block = textBlockWithParagraphFormat(block, paragraph, null) ?? block;
  // WordArt, Text Outline, Text Effects: the words' paint (one paint for the box selected whole, read off its first run)
  const paintKeys = ["wordart", "text_outline", "text_outline_width", "text_effect"] as const;
  if (paintKeys.some((key) => key in patch)) {
    const only: TextBoxPatch = {};
    for (const key of paintKeys) if (key in patch) (only as Record<string, unknown>)[key] = patch[key];
    const run = runPatchOf(only);
    if (run) {
      const first = blockRuns(element)[0]?.style;
      const style = run(first);
      if (only.wordart?.style && !officeWordArtRecipe(only.wordart.style)) delete style.textPaint;
      block = formatTextBlockRunSelection(block, block.id, null, { ...style, ...(style.textPaint ? { textPaint: style.textPaint as OfficeTextPaint } : {}) }) ?? block;
    }
  }
  const beside: Record<string, unknown> = {};
  if ("lock_aspect" in patch) beside.lock_aspect = patch.lock_aspect ?? null;
  if (block === before && !Object.keys(beside).length) return null;
  return { ...beside, ...(block === before ? {} : { block: { ...(block as unknown as Record<string, unknown>), id: element.id } }) };
}

/** A Bullets / Numbering / indent command of the Paragraph group (PowerPoint's Home), on the box selected whole. */
export type DeckTextListCommand =
  | { kind: "toggle"; list: "bullet" | "number" }
  | { kind: "item"; item: PresentationListLibraryItem }
  | { kind: "none" }
  | { kind: "indent"; delta: -1 | 1 };

/**
 * The box's list as the Paragraph group shows it: bullets, numbering, none or mixed (its rows disagree), and the
 * library item its rows draw when they agree on one (`numbers`: the locale's numbering library).
 */
export function deckTextList(element: BoardElement, numbers: readonly PresentationListLibraryItem[]): { kind: "bullet" | "number" | "none" | "mixed"; itemId: string | null } {
  const block = blockOf(element);
  const rows = paragraphsWithRunsFromTextBlock(block);
  if (!rows.length) return { kind: "none", itemId: null };
  const kinds = new Set(rows.map((row) => (row.bullet === "bullet" || row.bullet === "number" ? row.bullet : "none")));
  const kind = kinds.size === 1 ? ([...kinds][0] as "bullet" | "number" | "none") : "mixed";
  if (kind !== "bullet" && kind !== "number") return { kind, itemId: null };
  const ids = new Set(rows.map((row) => listLibraryItemOfRow(row, kind === "number" ? numbers : POWERPOINT_BULLET_LIBRARY, block as unknown as { bulletChar?: string; numberFormat?: string })));
  return { kind, itemId: ids.size === 1 ? ([...ids][0] ?? null) : null };
}

/**
 * A list command on a deck text box selected whole, through the deck's own writers as its Home does them (Bullets /
 * Numbering toggled: textBlockWithListToggle; a gallery glyph or format: textBlockWithListMarker; another library
 * item: rowsWithListLibraryItem on every row; None: textBlockWithListCleared; Decrease / Increase List Level:
 * textBlockWithIndentShift). The data patch, or null when the deck refuses it.
 */
export function deckTextListData(element: BoardElement, command: DeckTextListCommand): Record<string, unknown> | null {
  const block = blockOf(element);
  let next: PresentationTextBlock | null = null;
  if (command.kind === "toggle") next = textBlockWithListToggle(block, command.list, null);
  else if (command.kind === "none") next = textBlockWithListCleared(block, null);
  else if (command.kind === "indent") next = textBlockWithIndentShift(block, command.delta, null);
  else {
    const { item } = command;
    if (item.kind === "bullet" && item.glyph !== undefined) next = textBlockWithListMarker(block, "bullet", item.glyph === "\u2022" ? undefined : item.glyph, null);
    else if (item.kind === "number" && item.format !== undefined) next = textBlockWithListMarker(block, "number", item.format, null);
    else next = textBlockWithListRows(block, null, (rows, span) => rowsWithListLibraryItem(rows, span, item));
  }
  if (!next || next === block) return null;
  return { block: { ...(next as unknown as Record<string, unknown>), id: element.id } };
}
