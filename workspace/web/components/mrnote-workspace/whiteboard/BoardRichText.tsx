"use client";
















/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";

import { reconcileTextRunsAfterEdit, textEditDelta, textRunSlice } from "@/lib/presentation-point-runs";
import { mergeRuns, runsFromText, textFromRuns, type TextRun } from "@/lib/presentation-runs";
import { presentationPreviewComposing, presentationPreviewPlainText, presentationPreviewSelection, setPresentationPreviewSelection } from "@/lib/presentation/text-selection";
import { formatRuns, runCss } from "@/lib/mrnote-workspace/whiteboard/text-runs";
import type { TextBoxPatch } from "@/lib/mrnote-workspace/whiteboard/text-format";

import styles from "./whiteboard.module.css";

/** The clipboard type of runs copied from a canvas text box (kept when pasted into one). */
export const BOARD_RUNS_MIME = "application/x-mrai-board-runs";

export interface BoardRichTextEditor {
  /** The words selected now (or last, before a press went to the ribbon), as offsets in the box's words. */
  selection(): { start: number; end: number } | null;
  /** A format on the words selected: true when it was applied (a selection to apply it to). */
  format(patch: TextBoxPatch): boolean;
}

const editors = new Map<string, BoardRichTextEditor>();

/** The words selected in a box being written, for the ribbon to show their format (PowerPoint's: the ribbon reads
 * the selection's runs, or the caret's). A new object each time they change. */
export interface BoardRichTextSelection {
  readonly runs: readonly TextRun[];
  readonly start: number;
  readonly end: number;
}
const selections = new Map<string, BoardRichTextSelection>();
const watchers = new Map<string, Set<() => void>>();
function said(id: string, selection: BoardRichTextSelection | null) {
  const before = selections.get(id);
  if (selection && before && before.runs === selection.runs && before.start === selection.start && before.end === selection.end) return;
  if (selection) selections.set(id, selection);
  else selections.delete(id);
  for (const watcher of watchers.get(id) ?? []) watcher();
}
export function subscribeBoardRichText(id: string, watcher: () => void): () => void {
  const set = watchers.get(id) ?? new Set();
  set.add(watcher);
  watchers.set(id, set);
  return () => {
    set.delete(watcher);
    if (!set.size) watchers.delete(id);
  };
}
export function boardRichTextSelection(id: string): BoardRichTextSelection | null {
  return selections.get(id) ?? null;
}

/** The text box being written in, by its element id (the ribbon's way to the words selected). */
export function boardRichTextEditor(id: string): BoardRichTextEditor | undefined {
  return editors.get(id);
}

const KEY = "data-run-style";

/** The spans as the runs: only those whose words or style differ are touched (a span a run). */
export function paintRuns(root: HTMLElement, runs: readonly TextRun[]): "kept" | "touched" | "drawn" {
  const nodes = [...root.childNodes];
  const plain = nodes.every((node) => node instanceof HTMLElement && node.tagName === "SPAN" && node.hasAttribute(KEY) && node.childNodes.length <= 1 && (!node.firstChild || node.firstChild.nodeType === Node.TEXT_NODE));
  const style = (span: HTMLElement, run: TextRun) => {
    const key = JSON.stringify(run.style ?? null);
    if (span.getAttribute(KEY) === key) return false;
    span.setAttribute(KEY, key);
    span.removeAttribute("style");
    for (const [name, value] of Object.entries(runCss(run.style))) {
      if (value === undefined || value === null || value === "") continue;
      const css = name.replace(/^Webkit/u, "-webkit-").replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
      span.style.setProperty(css, typeof value === "number" && !/^(font-weight|opacity|line-height|z-index)$/u.test(css) ? `${value}px` : String(value));
    }
    return true;
  };
  const make = (run: TextRun) => {
    const span = root.ownerDocument.createElement("span");
    span.textContent = run.text;
    style(span, run);
    return span;
  };
  if (!plain) {
    root.replaceChildren(...runs.map(make));
    return "drawn";
  }
  let touched = false;
  runs.forEach((run, index) => {
    const span = nodes[index] as HTMLElement | undefined;
    if (!span) {
      root.append(make(run));
      touched = true;
      return;
    }
    if (span.textContent !== run.text) {
      span.textContent = run.text;
      touched = true;
    }
    if (style(span, run)) touched = true;
  });
  for (const extra of nodes.slice(runs.length)) {
    extra.remove();
    touched = true;
  }
  return touched ? "touched" : "kept";
}

export function BoardRichText(props: {
  id: string;
  runs: readonly TextRun[];
  editing: boolean;
  placeholder: string;
  size: number;
  centered: boolean;
  /** The box's own look (its font, its WordArt): what a run without its own wears. */
  paint?: CSSProperties;
  onCommit(runs: TextRun[], how: "blur" | "escape" | "next"): void;
  /** A format the ribbon put on the words selected, to keep (one step of the undo). */
  onRuns(runs: TextRun[]): void;
  onNeedHeight?(height: number): void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const idRef = useRef(props.id);
  idRef.current = props.id;
  const runsRef = useRef<TextRun[]>(mergeRuns(props.runs));
  const textRef = useRef(textFromRuns(runsRef.current));
  const lastSelection = useRef<{ start: number; end: number } | null>(null);
  const howRef = useRef<"blur" | "escape" | "next">("blur");
  const composing = useRef(false);
  /** The writing's end was said (blur, Esc): the writing closed otherwise (a press elsewhere after the ribbon) says it. */
  const committed = useRef(false);
  /** Which setting-up of the writing is the live one (a clean-up commits only if no newer one followed it). */
  const writingSession = useRef(0);
  const { onNeedHeight } = props;

  // the runs from outside (the room, an undo, the ribbon) drawn, the caret kept where it was. Outside words are those
  // that changed there: the board drawn again hands the same stored words in a new array, and taking them for news
  
  // input method's letters (they are drawn when the board next is, its composition over).
  const stored = useRef<string | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const next = mergeRuns(props.runs);
    const key = JSON.stringify(next);
    if (props.editing && (stored.current === key || composing.current)) return;
    stored.current = key;
    // (being written: what the browser already shows is these runs -- nothing to draw)
    if (props.editing && JSON.stringify(next) === JSON.stringify(runsRef.current) && node.childNodes.length === next.length && presentationPreviewPlainText(node) === textRef.current) return;
    runsRef.current = next;
    textRef.current = textFromRuns(next);
    const at = props.editing ? presentationPreviewSelection(node, textRef.current.length) : null;
    paintRuns(node, next);
    if (at && props.editing) setPresentationPreviewSelection(node, at.start, at.end);
  }, [props.runs, props.editing]);

  const measure = useCallback(() => {
    const node = ref.current;
    if (!node || !onNeedHeight) return;
    if (node.scrollHeight > node.clientHeight + 1) {
      const item = node.closest<HTMLElement>("[data-board-id]");
      onNeedHeight(node.scrollHeight + (item ? item.offsetHeight - node.clientHeight : 0));
    }
  }, [onNeedHeight]);
  useLayoutEffect(() => {
    measure();
  });

  /** The words read after the browser changed them: one edit, the runs reconciled, only differing spans touched. */
  const read = useCallback(() => {
    const node = ref.current;
    if (!node || composing.current || presentationPreviewComposing(node)) return;
    const before = textRef.current;
    const after = presentationPreviewPlainText(node);
    if (after === before && node.childNodes.length === runsRef.current.length) return;
    const caret = presentationPreviewSelection(node, after.length);
    const runs = reconcileTextRunsAfterEdit(before, after, runsRef.current, textEditDelta(before, after, lastSelection.current ?? undefined)) ?? runsFromText(after);
    runsRef.current = runs;
    textRef.current = after;
    if (paintRuns(node, runs) !== "kept" && caret) setPresentationPreviewSelection(node, caret.start, caret.end);
    lastSelection.current = caret;
    if (caret) said(idRef.current, { runs, start: caret.start, end: caret.end });
    measure();
  }, [measure]);

  /** Words put in at the selection (a paste, Enter): the runs spliced, drawn, the caret after them. */
  const insert = useCallback((inserted: TextRun[]) => {
    const node = ref.current;
    if (!node) return;
    const text = textRef.current;
    const at = presentationPreviewSelection(node, text.length) ?? lastSelection.current ?? { start: text.length, end: text.length };
    const words = textFromRuns(inserted);
    const next = text.slice(0, at.start) + words + text.slice(at.end);
    // outside words take the caret's format (reconciled as typing); the board's own keep theirs
    const styled = inserted.some((run) => run.style);
    const runs = styled
      ? mergeRuns([...textRunSlice(runsRef.current, 0, at.start), ...inserted, ...textRunSlice(runsRef.current, at.end, text.length)])
      : reconcileTextRunsAfterEdit(text, next, runsRef.current, { from: at.start, to: at.end, inserted: words }) ?? runsFromText(next);
    runsRef.current = runs;
    textRef.current = next;
    paintRuns(node, runs);
    const caret = at.start + words.length;
    setPresentationPreviewSelection(node, caret, caret);
    lastSelection.current = { start: caret, end: caret };
    said(idRef.current, { runs, start: caret, end: caret });
    measure();
  }, [measure]);

  // writing: the words, the caret at their end; the ribbon's way to the words selected
  useEffect(() => {
    const node = ref.current;
    if (!props.editing || !node) return undefined;
    node.focus();
    setPresentationPreviewSelection(node, textRef.current.length, textRef.current.length);
    lastSelection.current = { start: textRef.current.length, end: textRef.current.length };
    said(props.id, { runs: runsRef.current, start: textRef.current.length, end: textRef.current.length });
    const remember = () => {
      if (composing.current) return;
      const at = presentationPreviewSelection(node, textRef.current.length);
      if (at) {
        lastSelection.current = at;
        said(props.id, { runs: runsRef.current, start: at.start, end: at.end });
      }
    };
    document.addEventListener("selectionchange", remember);
    editors.set(props.id, {
      selection: () => lastSelection.current,
      format: (patch) => {
        const at = lastSelection.current;
        if (!at || at.start === at.end) return false;
        const runs = formatRuns(runsRef.current, at.start, at.end, patch);
        if (!runs) return false;
        runsRef.current = runs;
        paintRuns(node, runs);
        node.focus();
        setPresentationPreviewSelection(node, at.start, at.end);
        said(props.id, { runs, start: at.start, end: at.end });
        props.onRuns(runs);
        return true;
      },
    });
    committed.current = false;
    const session = (writingSession.current += 1);
    const commit = props.onCommit;
    return () => {
      document.removeEventListener("selectionchange", remember);
      editors.delete(props.id);
      said(props.id, null);
      // the writing that ends uncommitted is kept as a blur keeps it -- unless the same writing is set up again at once:
      // React's development replay of a fresh mount (StrictMode: mount, clean up, mount) cleaned up a box just opened
      // for writing and committed it, which closed the writing the moment a double click opened it (a deck block's
      // words are written in an editor mounted for the writing; CANVAS-PPT-PORT, switch on by default)
      queueMicrotask(() => {
        if (writingSession.current !== session || committed.current) return;
        committed.current = true;
        commit(runsRef.current, "blur");
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the writing starts
  }, [props.editing, props.id]);

  const box = `${styles.text} ${props.centered ? styles.textCentered : ""}`;
  const empty = !props.editing && textRef.current.length === 0;
  return (
    <div
      ref={ref}
      className={box}
      style={{ fontSize: props.size, ...props.paint }}
      data-board-rich-text=""
      data-empty-placeholder={empty ? props.placeholder : undefined}
      contentEditable={props.editing || undefined}
      suppressContentEditableWarning
      role={props.editing ? "textbox" : undefined}
      aria-multiline={props.editing ? "true" : undefined}
      onPointerDown={props.editing ? (event) => event.stopPropagation() : undefined}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
        read();
      }}
      onInput={(event) => {
        if ((event.nativeEvent as InputEvent).isComposing) return;
        read();
      }}
      onCopy={(event) => {
        const at = lastSelection.current;
        if (!at || at.start === at.end) return;
        event.preventDefault();
        const slice = textRunSlice(runsRef.current, at.start, at.end);
        event.clipboardData.setData("text/plain", textFromRuns(slice));
        event.clipboardData.setData(BOARD_RUNS_MIME, JSON.stringify(slice));
      }}
      onCut={(event) => {
        const at = lastSelection.current;
        if (!at || at.start === at.end) return;
        event.preventDefault();
        const slice = textRunSlice(runsRef.current, at.start, at.end);
        event.clipboardData.setData("text/plain", textFromRuns(slice));
        event.clipboardData.setData(BOARD_RUNS_MIME, JSON.stringify(slice));
        insert([]);
      }}
      onPaste={(event) => {
        event.preventDefault();
        let runs: TextRun[] | null = null;
        try {
          const parsed: unknown = JSON.parse(event.clipboardData.getData(BOARD_RUNS_MIME) || "null");
          if (Array.isArray(parsed) && parsed.every((run) => run && typeof (run as TextRun).text === "string")) runs = mergeRuns(parsed as TextRun[]);
        } catch {
          runs = null;
        }
        if (!runs) {
          const words = event.clipboardData.getData("text/plain").replace(/\r\n?/gu, "\n");
          runs = words ? [{ text: words }] : [];
        }
        if (runs.length) insert(runs);
      }}
      onBlur={(event) => {
        // a press on the ribbon (or one of its menus) keeps the writing open: its format goes on the words selected
        const to = event.relatedTarget as Element | null;
        if (to?.closest?.("[data-whiteboard-toolbar], [data-radix-popper-content-wrapper], [role='menu'], [role='dialog']")) return;
        const how = howRef.current;
        howRef.current = "blur";
        committed.current = true;
        props.onCommit(runsRef.current, how);
      }}
      onKeyDown={props.editing ? (event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          howRef.current = "escape";
          event.currentTarget.blur();
        } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          // the next note to the right, writing in it
          event.preventDefault();
          howRef.current = "next";
          event.currentTarget.blur();
        } else if (event.key === "Enter") {
          // a line break as the words' own "\\n" (the browser's own Enter puts blocks in)
          event.preventDefault();
          insert([{ text: "\n" }]);
        } else if (!event.altKey && caretKeyMovesInBox(event.key, event.metaKey || event.ctrlKey, event.shiftKey)) {
          // Home / End / Page Up / Page Down move the caret in the box and never the canvas: with the caret already at
          // the line's end the browser passed End on to the canvas, which jumped to its far end (PowerPoint keeps the
          // slide where it is while its words are written)
          event.preventDefault();
        }
      } : undefined}
    />
  );
}

/**
 * A caret key written in a box, moved by the box itself (Selection.modify): Home / End to the line's start or end
 * (Ctrl or Cmd: the words' start or end), Page Up / Page Down to the words' start or end; Shift extends. True when it
 * was one of them.
 */
function caretKeyMovesInBox(key: string, whole: boolean, extend: boolean): boolean {
  const to =
    key === "Home" ? (whole ? ["backward", "documentboundary"] : ["backward", "lineboundary"])
      : key === "End" ? (whole ? ["forward", "documentboundary"] : ["forward", "lineboundary"])
        : key === "PageUp" ? ["backward", "documentboundary"]
          : key === "PageDown" ? ["forward", "documentboundary"]
            : null;
  if (!to) return false;
  const selection = window.getSelection() as (Selection & { modify?: (alter: string, direction: string, granularity: string) => void }) | null;
  selection?.modify?.(extend ? "extend" : "move", to[0]!, to[1]!);
  document.dispatchEvent(new Event("selectionchange"));
  return true;
}
