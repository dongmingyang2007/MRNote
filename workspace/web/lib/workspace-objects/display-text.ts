/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { ObjectSnapshot } from "./adapters";

const STARTS_WITH_RECORD = /^[ \t]*\[\[MRNOTE_/u;
const RECORD = /^[ \t]*\[\[MRNOTE_.*?(?:\]\]|$)[ \t]*/u;

/** The text without any editor record at the start of a line; "" when nothing else was there. */
export function withoutEditorRecords(text: string): string {
  if (typeof text !== "string" || !text.includes("[[MRNOTE_")) return text;
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/u)) {
    if (!STARTS_WITH_RECORD.test(line)) {
      lines.push(line);
      continue;
    }
    // (A line may hold several records one after another.)
    let rest = line;
    while (STARTS_WITH_RECORD.test(rest)) rest = rest.replace(RECORD, "");
    if (rest.trim()) lines.push(rest);
  }
  return lines.join("\n").trim();
}

/** A title: one line, never an editor record; the fallback when nothing is left. */
export function presentableTitle(title: string, fallback = ""): string {
  const clean = withoutEditorRecords(title);
  return clean || fallback;
}

/**
 * The snapshot as a host may draw it: the same object when it holds no
 * editor record, else a copy whose words are cleaned -- the label when a
 * text snapshot has nothing else to say.
 */
export function presentableSnapshot<T extends ObjectSnapshot>(snapshot: T, label: string): T {
  const plain = typeof snapshot.plain === "string" ? snapshot.plain : "";
  const text = snapshot.type === "text" ? snapshot.text : "";
  const cells = snapshot.type === "table" && snapshot.rows.some((row) => row.some((cell) => typeof cell?.text === "string" && cell.text.includes("[[MRNOTE_")));
  if (!plain.includes("[[MRNOTE_") && !text.includes("[[MRNOTE_") && !cells) return snapshot;
  const cleanPlain = withoutEditorRecords(plain);
  if (snapshot.type === "text") {
    const cleanText = withoutEditorRecords(text) || label;
    return { ...snapshot, text: cleanText, plain: cleanPlain || cleanText };
  }
  if (snapshot.type === "table") {
    return { ...snapshot, plain: cleanPlain, rows: snapshot.rows.map((row) => row.map((cell) => (typeof cell?.text === "string" && cell.text.includes("[[MRNOTE_") ? { ...cell, text: withoutEditorRecords(cell.text) } : cell))) };
  }
  return { ...snapshot, plain: cleanPlain };
}
