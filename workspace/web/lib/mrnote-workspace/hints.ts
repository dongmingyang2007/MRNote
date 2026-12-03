/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiGet, apiPatch } from "@/lib/api";

const LOCAL_KEY = "mrai.mrnote-workspace.hints.seen";
let seen: Set<string> | null = null;
let loading: Promise<Set<string>> | null = null;
let showing: { id: string; owner: object } | null = null;

function local(): string[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** The hints this person has seen (this browser's copy merged with the account's). */
export function seenHints(): Promise<Set<string>> {
  if (seen) return Promise.resolve(seen);
  loading ??= apiGet<{ value?: { seen?: unknown } | null }>("/api/v1/me/ui-preferences/hints")
    .then((answer) => (Array.isArray(answer?.value?.seen) ? (answer.value.seen as unknown[]).filter((item): item is string => typeof item === "string") : []))
    .catch(() => [] as string[])
    .then((remote) => {
      seen = new Set([...local(), ...remote]);
      return seen;
    });
  return loading;
}

/** Whether this hint is already known to be seen (no waiting: what this page has read so far). */
export function hintSeen(id: string): boolean {
  return seen?.has(id) ?? false;
}

/** Mark a hint seen here and in the account (best effort: a failed write still keeps it seen in this browser). Every
 * copy of it on screen (the same control in two windows) is put away with it. */
export function markHintSeen(id: string): void {
  seen = new Set([...(seen ?? new Set(local())), id]);
  const list = [...seen].slice(-200);
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  } catch {
    /* private mode */
  }
  void apiPatch("/api/v1/me/ui-preferences/hints", { value: { seen: list } }).catch(() => undefined);
  if (showing?.id === id) showing = null;
  seenListeners.forEach((listener) => listener(id));
}

const seenListeners = new Set<(id: string) => void>();

/** Told when a hint is put away (so another copy of it closes too). */
export function onHintSeen(listener: (id: string) => void): () => void {
  seenListeners.add(listener);
  return () => seenListeners.delete(listener);
}

/** Take the one on-screen slot for this copy of a hint (`owner`: the copy's own token). False: a hint -- another one,
 * or this one in another window -- is already showing. */
export function claimHintSlot(id: string, owner: object): boolean {
  if (showing && showing.owner !== owner) return false;
  showing = { id, owner };
  return true;
}

export function releaseHintSlot(owner: object): void {
  if (showing?.owner === owner) showing = null;
}
