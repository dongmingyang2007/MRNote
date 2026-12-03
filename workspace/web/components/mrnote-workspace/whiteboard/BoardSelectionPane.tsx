"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useTranslations } from "next-intl";

import { OfficeTaskPane } from "@/components/office-ribbon/OfficeTaskPane";
import { OfficeSelectionPaneList, OfficeSelectionPaneRow, type OfficeSelectionPaneMove } from "@/components/office-ribbon/OfficeSelectionPaneList";
import { selectionPaneDropOrder } from "@/components/office-ribbon/officeSelectionPaneReorder";
import { Boxes, FileText, ImageIcon, LayoutPanelTop, StickyNote } from "@/components/office-ribbon/icons/houseIcons";
import type { BoardElement, BoardOp } from "@/lib/mrnote-workspace/whiteboard/model";
import { blockWords, canvasKindOf } from "@/lib/mrnote-workspace/whiteboard/ppt/block-element";
import { settleOrder, stackMove, stackOrder, type StackToken, type StackWindow } from "@/lib/mrnote-workspace/whiteboard/unified-z";

import styles from "./whiteboard.module.css";

interface Board {
  order(): readonly string[];
  get(id: string): BoardElement | undefined;
  readonly editable: boolean;
}

const ORDER = "canvas";
const keyOf = (token: StackToken) => `${token.kind === "window" ? "w" : "e"}:${token.id}`;
const tokenOf = (key: string): StackToken => (key.startsWith("w:") ? { kind: "window", id: key.slice(2) } : { kind: "element", id: key.slice(2) });

/** The words a thing shows, for its row (a note's first line, a box's words). */
function wordsOf(element: BoardElement): string {
  if (element.kind === "block") {
    const words = blockWords(element);
    return words.length > 40 ? `${words.slice(0, 40)}…` : words;
  }
  const doc = element.data.doc as { content?: { content?: { text?: string }[] }[] } | undefined;
  const text = (doc?.content ?? []).flatMap((block) => (block.content ?? []).map((run) => run.text ?? "")).join(" ").trim();
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

export function BoardSelectionPane(props: {
  board: Board;
  windows: readonly StackWindow[];
  windowTitles: ReadonlyMap<string, string>;
  selection: ReadonlySet<string>;
  onSelect(id: string, additive: boolean): void;
  onWindow(id: string): void;
  /** A move made here: the things' ops (one step of the undo) and the windows' stacking. */
  onMoved(moved: { ops: BoardOp[]; windows: string[] | null }): void;
  onClose(): void;
}) {
  const t = useTranslations("console-notebooks");
  const order = stackOrder(props.board, props.windows);
  const frontFirst = [...order].reverse();
  const kindName = (element: BoardElement) => {
    // a block is named as what it is in the deck (an upgraded text box still reads "Text")
    const kind = canvasKindOf(element);
    const key =
      kind === "sticky" ? "mrnoteWorkspace.canvasDock.sticky"
        : kind === "text" ? "mrnoteWorkspace.canvasDock.text"
          : kind === "smartart" ? "mrnoteWorkspace.canvasDock.smartart"
            : kind === "image" ? "mrnoteWorkspace.canvasDock.image"
              : kind === "icon" ? "mrnoteWorkspace.canvasDock.icon"
                : kind === "equation" ? "mrnoteWorkspace.canvasDock.equation"
                  : kind === "ink" ? "mrnoteWorkspace.canvasDock.pen"
                    : "mrnoteWorkspace.canvasDock.shape";
    return t(key);
  };
  const move = (paneMove: OfficeSelectionPaneMove) => {
    if (paneMove.container !== ORDER || !props.board.editable) return;
    const tokens = paneMove.keys.map(tokenOf);
    if (paneMove.kind === "step") {
      props.onMoved(stackMove(props.board, props.windows, tokens, paneMove.direction === "forward" ? "bringForward" : "sendBackward"));
      return;
    }
    const wanted = selectionPaneDropOrder(frontFirst.map(keyOf), new Set(paneMove.keys), paneMove.slot);
    const after = [...wanted].reverse().map(tokenOf);
    const moved = new Set(tokens.filter((token) => token.kind === "element").map((token) => token.id));
    props.onMoved(settleOrder(props.board, props.windows, order, after, moved));
  };
  return (
    <div className={styles.selectionPane} data-whiteboard-toolbar="" onPointerDown={(event) => event.stopPropagation()}>
      <OfficeTaskPane
        title={t("toolbar.selectionPane")}
        closeLabel={t("presentation.selectionPane.close")}
        onClose={props.onClose}
        testIdPrefix="whiteboard-selection"
        testId="whiteboard-selection-pane"
        closeTestId="whiteboard-selection-pane-close"
        dockRight
      >
        <p className={styles.selectionPaneHelp}>{t("presentation.selectionPane.help")}</p>
        <OfficeSelectionPaneList
          isEmpty={frontFirst.length === 0}
          emptyLabel={t("toolbar.selectionPane")}
          listLabel={t("toolbar.selectionPane")}
          reorder={props.board.editable ? { onMove: move, hint: t("presentation.selectionPane.reorderHelp") } : null}
        >
          {frontFirst.map((token, index) => {
            const key = keyOf(token);
            if (token.kind === "window") {
              return (
                <OfficeSelectionPaneRow
                  key={key}
                  drag={{ key, container: ORDER, movable: props.board.editable }}
                  icon={<LayoutPanelTop size={17} aria-hidden />}
                  label={props.windowTitles.get(token.id) || t("pages.untitled")}
                  position={{ index: index + 1, setSize: frontFirst.length }}
                  selected={false}
                  reorderable={props.board.editable}
                  tabIndex={index === 0 ? 0 : -1}
                  testId="whiteboard-selection-pane-row"
                  rowData={{ "data-object-kind": "window", "data-pane-key": key }}
                  onClick={() => props.onWindow(token.id)}
                />
              );
            }
            const element = props.board.get(token.id)!;
            const words = wordsOf(element);
            const shownKind = canvasKindOf(element);
            const icon =
              shownKind === "sticky" ? <StickyNote size={17} aria-hidden />
                : shownKind === "text" ? <FileText size={17} aria-hidden />
                  : shownKind === "image" ? <ImageIcon size={17} aria-hidden />
                    : <Boxes size={17} aria-hidden />;
            return (
              <OfficeSelectionPaneRow
                key={key}
                drag={{ key, container: ORDER, movable: props.board.editable && element.data.lock !== true }}
                icon={icon}
                label={words ? `${kindName(element)} · ${words}` : kindName(element)}
                position={{ index: index + 1, setSize: frontFirst.length }}
                selected={props.selection.has(token.id)}
                reorderable={props.board.editable && element.data.lock !== true}
                tabIndex={index === 0 ? 0 : -1}
                testId="whiteboard-selection-pane-row"
                rowData={{ "data-object-kind": element.kind, "data-pane-key": key }}
                onClick={(event) => props.onSelect(token.id, event.ctrlKey || event.metaKey)}
              />
            );
          })}
        </OfficeSelectionPaneList>
      </OfficeTaskPane>
    </div>
  );
}
