/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { readCookie } from "@/lib/cookie";

const DB_NAME = "mrai-object-pictures-v1";
const STORE = "pictures";
const PRINCIPAL_COOKIE = "mrnote_page_cache_principal";
/** At most this many pictures, and this many characters of data URL in all (about 12 MB). */
export const OBJECT_PICTURES_MOST = 150;
const MAX_TOTAL_CHARS = 12_000_000;
const MAX_RECORD_CHARS = 1_500_000;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** A read that has not answered by then is a miss (a blocked or very slow storage never holds a page). */
const WAIT_MS = 1500;

export interface StoredObjectPicture {
  /** A data:image URL. */
  src: string;
  /** Its CSS size. */
  width: number;
  height: number;
  alt: string;
  /** The object's version the picture was drawn at ("" when it said none). */
  version: string;
}

interface Record_ extends StoredObjectPicture {
  key: string;
  principal: string;
  address: string;
  at: number;
}

let database: Promise<IDBDatabase | null> | null = null;
let loaded: Promise<void> | null = null;
let loadedFor: string | null = null;
let ready = false;
const memory = new Map<string, Record_>();

function principal(): string {
  try {
    const value = typeof document === "undefined" ? null : readCookie(PRINCIPAL_COOKIE);
    return value && /^[0-9a-f]{64}$/u.test(value) ? value : "guest";
  } catch {
    return "guest";
  }
}

function open(): Promise<IDBDatabase | null> {
  if (database) return database;
  database = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex("principal", "principal");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return database;
}

function valid(value: unknown, who: string): value is Record_ {
  const record = value as Partial<Record_> | null;
  return !!record && record.principal === who && typeof record.address === "string" && typeof record.src === "string" &&
    /^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/iu.test(record.src) && Number(record.width) > 0 && Number(record.height) > 0 &&
    typeof record.at === "number" && Date.now() - record.at < MAX_AGE_MS;
}

/** Read this principal's pictures into memory (once per principal; later calls return the same promise). */
export function preloadObjectPictures(): Promise<void> {
  const who = principal();
  if (loaded && loadedFor === who) return loaded;
  loadedFor = who;
  ready = false;
  memory.clear();
  const read = (async () => {
    const db = await open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const request = db.transaction(STORE, "readonly").objectStore(STORE).index("principal").getAll(who);
        request.onsuccess = () => {
          const records = (request.result as unknown[]).filter((value): value is Record_ => valid(value, who));
          records.sort((a, b) => a.at - b.at);
          for (const record of records) memory.set(record.address, record);
          resolve();
        };
        request.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  })();
  loaded = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, WAIT_MS);
    void read.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  }).then(() => {
    ready = true;
  });
  return loaded;
}

/** Whether the pictures have been read (or the read gave up): until then a block draws its skeleton. */
export function objectPicturesReady(): boolean {
  return ready && loadedFor === principal();
}

/** Resolves when the read is done (at once when it is). */
export function whenObjectPicturesLoaded(): Promise<void> {
  return objectPicturesReady() ? Promise.resolve() : preloadObjectPictures();
}

/** The picture this browser last drew of the object at `address` (serialized), or null. */
export function peekObjectPicture(address: string): StoredObjectPicture | null {
  if (!objectPicturesReady()) return null;
  const record = memory.get(address);
  return record ? { src: record.src, width: record.width, height: record.height, alt: record.alt, version: record.version } : null;
}

/** Keep the object's picture (best effort; the same picture again writes nothing). */
export function keepObjectPicture(address: string, picture: StoredObjectPicture): void {
  if (!/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/iu.test(picture.src) || picture.src.length > MAX_RECORD_CHARS) return;
  if (!(picture.width > 0 && picture.height > 0)) return;
  const who = principal();
  if (loadedFor !== who) void preloadObjectPictures();
  const known = memory.get(address);
  if (known && known.src === picture.src && known.version === picture.version && known.width === picture.width && known.height === picture.height) return;
  const record: Record_ = { ...picture, key: `${who}:${address}`, principal: who, address, at: Date.now() };
  memory.delete(address);
  memory.set(address, record);
  // the oldest go past the caps (memory is oldest first)
  let total = 0;
  for (const value of memory.values()) total += value.src.length;
  const dropped: string[] = [];
  for (const [key, value] of memory) {
    if (memory.size <= OBJECT_PICTURES_MOST && total <= MAX_TOTAL_CHARS) break;
    memory.delete(key);
    total -= value.src.length;
    dropped.push(value.key);
  }
  void (async () => {
    const db = await open();
    if (!db) return;
    try {
      const store = db.transaction(STORE, "readwrite").objectStore(STORE);
      store.put(record);
      for (const key of dropped) store.delete(key);
    } catch {
      /* this session only */
    }
  })().catch(() => {});
}

/** Sign-out: no picture of this account's objects stays in the browser. */
export function clearObjectPictureStore(): void {
  memory.clear();
  loaded = null;
  loadedFor = null;
  ready = false;
  const pending = database;
  database = null;
  void (async () => {
    const db = await pending;
    db?.close();
    try {
      if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(DB_NAME);
    } catch {
      /* nothing stored, or storage blocked */
    }
  })();
}

export function resetObjectPicturesForTest(): void {
  memory.clear();
  loaded = null;
  loadedFor = null;
  ready = false;
  database = null;
}
