/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export interface FuzzyCandidate {
  /** What the user sees. */
  label: string;
  /** Extra words that should find the item (aliases, the English name, the type). */
  keywords?: readonly string[];
}

type PinyinFn = (text: string, options: { toneType: "none"; type: "array"; pattern?: "first" | "pinyin"; nonZh?: "consecutive" }) => string[];
let pinyin: PinyinFn | null = null;
let pinyinLoading: Promise<void> | null = null;

/** Start loading pinyin support; resolves when matching by pinyin works. */
export function loadPinyin(): Promise<void> {
  if (pinyin) return Promise.resolve();
  if (!pinyinLoading) {
    pinyinLoading = import("pinyin-pro")
      .then((mod) => {
        pinyin = mod.pinyin as unknown as PinyinFn;
        forms.clear();
      })
      .catch(() => {
        pinyinLoading = null;
      });
  }
  return pinyinLoading;
}

const HAN = /[㐀-鿿]/u;
/** The score of a weak match (scoreOne): listed only when nothing matches better (insertMenu). */
export const WEAK_MATCH = 50;

function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

const forms = new Map<string, string[]>();

/** The strings a label can be matched through: itself, full pinyin, initials. */
function searchForms(text: string): string[] {
  const cached = forms.get(text);
  if (cached) return cached;
  const base = fold(text);
  const out = [base];
  if (pinyin && HAN.test(text)) {
    try {
      const full = pinyin(text, { toneType: "none", type: "array", nonZh: "consecutive" });
      const first = pinyin(text, { toneType: "none", type: "array", pattern: "first", nonZh: "consecutive" });
      out.push(fold(full.join("")), fold(first.join("")));
    } catch {
      // unreadable text: its characters still match
    }
  }
  if (forms.size > 4000) forms.clear();
  forms.set(text, out);
  return out;
}

/** 0 = no match; larger is better. Prefix > word start > substring > subsequence. */
function scoreOne(form: string, query: string): number {
  if (!query) return 1;
  if (form === query) return 1000;
  if (form.startsWith(query)) return 800 - Math.min(form.length - query.length, 200);
  const at = form.indexOf(query);
  // One Han character found inside a Han word ("表" in "列表") is a weak match: Chinese words are not spaced, and a
  
  if (at > 0 && query.length === 1 && HAN.test(query) && HAN.test(form[at - 1])) return WEAK_MATCH;
  if (at >= 0) {
    const wordStart = at === 0 || /[\s\-_/·.]/u.test(form[at - 1]);
    return (wordStart ? 600 : 400) - Math.min(at, 100);
  }
  // Subsequence: every query character in order ("tbl" finds "table").
  let i = 0;
  let gaps = 0;
  let last = -1;
  for (let j = 0; j < form.length && i < query.length; j++) {
    if (form[j] === query[i]) {
      if (last >= 0) gaps += j - last - 1;
      last = j;
      i++;
    }
  }
  if (i < query.length) return 0;
  return Math.max(1, 200 - gaps * 4 - (form.length - query.length));
}

export function fuzzyScore(candidate: FuzzyCandidate, rawQuery: string): number {
  const query = fold(rawQuery);
  if (!query) return 1;
  let best = 0;
  for (const form of searchForms(candidate.label)) best = Math.max(best, scoreOne(form, query));
  for (const keyword of candidate.keywords ?? []) {
    for (const form of searchForms(keyword)) best = Math.max(best, scoreOne(form, query) - 50);
  }
  return Math.max(0, best);
}

/** Matching items, best first; `boost` (0..) lifts recently used items among equals. */
export function fuzzyRank<T>(items: readonly T[], query: string, read: (item: T) => FuzzyCandidate, boost?: (item: T) => number): T[] {
  const scored: Array<{ item: T; score: number; index: number }> = [];
  items.forEach((item, index) => {
    const score = fuzzyScore(read(item), query);
    if (score > 0) scored.push({ item, score: score + (boost ? boost(item) : 0), index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}
