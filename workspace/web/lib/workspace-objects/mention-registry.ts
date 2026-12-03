/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { fuzzyRank } from "./fuzzy";
import type { ObjectAddress } from "./address";
import type { ReferenceMode } from "./adapters";

export type MentionKind = "page" | "object" | "person" | "date" | "record";

export interface MentionContext {
  /** The page being edited. */
  host: ObjectAddress;
  query: string;
  signal?: AbortSignal;
  translate(key: string, values?: Record<string, string | number>): string;
}

export type MentionInsertion =
  | { type: "reference"; address: string; title: string; modes?: readonly ReferenceMode[] }
  | { type: "person"; userId: string; name: string }
  | { type: "date"; iso: string; label: string; remind?: string };

export interface MentionCandidate {
  /** Unique within its provider. */
  id: string;
  kind: MentionKind;
  label: string;
  /** Secondary line: the page an object is on, a person's mail, a weekday. */
  detail?: string;
  icon: string;
  keywords?: readonly string[];
  insertion: MentionInsertion;
}

export interface MentionProvider {
  id: string;
  kind: MentionKind;
  /** Group heading (i18n key resolved by the host). */
  labelKey: string;
  /** Lower comes first among groups. */
  order: number;
  /**
   * Candidates for the query. May return more than match; the registry ranks.
   * `ranked: true`: the provider already searched server-side, keep its order.
   */
  search(context: MentionContext): Promise<MentionCandidate[]> | MentionCandidate[];
  ranked?: boolean;
}

const providers = new Map<string, MentionProvider>();
const RECENTS_KEY = "mrai:mention-recents";
const MAX_RECENTS = 8;

export function registerMentionProvider(provider: MentionProvider): () => void {
  providers.set(provider.id, provider);
  return () => {
    if (providers.get(provider.id) === provider) providers.delete(provider.id);
  };
}

export interface MentionGroup {
  provider: MentionProvider;
  candidates: MentionCandidate[];
}

function recents(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENTS_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function noteMentionUsed(provider: MentionProvider, candidate: MentionCandidate): void {
  if (typeof window === "undefined") return;
  try {
    const key = `${provider.id}:${candidate.id}`;
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify([key, ...recents().filter((entry) => entry !== key)].slice(0, MAX_RECENTS)));
  } catch {
    // storage unavailable
  }
}

/** Every provider's candidates for the query, grouped, each group ranked, at most `perGroup` each. */
export async function mentionMenu(context: MentionContext, perGroup = 6): Promise<MentionGroup[]> {
  const recent = recents();
  const ordered = [...providers.values()].sort((a, b) => a.order - b.order);
  const groups = await Promise.all(
    ordered.map(async (provider): Promise<MentionGroup> => {
      let found: MentionCandidate[] = [];
      try {
        found = await provider.search(context);
      } catch {
        found = [];
      }
      const boost = (candidate: MentionCandidate) => (recent.includes(`${provider.id}:${candidate.id}`) ? 40 : 0);
      const ranked = provider.ranked
        ? found
        : fuzzyRank(found, context.query, (candidate) => ({ label: candidate.label, keywords: candidate.keywords }), boost);
      return { provider, candidates: ranked.slice(0, perGroup) };
    }),
  );
  return groups.filter((group) => group.candidates.length > 0);
}

export function resetMentionRegistryForTest(): void {
  providers.clear();
}

// --- the date provider every host gets -----------------------------------------

function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DATE_WORDS: Array<{ offset: number; words: string[]; key: string }> = [
  { offset: 0, words: ["today", "now", "今天", "jintian", "jt"], key: "mrnoteWorkspace.mention.today" },
  { offset: 1, words: ["tomorrow", "明天", "mingtian", "mt"], key: "mrnoteWorkspace.mention.tomorrow" },
  { offset: -1, words: ["yesterday", "昨天", "zuotian", "zt"], key: "mrnoteWorkspace.mention.yesterday" },
  { offset: 7, words: ["next week", "下周", "xiazhou", "xz"], key: "mrnoteWorkspace.mention.nextWeek" },
];

 
export const dateMentionProvider: MentionProvider = {
  id: "core.date",
  kind: "date",
  labelKey: "mrnoteWorkspace.mention.groupDate",
  order: 40,
  ranked: true,
  search(context) {
    const query = context.query.trim().toLowerCase();
    const out: MentionCandidate[] = [];
    const now = new Date();
    const push = (date: Date, label: string, id: string) =>
      out.push({ id, kind: "date", label, detail: isoDate(date), icon: "calendar", insertion: { type: "date", iso: isoDate(date), label: isoDate(date) } });
    for (const entry of DATE_WORDS) {
      if (!query || entry.words.some((word) => word.startsWith(query))) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + entry.offset);
        push(date, context.translate(entry.key), `rel:${entry.offset}`);
      }
    }
    
    const remindWord = /^(remind|提醒|tixing|tx)\s*/u.exec(query);
    if (remindWord) {
      const rest = query.slice(remindWord[0].length).trim();
      // the time as it is being typed ("1", "15", "15:", "15:3", "15:30"): the menu keeps offering while it is typed
      // (it stays open across spaces while there are candidates), the minutes filled in as far as they are known
      const clock = /(?:^|\s)([01]?\d|2[0-3])(?:[:：]([0-5]?\d?))?$/u.exec(rest);
      const hour = clock ? `${clock[1].padStart(2, "0")}:${(clock[2] ?? "").padEnd(2, "0")}` : "09:00";
      const words = (clock ? rest.slice(0, clock.index) : rest).trim();
      let zone = "UTC";
      try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* UTC */ }
      const remindAt = (date: Date, label: string, id: string) => out.push({
        id: `remind:${id}:${hour}`, kind: "date", label: context.translate("mrnoteWorkspace.mention.remindAt", { when: `${label} ${hour}` }), detail: `${isoDate(date)} ${hour}`,
        icon: "calendar", insertion: { type: "date", iso: `${isoDate(date)}T${hour}`, label: `${isoDate(date)} ${hour}`, remind: zone },
      });
      for (const entry of DATE_WORDS) {
        if (entry.offset < 0) continue;
        if (!words || entry.words.some((word) => word.startsWith(words))) {
          remindAt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + entry.offset), context.translate(entry.key), `rel:${entry.offset}`);
        }
      }
      const isoR = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/u.exec(words);
      const shortR = /^(\d{1,2})[-/.](\d{1,2})$/u.exec(words);
      const partsR = isoR ? [Number(isoR[1]), Number(isoR[2]), Number(isoR[3])] : shortR ? [now.getFullYear(), Number(shortR[1]), Number(shortR[2])] : null;
      if (partsR) {
        const date = new Date(partsR[0], partsR[1] - 1, partsR[2]);
        if (date.getMonth() === partsR[1] - 1 && date.getDate() === partsR[2]) remindAt(date, isoDate(date), `abs:${isoDate(date)}`);
      }
      return out;
    }
    const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/u.exec(query);
    const short = /^(\d{1,2})[-/.](\d{1,2})$/u.exec(query);
    const parts = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : short ? [now.getFullYear(), Number(short[1]), Number(short[2])] : null;
    if (parts) {
      const date = new Date(parts[0], parts[1] - 1, parts[2]);
      if (date.getMonth() === parts[1] - 1 && date.getDate() === parts[2]) push(date, isoDate(date), `abs:${isoDate(date)}`);
    }
    return out;
  },
};
