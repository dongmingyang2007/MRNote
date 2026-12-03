"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * The Text Pane of a deck SmartArt on the canvas (CANVAS-PPT-PORT P2): PowerPoint's pane (the shared
 * OfficeSmartArtTextPane, as the deck, the sheet and the PDF host it) beside the graphic, its rows the graphic's
 * outline; each edit -- words, a row added, promoted, demoted, moved, merged, pasted or deleted -- is the shared
 * outline rule's next outline, laid out again by the shared engine (applyDeckSmartArtOutline: queued, one step of the
 * undo each).
 */

import { useRef, useState } from "react";

import { OfficeSmartArtTextPane } from "@/components/office-ribbon/OfficeSmartArtTextPane";
import { useOfficeSmartArtTextPaneLabels } from "@/components/office-ribbon/officeSmartArtPlaceholders";
import {
  smartArtOutlineAfterAdd,
  smartArtOutlineAfterDelete,
  smartArtOutlineAfterDemote,
  smartArtOutlineAfterInsert,
  smartArtOutlineAfterMerge,
  smartArtOutlineAfterMove,
  smartArtOutlineAfterPaste,
  smartArtOutlineAfterPromote,
  smartArtOutlineAfterTextEdit,
} from "@/lib/office-smartart/design-model";
import type { SmartArtKind } from "@/lib/office-smartart/model";
import { MAX_SMARTART_OUTLINE_TEXT_LENGTH, type SmartArtOutlineItem } from "@/lib/office-smartart/outline";
import type { BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";
import { applyDeckSmartArtOutline, type DeckOutlineChange } from "@/lib/mrnote-workspace/whiteboard/ppt/smartart-commands";
import type { BoardStore } from "@/lib/mrnote-workspace/whiteboard/store";

export default function DeckSmartArtTextPane(props: {
  store: BoardStore;
  group: BoardElement;
  outline: readonly SmartArtOutlineItem[];
  writable: boolean;
  topKey: () => string;
  /** A command written (or not): the host keeps the graphic selected. */
  onDone: () => void;
  onClose: () => void;
}) {
  const labels = useOfficeSmartArtTextPaneLabels();
  // the part of the canvas that is seen: right of the workspace sidebar that floats over it (the pane beside the
  // graphic stood under the sidebar, its title cut off); measured each time the pane is placed
  const seen = useRef<HTMLDivElement | null>(null);
  const seenArea = () => {
    const area = seen.current;
    const view = document.querySelector("[data-testid='notebook-canvas-viewport']")?.getBoundingClientRect();
    if (!area || !view) return null;
    const sidebar = document.querySelector("[data-workspace-sidebar]")?.getBoundingClientRect().right ?? 0;
    const left = Math.max(view.left, sidebar + 16);
    area.style.left = `${Math.round(left)}px`;
    area.style.top = `${Math.round(view.top)}px`;
    area.style.width = `${Math.max(1, Math.round(view.right - left))}px`;
    area.style.height = `${Math.max(1, Math.round(view.height))}px`;
    return area;
  };
  const [selected, setSelected] = useState<string | null>(props.outline[0]?.id ?? null);
  const [busy, setBusy] = useState(0);
  const kind = String((props.group.data.smartart as { kind?: unknown } | undefined)?.kind ?? "") as SmartArtKind;
  const commit = (change: DeckOutlineChange) => {
    setBusy((count) => count + 1);
    void applyDeckSmartArtOutline(props.store, props.group.id, (outline, liveKind) => {
      const next = change(outline, liveKind);
      if (next?.selectedItemId) setSelected(next.selectedItemId);
      return next;
    }, props.topKey).finally(() => {
      setBusy((count) => count - 1);
      props.onDone();
    });
  };
  const can = (item: SmartArtOutlineItem) => ({
    canPromote: Boolean(props.writable && smartArtOutlineAfterPromote(props.outline, item.id, kind)),
    canDemote: Boolean(props.writable && smartArtOutlineAfterDemote(props.outline, item.id, kind)),
    canDelete: Boolean(props.writable && smartArtOutlineAfterDelete(props.outline, item.id)),
    canMoveUp: Boolean(props.writable && smartArtOutlineAfterMove(props.outline, item.id, "up", kind)),
    canMoveDown: Boolean(props.writable && smartArtOutlineAfterMove(props.outline, item.id, "down", kind)),
    readOnly: !props.writable,
  });
  return (
    <>
    <div ref={seen} aria-hidden="true" style={{ position: "fixed", visibility: "hidden", pointerEvents: "none" }} />
    <OfficeSmartArtTextPane
      testIdPrefix="whiteboard"
      labels={labels}
      bounds={seenArea}
      anchor={() => document.querySelector(`[data-board-id="${props.group.id}"]`) ?? document.querySelector(`[data-smartart-group="${props.group.id}"]`)}
      layoutId={kind}
      outline={props.outline}
      selectedItemId={selected}
      maxTextLength={MAX_SMARTART_OUTLINE_TEXT_LENGTH}
      canAddItem={props.writable}
      busy={busy > 0}
      itemState={(item) => can(item)}
      onClose={props.onClose}
      onSelect={setSelected}
      onCommitText={(itemId, text) => commit((outline) => smartArtOutlineAfterTextEdit(outline, itemId, text))}
      onAddAfter={(itemId, text, nextText) => commit((outline, live) => smartArtOutlineAfterAdd(outline, itemId, nextText ?? "", live as SmartArtKind, { itemId, text }))}
      onAddShape={(itemId, text) => commit((outline, live) => smartArtOutlineAfterInsert(outline, itemId, "after", "", live as SmartArtKind, { itemId, text }))}
      onPromote={(itemId, text) => commit((outline, live) => smartArtOutlineAfterPromote(outline, itemId, live as SmartArtKind, { itemId, text }))}
      onDemote={(itemId, text) => commit((outline, live) => smartArtOutlineAfterDemote(outline, itemId, live as SmartArtKind, { itemId, text }))}
      onDelete={(itemId) => commit((outline) => smartArtOutlineAfterDelete(outline, itemId))}
      onMoveUp={(itemId, text) => commit((outline, live) => smartArtOutlineAfterMove(outline, itemId, "up", live as SmartArtKind, { itemId, text }))}
      onMoveDown={(itemId, text) => commit((outline, live) => smartArtOutlineAfterMove(outline, itemId, "down", live as SmartArtKind, { itemId, text }))}
      onMerge={(keepId, text, goneId) => commit((outline) => smartArtOutlineAfterMerge(outline, keepId, goneId, text))}
      onPasteLines={(itemId, text, lines) => commit((outline) => smartArtOutlineAfterPaste(outline, itemId, text, lines))}
    />
    </>
  );
}
