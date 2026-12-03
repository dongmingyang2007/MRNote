/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiPost } from "@/lib/api";
import { NOTEBOOK_PAGES_CHANGED_EVENT, PAGE_REMOTE_SAVED_EVENT } from "@/lib/notebook-events";

import {
  addressPage,
  objectEditorKindOf,
  objectKindOf,
  parseObjectAddress,
  serializeObjectAddress,
  type ObjectAddress,
  type ObjectEditorKind,
  type ObjectKind,
} from "./address";
import type { ObjectChange, ObjectResolution, ObjectStatus } from "./adapters";
import { presentableTitle } from "./display-text";
import { peekPrimedObjectBox } from "./primed-boxes";

export interface ServerObjectResolution {
  address: string;
  status: ObjectStatus | "invalid";
  title: string;
  page_title: string;
  kind: string;
  editor: string | null;
  icon: string;
  version: string | null;
  anchor_checked: boolean;
  block_type?: string | null;
  page_variant?: string | null;
  /** The box an embedded object of this address holds, CSS px, when the server knows it (a PDF page's recorded size). */
  box?: { width: number; height: number } | null;
   
  window?: boolean;
}

export interface ResolvedObject extends ObjectResolution {
  address: string;
  /** False: the server confirmed the page only; the editor's adapter confirms the anchor. */
  anchorChecked: boolean;
  blockType?: string | null;
  /** The object's own size in CSS px, when the server keeps it (CONTRACTS 11.6 rule 4): exact, known before anything is drawn. */
  box?: { width: number; height: number } | null;
  /** The page is an AI window's definition: its embed is the running window, not its source. */
  window?: boolean;
  



  meeting?: boolean;
}

const CACHE_MS = 30_000;
const BATCH_MS = 12;
const MAX_BATCH = 200;

interface CacheEntry {
  value: ResolvedObject;
  at: number;
}

const cache = new Map<string, CacheEntry>();
const lastKnown = new Map<string, ResolvedObject>();
let queue: Map<string, Array<(value: ResolvedObject) => void>> | null = null;
let fetcher: (addresses: string[]) => Promise<ServerObjectResolution[]> = async (addresses) => {
  const answer = await apiPost<{ items: ServerObjectResolution[] }>("/api/v1/objects/resolve", { addresses });
  return Array.isArray(answer?.items) ? answer.items : [];
};

const EDITORS: readonly ObjectEditorKind[] = ["page", "document", "spreadsheet", "presentation", "pdf", "code", "ink", "database", "canvas"];

function fromServer(item: ServerObjectResolution, address: ObjectAddress): ResolvedObject {
  const status: ObjectStatus = item.status === "invalid" ? "deleted" : item.status;
  const editor = EDITORS.includes(item.editor as ObjectEditorKind) ? (item.editor as ObjectEditorKind) : null;
  return {
    address: serializeObjectAddress(address),
    status,
    // Defence in depth: whatever the server said, a forbidden object has no title here.
    title: status === "forbidden" ? "" : presentableTitle(String(item.title ?? ""), String(item.page_title ?? "")),
    pageTitle: status === "forbidden" ? "" : String(item.page_title ?? ""),
    kind: objectKindOf(address) as ObjectKind,
    editor: editor ?? objectEditorKindOf(address),
    icon: String(item.icon || "document"),
    version: item.version ?? null,
    anchorChecked: Boolean(item.anchor_checked),
    blockType: item.block_type ?? null,
    ...(status === "ok" && item.window === true ? { window: true } : {}),
    ...(status === "ok" && item.page_variant === "meeting" ? { meeting: true } : {}),
    // (a box with a height only -- code lines fill the column's width: width 0 = the column's, CONTRACTS 11.7 note 3)
    box: status === "ok" && item.box && item.box.height >= 16 && (item.box.width >= 16 || !item.box.width)
      ? { width: item.box.width >= 16 ? Math.round(item.box.width) : 0, height: Math.round(item.box.height) }
      : null,
  };
}

function offlineAnswer(address: ObjectAddress): ResolvedObject {
  const key = serializeObjectAddress(address);
  const known = lastKnown.get(key);
  return {
    address: key,
    status: "offline",
    title: known?.status === "ok" ? known.title : "",
    pageTitle: known?.status === "ok" ? known.pageTitle : "",
    kind: objectKindOf(address),
    editor: known?.editor ?? objectEditorKindOf(address),
    icon: known?.icon ?? "document",
    version: known?.version ?? null,
    anchorChecked: false,
    blockType: known?.blockType ?? null,
  };
}

/** How long a batch waits for the server before its addresses are answered "not synced". */
export const RESOLVE_DEADLINE_MS = 8000;






const inFlight = new Map<string, Array<(value: ResolvedObject) => void>>();

async function flush(): Promise<void> {
  const batch = queue;
  queue = null;
  if (!batch || batch.size === 0) return;
  const keys = [...batch.keys()];
  for (const key of keys) inFlight.set(key, [...(inFlight.get(key) ?? []), ...(batch.get(key) ?? [])]);
  for (let start = 0; start < keys.length; start += MAX_BATCH) {
    const slice = keys.slice(start, start + MAX_BATCH);
    let items: ServerObjectResolution[] | null = null;
    try {
      // An answer, or none in time: nothing waits on the server for ever (a chip or a block's title bar stayed on
      // "loading" when the request never settled). Whoever asked is told "not synced" and may ask again.
      items = await Promise.race([
        fetcher(slice),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), RESOLVE_DEADLINE_MS)),
      ]);
    } catch {
      items = null;
    }
    slice.forEach((key, index) => {
      const address = parseObjectAddress(key);
      if (!address) return;
      const item = items?.[index];
      let value: ResolvedObject;
      if (item && item.address === key) {
        value = fromServer(item, address);
        cache.set(key, { value, at: Date.now() });
        lastKnown.set(key, value);
        if (value.box) keepBox(key, value.box);
      } else {
        value = offlineAnswer(address);
      }
      const waiting = inFlight.get(key) ?? batch.get(key) ?? [];
      inFlight.delete(key);
      waiting.forEach((resolve) => resolve(value));
    });
  }
}

/** Resolve one address (batched with every other asked for in the same frame). */
export function resolveObject(value: ObjectAddress | string, options: { fresh?: boolean; now?: boolean } = {}): Promise<ResolvedObject> {
  const address = typeof value === "string" ? parseObjectAddress(value) : value;
  if (!address) {
    return Promise.resolve({
      address: typeof value === "string" ? value : "",
      status: "deleted",
      title: "",
      kind: "page",
      editor: null,
      icon: "missing",
      version: null,
      anchorChecked: true,
    });
  }
  const key = serializeObjectAddress(address);
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.value);
  const going = options.fresh ? undefined : inFlight.get(key);
  if (going) return new Promise((resolve) => going.push(resolve));
  return new Promise((resolve) => {
    if (!queue) {
      queue = new Map();
      setTimeout(() => void flush(), BATCH_MS);
    }
    const waiting = queue.get(key);
    if (waiting) waiting.push(resolve);
    else queue.set(key, [resolve]);
    
    // wait): the batch goes at once, with whatever is in it, not after BATCH_MS
    if (options.now) queueMicrotask(() => void flush());
  });
}

export function resolveObjects(values: ReadonlyArray<ObjectAddress | string>): Promise<ResolvedObject[]> {
  return Promise.all(values.map((value) => resolveObject(value)));
}

/** The answer already in hand, if any (for a first paint without a flash). */
export function peekResolvedObject(value: ObjectAddress | string): ResolvedObject | null {
  const address = typeof value === "string" ? parseObjectAddress(value) : value;
  if (!address) return null;
  const key = serializeObjectAddress(address);
  return cache.get(key)?.value ?? lastKnown.get(key) ?? null;
}

// --- an object's own size, known before it is drawn --------------------------

/** The object's own size when it is known now: handed over for this run (./primed-boxes), in a resolution already
 *  here, or -- an object this browser has resolved before -- the last size it was told (keptBox). */
export function peekObjectBox(value: ObjectAddress | string): { width: number; height: number } | null {
  const address = typeof value === "string" ? parseObjectAddress(value) : value;
  if (!address) return null;
  const key = serializeObjectAddress(address);
  return peekPrimedObjectBox(key) ?? peekResolvedObject(address)?.box ?? keptBox(key);
}


// lays its embeds out in their boxes from the first frame, before resolving answers (it corrects a size that changed
// since). Only sizes -- never a title or content. Bounded; a storage that refuses is simply not used.
const BOX_STORE = "mrai:object-boxes";
const BOX_STORE_MOST = 600;
let keptBoxes: Map<string, { width: number; height: number }> | null = null;

function boxStore(): Map<string, { width: number; height: number }> {
  if (keptBoxes) return keptBoxes;
  keptBoxes = new Map();
  try {
    const raw = globalThis.localStorage?.getItem(BOX_STORE);
    const entries = raw ? (JSON.parse(raw) as Array<[string, number, number]>) : [];
    for (const [key, width, height] of Array.isArray(entries) ? entries : []) {
      if (typeof key === "string" && Number.isFinite(width) && Number.isFinite(height) && height >= 16) keptBoxes.set(key, { width, height });
    }
  } catch {
    // nothing kept
  }
  return keptBoxes;
}

function keptBox(key: string): { width: number; height: number } | null {
  return boxStore().get(key) ?? null;
}

function keepBox(key: string, box: { width: number; height: number }): void {
  const store = boxStore();
  const known = store.get(key);
  if (known && known.width === box.width && known.height === box.height) return;
  store.delete(key);
  store.set(key, { width: box.width, height: box.height });
  while (store.size > BOX_STORE_MOST) store.delete(store.keys().next().value as string);
  try {
    globalThis.localStorage?.setItem(BOX_STORE, JSON.stringify([...store].map(([k, b]) => [k, b.width, b.height])));
  } catch {
    // this session only
  }
}

// --- the change bus ---------------------------------------------------------

type Listener = (change: ObjectChange) => void;
const byAddress = new Map<string, Set<Listener>>();
const byPage = new Map<string, Set<Listener>>();
const CHANNEL_NAME = "mrai:object-changes";
let channel: BroadcastChannel | null | undefined;
let windowHooked = false;

function pageKey(address: ObjectAddress): string {
  return serializeObjectAddress(addressPage(address));
}

function deliver(change: ObjectChange): void {
  const key = serializeObjectAddress(change.address);
  // Forget what was cached about the object and, for a page-level change,
  // about every object on the page.
  cache.delete(key);
  const page = pageKey(change.address);
  if (!change.address.anchor) {
    for (const cached of [...cache.keys()]) if (cached === page || cached.startsWith(`${page}#`)) cache.delete(cached);
  }
  byAddress.get(key)?.forEach((listener) => listener(change));
  if (!change.address.anchor) {
    // A page changed: every object on it may have.
    byPage.get(page)?.forEach((listener) => listener(change));
  } else {
    // An object changed: whoever watches its whole page hears it too.
    byAddress.get(page)?.forEach((listener) => listener(change));
  }
}

function openChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent) => {
        const data = event.data as { address?: unknown; reason?: unknown; version?: unknown } | null;
        const address = parseObjectAddress(data?.address);
        if (!address) return;
        const reason = data?.reason === "status" || data?.reason === "moved" ? data.reason : "content";
        deliver({ address, reason, version: typeof data?.version === "string" ? data.version : null });
      };
    } catch {
      channel = null;
    }
  }
  return channel;
}

const pageNotebooks = new Map<string, string>();

function hookWindow(): void {
  if (windowHooked || typeof window === "undefined") return;
  windowHooked = true;
  // A page saved here or by someone else: its objects may have changed.
  const onPage = (event: Event) => {
    const detail = (event as CustomEvent<{ pageId?: unknown; page_id?: unknown; notebookId?: unknown; notebook_id?: unknown }>).detail;
    const pageId = typeof detail?.pageId === "string" ? detail.pageId : typeof detail?.page_id === "string" ? detail.page_id : null;
    if (!pageId) return;
    const named = typeof detail?.notebookId === "string" ? detail.notebookId : typeof detail?.notebook_id === "string" ? detail.notebook_id : null;
    const notebookId = named ?? pageNotebooks.get(pageId.toLowerCase());
    if (!notebookId) return;
    deliver({ address: { notebookId: notebookId.toLowerCase(), pageId: pageId.toLowerCase() }, reason: "content" });
  };
  window.addEventListener(NOTEBOOK_PAGES_CHANGED_EVENT, onPage);
  window.addEventListener(PAGE_REMOTE_SAVED_EVENT, onPage);
  window.addEventListener("online", () => {
    // Back online: everything shown as "not synced" asks again.
    const seen = new Set<string>();
    for (const key of [...byAddress.keys(), ...byPage.keys()]) {
      if (seen.has(key)) continue;
      seen.add(key);
      const address = parseObjectAddress(key);
      if (address) deliver({ address, reason: "status" });
    }
  });
}

/** An editor says one of its objects (or, with no anchor, its page) changed. */
export function notifyObjectChanged(change: ObjectChange, options: { local?: boolean } = {}): void {
  deliver(change);
  if (options.local) return;
  try {
    openChannel()?.postMessage({
      address: serializeObjectAddress(change.address),
      reason: change.reason,
      version: change.version ?? null,
    });
  } catch {
    // a closed channel: this tab still heard it
  }
}

/**
 * Hear changes of one object. Subscribing to an anchored address also hears
 * its page's page-level changes (a save); subscribing to a page address hears
 * every object on it.
 */
export function subscribeObjectChanges(value: ObjectAddress | string, listener: Listener): () => void {
  const address = typeof value === "string" ? parseObjectAddress(value) : value;
  if (!address) return () => {};
  hookWindow();
  openChannel();
  pageNotebooks.set(address.pageId, address.notebookId);
  const key = serializeObjectAddress(address);
  const page = pageKey(address);
  const add = (map: Map<string, Set<Listener>>, k: string) => {
    let set = map.get(k);
    if (!set) map.set(k, (set = new Set()));
    set.add(listener);
  };
  add(byAddress, key);
  if (address.anchor) add(byPage, page);
  return () => {
    byAddress.get(key)?.delete(listener);
    if (byAddress.get(key)?.size === 0) byAddress.delete(key);
    byPage.get(page)?.delete(listener);
    if (byPage.get(page)?.size === 0) byPage.delete(page);
  };
}

/** Test seams. */
export function setObjectResolveFetcherForTest(next: typeof fetcher | null): void {
  fetcher =
    next ??
    (async (addresses) => {
      const answer = await apiPost<{ items: ServerObjectResolution[] }>("/api/v1/objects/resolve", { addresses });
      return Array.isArray(answer?.items) ? answer.items : [];
    });
}

export function resetObjectResolveForTest(): void {
  keptBoxes = null;
  cache.clear();
  lastKnown.clear();
  queue = null;
  inFlight.clear();
  byAddress.clear();
  byPage.clear();
}
