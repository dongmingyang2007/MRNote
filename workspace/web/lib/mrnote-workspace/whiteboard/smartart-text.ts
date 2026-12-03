/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { SmartArtTextNode } from "./events";

/** A layout's sample items and their outline levels as the board's text tree (level 0 the roots). */
export function smartArtTree(items: readonly string[], levels?: readonly number[]): SmartArtTextNode[] {
  const roots: { text: string; children: unknown[] }[] = [];
  const stack: { level: number; node: { text: string; children: unknown[] } }[] = [];
  items.forEach((text, index) => {
    const level = Math.max(0, Math.min(7, levels?.[index] ?? 0));
    const node = { text, children: [] as unknown[] };
    while (stack.length && (stack[stack.length - 1] as { level: number }).level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.node.children.push(node);
    else roots.push(node);
    stack.push({ level, node });
  });
  const clean = (node: { text: string; children: unknown[] }): SmartArtTextNode =>
    node.children.length ? { text: node.text, children: (node.children as { text: string; children: unknown[] }[]).map(clean) } : { text: node.text };
  return roots.map(clean);
}


type TextTreeNode = { text?: unknown; children?: unknown };
export function flattenSmartArt(nodes: unknown): { items: string[]; levels: number[] } {
  const items: string[] = [];
  const levels: number[] = [];
  const walk = (list: unknown, level: number) => {
    if (!Array.isArray(list)) return;
    for (const node of list as TextTreeNode[]) {
      items.push(typeof node?.text === "string" ? node.text : "");
      levels.push(level);
      walk(node?.children, level + 1);
    }
  };
  walk(nodes, 0);
  return { items, levels };
}
export function smartArtOutline(nodes: unknown): string {
  const { items, levels } = flattenSmartArt(nodes);
  return items.map((text, index) => `${"\t".repeat(levels[index] ?? 0)}${text}`).join("\n");
}
/** One node a line; leading tabs (or pairs of spaces) are its depth. */
export function smartArtNodesFromOutline(outline: string): SmartArtTextNode[] {
  const lines = outline.split(/\r?\n/u).filter((line) => line.trim().length > 0);
  const items = lines.map((line) => line.replace(/^[\t ]+/u, "").slice(0, 500));
  const levels = lines.map((line) => {
    const lead = /^[\t ]*/u.exec(line)?.[0] ?? "";
    return Math.min(7, [...lead].reduce((depth, char) => depth + (char === "\t" ? 1 : 0.5), 0) | 0);
  });
  const roots: { text: string; children: { text: string; children: unknown[] }[] }[] = [];
  const stack: { level: number; node: { text: string; children: { text: string; children: unknown[] }[] } }[] = [];
  items.slice(0, 200).forEach((text, index) => {
    const level = levels[index] ?? 0;
    const node = { text, children: [] as { text: string; children: unknown[] }[] };
    while (stack.length && (stack[stack.length - 1] as { level: number }).level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.node.children.push(node);
    else roots.push(node);
    stack.push({ level, node });
  });
  const clean = (node: { text: string; children: unknown[] }): SmartArtTextNode =>
    node.children.length ? { text: node.text, children: (node.children as { text: string; children: unknown[] }[]).map(clean) } : { text: node.text };
  return roots.map(clean);
}

