/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { fuzzyRank, fuzzyScore, WEAK_MATCH } from "./fuzzy";
import type { ObjectAddress, ObjectEditorKind } from "./address";
import type { ReferenceMode } from "./adapters";

/** Which host an item can be inserted into. */
export type InsertSurface = "document" | "spreadsheet" | "presentation" | "pdf" | "code" | "ink" | "database" | "canvas";

export type InsertGroup =
  | "basic" // paragraphs, headings, lists, to-dos, quotes, callouts, code, dividers
  | "media" // pictures, files, ink, equations
  | "reference" // link / mirror / co-edit of an existing object
  | "embed" // a new real file or object created in place (sheet range, slide, database view…)
  | "data" // live fields, database views, charts bound to data
  | "page" // sub-page, page link
  | "ai";

export interface InsertContext {
  surface: InsertSurface;
  /** The page being edited. */
  host: ObjectAddress;
  /** The text typed after `/` (already used for matching). */
  query: string;
  /**
   * Insert a reference to an existing object at the caret. The host opens its
   * picker when `address` is absent. This is how an item of group "reference"
   * or "embed" lands: the host owns its own document model.
   */
  insertReference(input: { mode: ReferenceMode; address?: ObjectAddress | string; pick?: ObjectPickRequest }): void | Promise<void>;
  /** Host-specific commands an item of the host's own editor uses (typed by the host). */
  commands: Record<string, (...args: never[]) => unknown>;
  /** The host's translator for item-owned keys. */
  translate(key: string, values?: Record<string, string | number>): string;
}

/** What the picker should offer when an item needs the user to choose an object. */
export interface ObjectPickRequest {
  /** Only objects of these editors. */
  editors?: readonly ObjectEditorKind[];
  /** Only these object kinds ("spreadsheet.range", "presentation.slide", …). */
  kinds?: readonly string[];
  /** Offer "create new" of this page type first. */
  createPageType?: string;
}

















export type InsertVisibility = "primary" | "search" | "action" | "ribbon" | "elsewhere";

 
const VISIBILITY_BY_ID: Readonly<Record<string, InsertVisibility>> = {
  
  "document.text": "ribbon", "document.heading1": "ribbon", "document.heading2": "ribbon", "document.heading3": "ribbon",
  "document.bullets": "ribbon", "document.numbering": "ribbon", "document.todo": "ribbon", "document.quote": "ribbon",
  "document.callout": "ribbon", "document.code": "ribbon", "document.divider": "ribbon", "document.table": "ribbon",
  "document.picture": "ribbon", "document.equation": "ribbon", "document.pageBreak": "ribbon", "document.ink": "ribbon",
  // the general entries: embed (the visual picker: a range, chart, table, PDF page or region, slide, code, database
  // view), link to, a synced block, an inline database, a sub-page
  "document.reference.embed": "primary", "document.reference.link": "primary", "document.syncedBlock": "primary",
  "database.inline": "primary", "document.subpage": "primary",
  // actions, not inserts: those with a home of their own are not in `/` (the page's ••• menu, its properties strip);
  // the others are found by typing until theirs is made
  "document.page.addProperty": "elsewhere", "workspace.publish": "elsewhere", "workspace.unpublish": "elsewhere",
  "presentation.convertPage": "action", "presentation.presentPage": "action",
};









export interface InsertMenuSectionSpec {
  id: string;
  /** i18n key of the heading; "" for none (a section that continues the one above it). */
  labelKey: string;
  layout: "tiles" | "rows";
  ids: readonly string[];
}
export const DOCUMENT_MENU_SECTIONS: readonly InsertMenuSectionSpec[] = [
  { id: "embed", labelKey: "mrnoteWorkspace.slash.groupEmbedFiles", layout: "tiles", ids: ["spreadsheet.range", "presentation.slideMirror", "pdf.region", "code.snippet", "database.view", "window.embed"] },
  { id: "embedAny", labelKey: "", layout: "rows", ids: ["document.reference.embed"] },
  { id: "links", labelKey: "mrnoteWorkspace.slash.groupLinks", layout: "rows", ids: ["document.reference.link", "document.syncedBlock", "document.subpage"] },
  { id: "data", labelKey: "mrnoteWorkspace.slash.groupData", layout: "rows", ids: ["database.inline", "document.liveField", "document.button"] },
  { id: "ai", labelKey: "mrnoteWorkspace.slash.groupAi", layout: "rows", ids: ["window.ai", "document.meetingNotes"] },
];
/** The name an item has in the default view when it differs from its label (a tile's short name; "embed from any file"). */
const VIEW_LABEL_KEY: Readonly<Record<string, string>> = {
  "document.reference.embed": "mrnoteWorkspace.slash.embedAny",
  "spreadsheet.range": "mrnoteWorkspace.slash.tileRange",
  "presentation.slideMirror": "mrnoteWorkspace.slash.tileSlide",
  "pdf.region": "mrnoteWorkspace.slash.tilePdf",
  "code.snippet": "mrnoteWorkspace.slash.tileCode",
  "database.view": "mrnoteWorkspace.slash.tileDatabase",
  "window.embed": "mrnoteWorkspace.slash.tileWindow",
};
const DOCUMENT_DEFAULT_IDS = new Set(DOCUMENT_MENU_SECTIONS.flatMap((section) => section.ids));

/** Kill switch (on): the document's `/` default view is DOCUMENT_MENU_SECTIONS (off: the primary items by group). */
const SLASH_SECTIONED_DEFAULT_VIEW = true;

/**
 * Kill switch (on): typed for, a ribbon block nothing else matches is offered as itself, marked as the ribbon's
 * ("/标题" finds Heading 1 -- the ribbon's own command, with its Markdown shortcut -- rather than "no matches").
 * Never in the default view, and never above an item of `/`'s own.
 */
const RIBBON_BLOCKS_WHEN_TYPED = true;

/** An item's visibility: its own, else the agreed default for its id, else "search". */
export function insertVisibility(item: InsertItem, surface?: InsertSurface): InsertVisibility {
  if (SLASH_SECTIONED_DEFAULT_VIEW && surface === "document" && DOCUMENT_DEFAULT_IDS.has(item.id) && item.visibility !== "ribbon" && item.visibility !== "elsewhere") return "primary";
  const visibility = item.visibility ?? VISIBILITY_BY_ID[item.id] ?? "search";
  
  return visibility === "ribbon" && !SLASH_LEAVES_RIBBON_BLOCKS ? "primary" : visibility;
}

/** Kill switch (on): the ribbon's blocks are not in the `/` menu (InsertVisibility "ribbon"). */
const SLASH_LEAVES_RIBBON_BLOCKS = true;

/** At most this many recently used items lead the default view (a document's: a row of chips, MAX_RECENT_CHIPS). */
export const MAX_RECENTS_SHOWN = 5;
export const MAX_RECENT_CHIPS = 3;

export interface InsertItem {
  /** Stable id, namespaced by the registering editor: "document.heading1", "spreadsheet.range". */
  id: string;
  group: InsertGroup;
  /** i18n key (resolved with the host's translator) or literal label. */
  labelKey: string;
  descriptionKey?: string;
  /** Icon key (lib/workspace-objects icons / houseIcons name). */
  icon: string;
  /** Extra search words in any language: ["table", "表格", "biaoge", "grid"]. */
  keywords?: readonly string[];
  /** Markdown-style shortcut shown at the right ("#", "[]", "```"). */
  shortcut?: string;
  /** Where the item may be inserted. */
  surfaces: readonly InsertSurface[];
  /** Where it shows in the `/` menu (InsertVisibility); absent: the default for its id, else "search". */
  visibility?: InsertVisibility;
  /** Hide the item in a context where it cannot work (read-only, inside a table…). */
  available?(context: InsertContext): boolean;
  run(context: InsertContext): void | Promise<void>;
}

const items = new Map<string, InsertItem>();
const listeners = new Set<() => void>();
const RECENTS_KEY = "mrai:insert-recents";
const MAX_RECENTS = 8;
const GROUP_ORDER: readonly InsertGroup[] = ["basic", "media", "reference", "embed", "data", "page", "ai"];

/** Register items; returns the unregister. Re-registering an id replaces it. */
export function registerInsertItems(list: readonly InsertItem[]): () => void {
  for (const item of list) items.set(item.id, item);
  listeners.forEach((listener) => listener());
  return () => {
    for (const item of list) if (items.get(item.id) === item) items.delete(item.id);
    listeners.forEach((listener) => listener());
  };
}







export interface InsertItemLoader {
  /** Stable id, namespaced by the registering editor: "database.items". Registering the same id again replaces it. */
  id: string;
  surfaces: readonly InsertSurface[];
  load(): Promise<void | readonly InsertItem[]>;
}

interface LoaderEntry {
  loader: InsertItemLoader;
  state: "idle" | "loading" | "done";
  run: Promise<boolean> | null;
}
const loaders = new Map<string, LoaderEntry>();

/** Register a loader of insert items (see `InsertItemLoader`); returns the unregister. */
export function registerInsertItemLoader(loader: InsertItemLoader): () => void {
  const entry: LoaderEntry = { loader, state: "idle", run: null };
  loaders.set(loader.id, entry);
  return () => {
    if (loaders.get(loader.id) === entry) loaders.delete(loader.id);
  };
}

/**
 * Run the loaders of `surface` not run yet (a menu of that surface is opening). Resolves true when any of them
 * registered something, so the menu matches its query again; never rejects.
 */
export function loadInsertItemsFor(surface: InsertSurface): Promise<boolean> {
  const runs: Promise<boolean>[] = [];
  for (const entry of loaders.values()) {
    if (!entry.loader.surfaces.includes(surface)) continue;
    if (entry.state === "done") continue;
    if (entry.state === "loading" && entry.run) {
      runs.push(entry.run);
      continue;
    }
    const before = items.size;
    entry.state = "loading";
    entry.run = Promise.resolve()
      .then(() => entry.loader.load())
      .then((loaded) => {
        if (loaded && loaded.length) registerInsertItems(loaded);
        entry.state = "done";
        return items.size !== before || Boolean(loaded && loaded.length);
      })
      .catch(() => {
        // asked again the next time a menu opens
        entry.state = "idle";
        return false;
      });
    runs.push(entry.run);
  }
  if (runs.length === 0) return Promise.resolve(false);
  return Promise.all(runs).then((added) => added.some(Boolean));
}

export function onInsertRegistryChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function readRecents(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_RECENTS) : [];
  } catch {
    return [];
  }
}

function writeRecents(key: string, id: string): void {
  if (typeof window === "undefined") return;
  try {
    const next = [id, ...readRecents(key).filter((entry) => entry !== id)].slice(0, MAX_RECENTS);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // storage unavailable: no recents
  }
}

export function recentInsertIds(): string[] {
  return readRecents(RECENTS_KEY);
}

export function noteInsertUsed(id: string): void {
  writeRecents(RECENTS_KEY, id);
}

export interface InsertMenuEntry {
  item: InsertItem;
  label: string;
  description: string;
  recent: boolean;
  /** A ribbon block offered because it was typed for and nothing of `/`'s own matched (RIBBON_BLOCKS_WHEN_TYPED). */
  viaRibbon?: boolean;
}

/**
 * The menu for a host: the items of its surface that are available, matched
 * against the query. With no query: recently used first, then by group in a
 * fixed order. With a query: by match quality, recents lifted among equals.
 */
export function insertMenu(context: InsertContext): InsertMenuEntry[] {
  const recents = recentInsertIds();
  const available = [...items.values()].filter(
    (item) => item.surfaces.includes(context.surface) && (item.available ? item.available(context) : true),
  );
  const entry = (item: InsertItem): InsertMenuEntry => ({
    item,
    label: context.translate(item.labelKey),
    description: item.descriptionKey ? context.translate(item.descriptionKey) : "",
    recent: recents.includes(item.id),
  });
  // the ribbon's blocks and the actions with a home elsewhere are not offered here at all, typed for or not
  const visibilityOf = (item: InsertItem) => insertVisibility(item, context.surface);
  const entries = available.filter((item) => { const visibility = visibilityOf(item); return visibility !== "ribbon" && visibility !== "elsewhere"; }).map(entry);
  if (!context.query.trim()) {
    // The default view: up to MAX_RECENTS_SHOWN recently used (never an action), then the primary items by group --
    
    const order = (e: InsertMenuEntry) => GROUP_ORDER.indexOf(e.item.group);
    const sorted = entries.slice().sort((a, b) => order(a) - order(b));
    const top = recents
      .map((id) => sorted.find((e) => e.item.id === id))
      .filter((e): e is InsertMenuEntry => Boolean(e) && visibilityOf(e!.item) !== "action")
      .slice(0, MAX_RECENTS_SHOWN);
    // (only those shown at the top count as recent: the menu groups them apart)
    return [...top.map((e) => ({ ...e, recent: true })), ...sorted.filter((e) => !top.includes(e) && visibilityOf(e.item) === "primary").map((e) => ({ ...e, recent: false }))];
  }
  const candidate = (e: InsertMenuEntry) => ({ label: e.label, keywords: [...(e.item.keywords ?? []), e.item.shortcut ?? "", e.item.id.split(".").pop() ?? ""].filter(Boolean) });
  const ranked = fuzzyRank(entries, context.query, candidate, (e) => (e.recent ? 25 : 0));
  
  const strong = ranked.filter((e) => fuzzyScore(candidate(e), context.query) > WEAK_MATCH);
  if (strong.length) return strong;
  if (RIBBON_BLOCKS_WHEN_TYPED && context.surface === "document") {
    // nothing of `/`'s own matches well: the ribbon's blocks typed for ("/标题"), marked as the ribbon's
    const ribbon = available.filter((item) => visibilityOf(item) === "ribbon").map((item) => ({ ...entry(item), viaRibbon: true }));
    const found = fuzzyRank(ribbon, context.query, candidate, () => 0).filter((e) => fuzzyScore(candidate(e), context.query) > WEAK_MATCH);
    if (found.length) return [...found, ...ranked];
  }
  return ranked;
}

export interface InsertMenuSection {
  id: string;
  /** The heading ("" for none). */
  label: string;
  layout: "tiles" | "rows" | "chips";
  entries: (InsertMenuEntry & { viewLabel?: string })[];
}

/**
 * The default view (no query) as sections, for a host that lays it out (the document's `/`): the recently used as a
 * row of chips (also in their own section: nothing moves when one is used), then DOCUMENT_MENU_SECTIONS, then any
 * other primary item by group. `menu` is what `insertMenu` gave for the same context (every entry here is one of
 * its items). Null where the surface has no sections (its menu is `insertMenu`'s list).
 */
export function insertMenuSections(context: InsertContext, menu: readonly InsertMenuEntry[]): InsertMenuSection[] | null {
  if (!SLASH_SECTIONED_DEFAULT_VIEW || context.surface !== "document" || context.query.trim()) return null;
  const byId = new Map(menu.map((e) => [e.item.id, e]));
  const out: InsertMenuSection[] = [];
  const recents = menu.filter((e) => e.recent).slice(0, MAX_RECENT_CHIPS);
  const viewed = (e: InsertMenuEntry) => (VIEW_LABEL_KEY[e.item.id] ? { ...e, viewLabel: context.translate(VIEW_LABEL_KEY[e.item.id]) } : e);
  // a chip says what its tile or row below says ("表格区域", "从任意文件嵌入…")
  if (recents.length) out.push({ id: "recent", label: context.translate("mrnoteWorkspace.slash.groupRecent"), layout: "chips", entries: recents.map(viewed) });
  const placed = new Set<string>();
  for (const spec of DOCUMENT_MENU_SECTIONS) {
    const entries = spec.ids.map((id) => byId.get(id)).filter((e): e is InsertMenuEntry => Boolean(e));
    if (!entries.length) continue;
    entries.forEach((e) => placed.add(e.item.id));
    out.push({
      id: spec.id,
      label: spec.labelKey ? context.translate(spec.labelKey) : "",
      layout: spec.layout,
      entries: entries.map(viewed),
    });
  }
  
  const rest = menu.filter((e) => !e.recent && !placed.has(e.item.id));
  for (const group of GROUP_ORDER) {
    const entries = rest.filter((e) => e.item.group === group);
    if (entries.length) out.push({ id: `group-${group}`, label: context.translate(`mrnoteWorkspace.slash.group${group[0].toUpperCase()}${group.slice(1)}`), layout: "rows", entries });
  }
  return out;
}

 
export function insertItemsFor(context: InsertContext): InsertMenuEntry[] {
  const recents = recentInsertIds();
  return [...items.values()]
    .filter((item) => item.surfaces.includes(context.surface) && (item.available ? item.available(context) : true))
    .map((item) => ({ item, label: context.translate(item.labelKey), description: item.descriptionKey ? context.translate(item.descriptionKey) : "", recent: recents.includes(item.id) }));
}

export async function runInsertItem(item: InsertItem, context: InsertContext): Promise<void> {
  noteInsertUsed(item.id);
  await item.run(context);
}

export function resetInsertRegistryForTest(): void {
  items.clear();
  loaders.clear();
}
