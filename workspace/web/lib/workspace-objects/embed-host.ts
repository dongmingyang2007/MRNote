/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import {
  adapterForAddress,
  type ObjectMount,
  onObjectAdapterChange,
  type ObjectSnapshot,
  type ObjectStatus,
  type ReferenceMode,
} from "@/lib/workspace-objects/adapters";
import { saveStatusOf } from "@/lib/workspace-objects/side-panel-save";
import { parseObjectAddress, serializeObjectAddress, type ObjectAddress } from "@/lib/workspace-objects/address";
import { withObjectMountContext, type HostPageContext } from "@/lib/workspace-objects/mount-context";
import { openSidePanel, sidePanelOf } from "@/lib/workspace-objects/side-panel";
import { serverSnapshot } from "@/lib/workspace-objects/default-adapters";
import { presentableSnapshot } from "@/lib/workspace-objects/display-text";
import { RESOLVE_DEADLINE_MS, peekObjectBox, peekResolvedObject, resolveObject, resolveObjects, subscribeObjectChanges, type ResolvedObject } from "@/lib/workspace-objects/resolve";
import { primePdfRegionBoxes } from "@/lib/pdf-objects/prime-region-boxes";
import { hostLabDebug, hostLabEnd, hostLabRead, hostLabStart } from "@/lib/workspace-objects/host-lab-debug";
import { keepObjectPicture, objectPicturesReady, peekObjectPicture, preloadObjectPictures, whenObjectPicturesLoaded } from "@/lib/workspace-objects/picture-store";

import { openMrMenu, type MrMenuItem } from "@/components/console/editor/native-document/object-graph/mrMenu";
import { hasFixedAspect } from "@/components/console/editor/native-document/object-graph/mirrorReservation";
import { MR_SNAPSHOT_CACHE_MAX } from "@/components/console/editor/native-document/object-graph/mrNodeSpecs";
import { objectIconSvg, objectIconTone } from "@/components/console/editor/native-document/object-graph/objectIcons";
import { cacheableSnapshot, readCachedSnapshot, renderSnapshot, type CachedSnapshot } from "@/components/console/editor/native-document/object-graph/snapshotRender";

export interface MrRuntime {
  translate(key: string, values?: Record<string, string | number>): string;
  /** The page being edited (the references table's source). */
  hostAddress(editorDom?: Element | null): ObjectAddress | null;
  theme(): "light" | "dark";
  revealMode(): "canvas" | "classic";
  /** What the host page's own window gave it, for editors mounted inside it (CONTRACTS §2 v1.2). */
  pageContext?(editorDom?: Element | null): HostPageContext | null;
}

/** On the container of a mounted (or mirrored) object of another editor: the document's content rules do not reach past it. */
export const MOUNT_BOUNDARY_ATTR = "data-mr-mount-boundary";







export const OBJECT_GRACE_MS = 1500;
/** A "not synced" answer (the server did not answer in time) is asked again a few times, further apart each time. */
export const RETRY_AFTER_MS = [4000, 10000, 25000];

// The pictures this browser last drew of its embeds are read into memory as soon as the host loads, before any page
// has built its blocks: a block opened again draws its picture from the first frame (./picture-store).
if (typeof window !== "undefined") void preloadObjectPictures();







export const PICTURE_WAIT_MS = 40_000;
/** How long a database view's estimated height is held under it while it loads its rows (holdWhileMounting). */
export const MOUNT_HOLD_MS = 4000;
/** The longest a database view's estimated height is held while it is still loading (holdWhileMounting). */
export const MOUNT_HOLD_MAX_MS = 20_000;
/** Kill switches (on): the hold lasts until the view is drawn (false: a fixed MOUNT_HOLD_MS); a database view not
 *  mounted yet keeps its estimated height under the stand-in drawn first (false: the stand-in's own height). */
const MOUNT_HOLD_UNTIL_DRAWN = true;
const STATED_HEIGHT_HOLDS_DATABASE_VIEW = true;
/** Kill switches (on): the hold is let go once the view itself is drawn (off: anything not loading); a database view
 *  whose estimate comes after it mounted is held from then on (off: held only from the mount). */
const DRAWN_MEANS_THE_VIEW = true;
const HOLD_WHEN_THE_BOX_COMES_LATE = true;
/** Kill switch (on): a mounted database view takes its own height -- the stand-in's stated height is let go (layOut). */
const DATABASE_VIEW_LETS_STATED_HEIGHT_GO = true;

/** Snapshots this reader's session has drawn, by address (newest 200). */
const sessionSnapshots = new Map<string, CachedSnapshot>();
function rememberSessionSnapshot(key: string, snapshot: CachedSnapshot): void {
  sessionSnapshots.delete(key);
  sessionSnapshots.set(key, snapshot);
  if (sessionSnapshots.size > 200) sessionSnapshots.delete(sessionSnapshots.keys().next().value as string);
}

/**
 * Objects of a picture kind (a PDF region, ...) whose own drawing in this session was words or a table (a region
 * the PDF reads as a table): their mirrors hold the height they were drawn at, not the picture's proportions.
 */
const mirrorsDrawnAsWords = new Set<string>();

/** Write a style property only when it changes (a scroll's worth of blocks laid out again must not restyle them). */
function putStyle(element: HTMLElement, name: "width" | "minHeight" | "aspectRatio", value: string): void {
  if (element.style[name] !== value) element.style[name] = value;
}

/** The object's title as this reader last resolved it ("" when they have not, or may not). */
export function knownTitle(address: ObjectAddress | string): string {
  const known = peekResolvedObject(address);
  return known?.status === "ok" ? known.title : "";
}








export function objectName(resolved: ResolvedObject | null, saved: string, place = ""): string {
  if (resolved && (resolved.status === "forbidden" || resolved.status === "deleted")) return "";
  return resolved?.title || saved || place;
}

/** What stands for an object that has no words of its own to show: its name, its page's, or "Untitled". */
export function labelOf(resolved: ResolvedObject | null, runtime: MrRuntime, saved = ""): string {
  const page = resolved && resolved.status !== "forbidden" && resolved.status !== "deleted" ? resolved.pageTitle ?? "" : "";
  return objectName(resolved, saved) || page || runtime.translate("mrnoteWorkspace.object.untitled");
}

// --- one IntersectionObserver per scroll root --------------------------------

type Visible = (visible: boolean) => void;
const watchers = new WeakMap<Element, Visible>();
let observer: IntersectionObserver | null = null;

export function watchVisibility(element: Element, callback: Visible): () => void {
  if (typeof IntersectionObserver === "undefined") {
    callback(true);
    return () => {};
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) watchers.get(entry.target)?.(entry.isIntersecting);
    },
    { rootMargin: "400px 0px 400px 0px" },
  );
  let told = false;
  watchers.set(element, (visible) => {
    told = true;
    callback(visible);
  });
  observer.observe(element);
  // An observer that never reports (seen as a chip and a block left on "loading" for good) must not leave the
  // reference unresolved: after the grace period it is treated as in view once.
  const fallback = setTimeout(() => {
    if (!told && watchers.has(element)) callback(true);
  }, OBJECT_GRACE_MS);
  return () => {
    clearTimeout(fallback);
    watchers.delete(element);
    observer?.unobserve(element);
  };
}

// --- shared pieces -------------------------------------------------------------

export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  return node;
}

/**
 * The words for an object that cannot be told any more, by what it is: a PDF comment ("Comment not
 * found again"), a place on a PDF page -- a page or a region -- ("Place not found again"), anything
 * else "Not found again". Never one kind's words for another (a region was said to be a comment).
 */
function unlocatedText(runtime: MrRuntime, kind: string): string {
  if (kind === "pdf.annotation") return runtime.translate("mrnoteWorkspace.pdf.unlocated");
  if (kind === "pdf.page" || kind === "pdf.region" || kind === "pdf") return runtime.translate("mrnoteWorkspace.pdf.placeUnlocated");
  return runtime.translate("mrnoteWorkspace.object.unlocated");
}

export function statusText(runtime: MrRuntime, status: ObjectStatus | "loading", kind = ""): string {
  switch (status) {
    case "deleted":
      return runtime.translate("mrnoteWorkspace.object.deleted");
    case "forbidden":
      return runtime.translate("mrnoteWorkspace.object.forbidden");
    case "offline":
      return runtime.translate("mrnoteWorkspace.object.offline");
    case "unlocated":
      return unlocatedText(runtime, kind);
    case "loading":
      return runtime.translate("mrnoteWorkspace.object.loading");
    default:
      return "";
  }
}

/**
 * What a reference is shown as: a link, or an embed (CONTRACTS 2.x: a mirror and a co-edit block are both
 * "Embed"; a mirror is an embed locked as read-only).
 */
export function modeLabel(runtime: MrRuntime, mode: ReferenceMode): string {
  return runtime.translate(mode === "link" ? "mrnoteWorkspace.mode.link" : "mrnoteWorkspace.mode.embed");
}

export function kindLabel(runtime: MrRuntime, kind: string): string {
  return runtime.translate(`mrnoteWorkspace.kind.${(kind || "page").replace(".", "_")}`);
}

/** Kill switch (on): a double-click on an embedded object edited elsewhere opens its editor's window beside the
 * container's (off: the side panel, as 11.6b first had it). */
const DOUBLE_CLICK_OPENS_EDITOR_WINDOW = true;

export async function reveal(address: ObjectAddress, runtime: MrRuntime, editor: ResolvedObject["editor"], besideWindowId?: string): Promise<void> {
  await adapterForAddress(address, editor)?.reveal(address, { mode: runtime.revealMode(), select: true, ...(besideWindowId ? { besideWindowId } : {}) });
}







export function reportEmbedBoxAdjusted(detail: { kind: string; editor: string; from: "resolved" | "provisional" | "none"; moved: boolean; width: number; height: number }): void {
  const event = { event: "mrnote_workspace.embed.box_adjusted", ...detail };
  try {
    console.info("[telemetry]", JSON.stringify(event));
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("mrai:mrnote-workspace:telemetry", { detail: event }));
  } catch {
    /* saying it must never break the block */
  }
}

/** The page version a picture's version starts with ("12" of "12:ab34"), or null when it has none. */
export function pageVersionOf(version: string): number | null {
  const head = /^(\d+)(?::|$)/u.exec(version);
  return head ? Number(head[1]) : null;
}

/** An editor's refusal that says why (an Error with a string `reason`, e.g. the workbook's ChartPictureError) as an `error` snapshot. */
export function failureOf(error: unknown): ObjectSnapshot | null {
  const reason = (error as { reason?: unknown } | null)?.reason;
  if (typeof reason !== "string") return null;
  return { type: "error", reason, plain: "", version: null, intrinsic: { width: 0, height: 0 } };
}

/** Why a snapshot is not drawn: its editor said it failed, it came back empty, or it is of a type the host does not know. */
export type SnapshotRefusal = { reason: "error" | "empty" | "unknown"; text: string };

const KNOWN_SNAPSHOT_TYPES = new Set(["text", "table", "image", "html", "element", "react", "error"]);
const PICTURE_SRC = /^(data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]|blob:|https?:|\/)/iu;








export function snapshotRefusal(snapshot: ObjectSnapshot | null | undefined, editor?: string | null): SnapshotRefusal | null {
  const type = String((snapshot as { type?: unknown } | null)?.type ?? "");
  if (!snapshot || !KNOWN_SNAPSHOT_TYPES.has(type)) return { reason: "unknown", text: type };
  if (snapshot.type === "error") return { reason: "error", text: String(snapshot.reason ?? "").trim() };
  const wordsMayBeEmpty = editor === "document" || editor === "page";
  switch (snapshot.type) {
    case "image":
      return typeof snapshot.src === "string" && PICTURE_SRC.test(snapshot.src) && snapshot.src.length > 22 ? null : { reason: "empty", text: "" };
    case "text":
      // (a range the open workbook no longer has answers "" as deleted: resolving says so)
      return wordsMayBeEmpty || snapshot.version === "deleted" || String(snapshot.text ?? "").trim() || String(snapshot.plain ?? "").trim() ? null : { reason: "empty", text: "" };
    case "table":
      return Array.isArray(snapshot.rows) && snapshot.rows.length > 0 ? null : { reason: "empty", text: "" };
    case "html":
      return wordsMayBeEmpty || String(snapshot.html ?? "").trim() ? null : { reason: "empty", text: "" };
    default:
      return null;
  }
}

let refusalCount = 0;
/** How many snapshots this tab refused (for the acceptance probes). */
export function embedSnapshotRefusals(): number {
  return refusalCount;
}

 
export function reportEmbedSnapshotRefused(detail: { kind: string; editor: string; reason: SnapshotRefusal["reason"] | "timeout"; text: string; own: boolean }): void {
  refusalCount += 1;
  const event = { event: "mrnote_workspace.embed.snapshot_refused", ...detail, text: detail.text.slice(0, 200) };
  try {
    console.info("[telemetry]", JSON.stringify(event));
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("mrai:mrnote-workspace:telemetry", { detail: event }));
  } catch {
    /* saying it must never break the block */
  }
}

// --- the container -------------------------------------------------------------

/** What the host reads of the embedded object as its container keeps it. */
export interface EmbedAttrs {
  address: string;
  kind: string;
  /** The object's own size (co-edit), or the reserved width and content height (mirror). 0: none yet. */
  width: number;
  height: number;
  title: string;
  snapshot: string;
  sourceVersion: string;
}

export interface EmbedContainer {
  /** The side panel closed: give the block the focus back (a document selects it whole). */
  refocus?(): void;
  readonly document: Document;
  readonly mode: Exclude<ReferenceMode, "link">;
  readonly runtime: MrRuntime;
  attrs(): EmbedAttrs;
  /** May the reader change the object here (the container's own state: a document's view, a canvas's role). */
  editable(): boolean;
  /** Locked as read-only (CONTRACTS 2.x: the block's own setting, shown on its badge). A mirror is always locked. */
  locked?(): boolean;
  /** The element page context and host address are read from (a document's editor DOM). */
  contextElement(): Element | null;
  /** Keep what the host learned (title/snapshot cleared, kind, sourceVersion, syncedAt, width, height), off the undo stack. */
  writeCache(attrs: Record<string, unknown>): void;
  /**
   * How the box is sized. "column": the object's size, never wider than the container, nor taller than
   * `availableHeight` (a CSS length) less the title bar -- a document's text column and page. "fill": the
   * box fills the container's own element, which the container sizes (a canvas card).
   */
  readonly sizing: "column" | "fill";
  availableHeight?(): string;
  /**
   * Where a layout object (a workbook range, a PDF page, a slide, code lines) is edited beside the container
   * (CONTRACTS 11.6b item 2): the element the side panel slides out in -- a document's window, the canvas's
   * viewport. Absent or null: such an object is opened in its own window instead.
   */
  sidePanelContainer?(): HTMLElement | null;
  /** The part of that container's top the panel leaves uncovered (a window's title bar and ribbon), in CSS px. */
  sidePanelInsetTop?(): number;
  /** The part of its bottom the panel leaves uncovered (a window's status bar), in CSS px. */
  sidePanelInsetBottom?(): number;
  /** A synced block's mounted editor: its caret is its own while it is here (a document holds its own view's caret off it). */
  holdMounted?(body: HTMLElement): () => void;
  /**
   * The block's own identity in its document (its block id). A block the editor makes again a moment after (the page
   * layout moving it between sheets: a rebalance re-creates its node view) takes over what the one before had --
   * its resolution, its drawing, its mounted editor -- instead of asking and mounting everything again (probe56/57:
   * every inserted embed was made twice, its resolve and snapshot sent twice).
   */
  identity?(): string;
  /** The menu's items (the host adds its own "refresh" for a mirror). */
  menuItems(resolved: ResolvedObject | null): MrMenuItem[];
}



const WRITE_SIZES_ON_OPEN = false;

/** The default "available height" of a document: a page's content area. */
// The page's own height is set on each sheet as --page-height-px (DocumentPageSetup); --page-height was never set, so a

// window 963 px tall on a page whose body is 864 px -- its bar's button under the footer's 双击编辑 strip).
export const PAGE_CONTENT_HEIGHT = "var(--page-height-px, var(--page-height, 100000px)) - var(--page-margin-top, 0px) - var(--page-margin-bottom, 0px)";


// An embed whose node keeps no box held a placeholder until it came near the view and was resolved, then jumped
// to the object's proportions (128 -> 254 or 805 px) while the document scrolled -- most of WebKit's scroll p95.
// Now the embeds a document opens with (every host made in the same task) are taken together: a PDF region's box

// address in one batched resolve; each time boxes arrive, the hosts lay their box out again.
const liveBoxes = new Set<EmbeddedObjectBox>();

/** The embedded block drawn in this element (its node view's dom), while it is on the page. */
export function embeddedBoxOf(element: Element | null): EmbeddedObjectBox | null {
  if (!element) return null;
  for (const box of liveBoxes) if (box.dom === element) return box;
  return null;
}
let boxQueue: EmbeddedObjectBox[] | null = null;

function queueForBoxes(box: EmbeddedObjectBox): void {
  if (!boxQueue) {
    boxQueue = [];
    queueMicrotask(() => {
      const batch = boxQueue ?? [];
      boxQueue = null;
      primeDocumentBoxes(batch.map((each) => each.addressText()));
    });
  }
  boxQueue.push(box);
}

function relayAll(): void {
  for (const box of liveBoxes) box.applySize();
}

/**
 * A document's embeds, all at once: regions primed from their addresses (no network), the rest resolved in one
 * batch (/objects/resolve); the hosts lay out again after each. Returns when the batch is answered.
 */
export function primeDocumentBoxes(addresses: Iterable<string>): Promise<void> {
  const all = [...new Set([...addresses].filter(Boolean))];
  if (all.length === 0) return Promise.resolve();
  primePdfRegionBoxes(all);
  const rest = all.filter((address) => !peekObjectBox(address) && parseObjectAddress(address));
  relayAll();
  if (rest.length === 0) return Promise.resolve();
  return resolveObjects(rest).then(relayAll, () => undefined);
}

/** An attribute written only when it differs (a write of the same value still dirties style and layout). */
function setIfChanged(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** Words written only when they differ (textContent replaces the text node even when they are the same). */
function textIfChanged(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/**
 * Drawings asked of an object's editor and not answered yet, by object, theme, density and width (to 40 px): a second
 * block asking for the same drawing meanwhile -- one made again by the page layout, the same object embedded twice --
 * joins the one under way instead of asking (and printing) it again (probe56: two snapshot requests per insert).
 */
const snapshotsUnderWay = new Map<string, Promise<ObjectSnapshot>>();
function sharedSnapshot(address: ObjectAddress, width: number, theme: string, pixelRatio: number, ask: () => Promise<ObjectSnapshot>): Promise<ObjectSnapshot> {
  // Only a drawing that is a picture (a workbook's range, table, chart: the server's print) is shared; an editor that
  // draws into the block itself (an element or a React tree: a PDF page, a slide, code) gives each block its own --
  // its mount is one block's (3610 3f22579da76: a shared PDF drawing left the block on its skeleton).
  if (!String(address.anchor?.kind ?? "").startsWith("spreadsheet.")) return ask();
  const key = `${serializeObjectAddress(address)}|${theme}|${pixelRatio}|${Math.round(width / 40)}`;
  const under = snapshotsUnderWay.get(key);
  if (under) return under;
  const asked = Promise.resolve().then(ask).finally(() => {
    if (snapshotsUnderWay.get(key) === asked) snapshotsUnderWay.delete(key);
  });
  snapshotsUnderWay.set(key, asked);
  return asked;
}

/** Blocks just taken out of a document, kept a moment for the block made again in their place (EmbedContainer.identity). */
const parkedBoxes = new Map<string, { box: EmbeddedObjectBox; timer: ReturnType<typeof setTimeout> }>();
/** How long a block taken out waits for its successor before it is torn down for good. */
export const PARK_MS = 1500;
/** Kill switch (on): a parked block that shows its object is taken over at once even while still at work. */
export const ADOPT_THE_DRAWN_WHILE_BUSY = true;
/** Kill switch (on): a parked block's own drawing to come (it cannot come while parked) is not work a successor waits for. */
export const PARKED_DRAWING_IS_NOT_WORK = true;
/** Kill switch (on): a block taken out with nothing drawn never parks over a parked block that shows its object. */
export const PARK_KEEPS_THE_DRAWN = true;







export const CACHED_WORDS_ARE_NOT_A_DRAWING = true;
/** The switch as it stands now: on, unless a probe set `globalThis.__mrCachedWordsAreADrawing` (its A/B arm). */
function cachedWordsAreNotADrawing(): boolean {
  return CACHED_WORDS_ARE_NOT_A_DRAWING && !(globalThis as { __mrCachedWordsAreADrawing?: boolean }).__mrCachedWordsAreADrawing;
}
/** Kill switch (on): a block that comes into view again showing its object (or reading it) asks nothing again. */
export const SHOWN_AGAIN_ASKS_NOTHING = true;
/** Kill switch (on): a block made again waits for a parked block's picture still decoding (false: only its read). */
export const WAIT_FOR_DECODE = true;
/** A parked block whose read or drawing a successor waits for is kept until it ends, at most this long. */
export const PARKED_RUN_MS = PICTURE_WAIT_MS + 5_000;

/** Lab only (marks): the block an element is, for a probe -- `window.__mrBoxOf(element)` reads its state. */
const labBoxes = new WeakMap<Element, EmbeddedObjectBox>();
function labBoxOf(element: Element, box: EmbeddedObjectBox): void {
  labBoxes.set(element, box);
  const host = globalThis as typeof globalThis & { __mrBoxOf?: (element: Element) => Record<string, unknown> | null };
  host.__mrBoxOf ??= (el: Element) => {
    const found = labBoxes.get(el) as unknown as Record<string, unknown> | undefined;
    if (!found) return null;
    const pick = ["started", "loading", "again", "visible", "hasContent", "parked", "destroyed", "adoptChecked", "adoptedAtOnce", "keptChecked", "shownVersion"];
    return Object.fromEntries([...pick.map((key) => [key, found[key]]), ["running", !!found.running], ["lateDraw", !!found.lateDraw], ["decoding", !!found.decoding], ["identity", (found.container as { identity?: () => string } | undefined)?.identity?.() ?? ""]]);
  };
}

export class EmbeddedObjectBox {
  readonly dom: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  readonly menuButton: HTMLButtonElement;
  private readonly mode: Exclude<ReferenceMode, "link">;
  private readonly runtime: MrRuntime;
  private resolved: ResolvedObject | null = null;
  private titleButton: HTMLButtonElement;
  private badge: HTMLElement;
  private state: HTMLElement;
  private iconHost: HTMLElement;
  private stopWatching: () => void;
  private stopAdapters: () => void;
  private unsubscribe: (() => void) | null = null;
  private disposeBody: (() => void) | null = null;
  private visible = false;
  private loading = false;
  private again = false;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;
  private hasContent = false;
  




  private heldHeight = 0;
  /** The content elements watched for their own size (a mirror held taller than its content shrinks to it). */
  private watchedContent: Element[] = [];
  private openButton: HTMLButtonElement | null = null;
  





  private laidOut: { width: number; height: number } | null = null;
  /** A synced block's editor, mounted in the block (see the module comment). */
  private mountHandle: ObjectMount | null = null;
  private mountedFor: string | null = null;
  private mountHost: HTMLElement | null = null;
  private releaseCaret: (() => void) | null = null;
  private editableGiven: boolean | null = null;
  private editableTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly container: EmbedContainer) {
    const labMount = hostLabStart("mount");
    this.mode = container.mode;
    this.runtime = container.runtime;
    const doc = container.document;
    this.dom = el(doc, "div", `mr-object mr-object--${this.mode}`);
    this.dom.setAttribute(this.mode === "mirror" ? "data-mr-mirror" : "data-mr-coedit", "");
    this.dom.setAttribute("role", "group");
    this.dom.contentEditable = "false";

    this.head = el(doc, "div", "mr-object__head");
    this.iconHost = el(doc, "span", "mr-object__icon");
    this.titleButton = el(doc, "button", "mr-object__title");
    this.titleButton.type = "button";
    this.titleButton.addEventListener("click", this.onOpen);
    this.badge = el(doc, "span", "mr-object__badge");
    this.state = el(doc, "span", "mr-object__state");
    this.state.setAttribute("role", "status");
    this.menuButton = el(doc, "button", "mr-object__menu");
    this.menuButton.type = "button";
    this.menuButton.innerHTML = objectIconSvg("more");
    this.menuButton.setAttribute("aria-haspopup", "menu");
    this.menuButton.setAttribute("aria-expanded", "false");
    this.menuButton.addEventListener("click", this.onMenu);
    this.head.append(this.iconHost, this.titleButton, this.badge, this.state);
    if (this.mode === "coedit") {
      this.openButton = el(doc, "button", "mr-object__action");
      this.openButton.type = "button";
      this.openButton.setAttribute("data-mr-action", "open-original");
      this.openButton.addEventListener("click", this.onOpen);
      this.head.append(this.openButton);
    }
    this.head.append(this.menuButton);

    this.body = el(doc, "div", "mr-object__body");
    // (the lab switch "no-shell": the title bar is built, never put in or drawn -- host-lab-debug.ts)
    if (hostLabDebug().noShell) this.dom.append(this.body);
    else this.dom.append(this.head, this.body);
    // (lab only, the marks switch on a local host: the block's state readable by a probe from its element)
    if (hostLabDebug().marks) labBoxOf(this.dom, this);
    // A double-click opens the original (where the object is changed: §11.6 change order).
    this.body.addEventListener("dblclick", this.onBodyDoubleClick);
    this.body.addEventListener("mousedown", this.onBodyPress);
    this.dom.addEventListener("contextmenu", this.onContextMenu);

    this.resolved = peekResolvedObject(String(container.attrs().address || ""));
    if (this.mode === "mirror") this.heldHeight = Number(container.attrs().height) || 0;
    // every embed of a document opened in this task is resolved in one batch now, not as each comes into view
    liveBoxes.add(this);
    queueForBoxes(this);
    // The reserved box is in place before anything is drawn (CONTRACTS 11.6 rule 4): synchronously, here.
    this.applySize();
    this.paintHead();
    // a block made again in the place of a parked one that shows something takes it over here, before anything is
    // drawn: its own stand-in painted first flashed another look for a frame (probe65 on 01f5, WebKit: a synced
    // block's words-only copy, 44 px, between its two editors of 56 px)
    if (!this.adoptAtOnce()) this.paintCached();
    this.stopWatching = watchVisibility(this.dom, (visible) => {
      this.visible = visible;
      if (!visible) return;
      // Seen again with what it shows, or while it reads: nothing is asked (a change heard meanwhile -- `again` -- is
      // read). The page layout moving a block past the viewport and back asked its snapshot again: gate56 on 3620
      // WebKit, a PDF page drawn at 1.9 s asked again at 2.3 s; a show while it read made a second read after it.
      // (a block just taken over at its making goes through load: it settles what it took over there)
      if (SHOWN_AGAIN_ASKS_NOTHING && this.started && !this.adoptedAtOnce && (this.hasContent || this.loading || !!this.mountHandle) && !this.again) return;
      this.load(false);
    });
    // An editor's adapter that registers later (its bundle loads on demand) draws the object in place of the
    // server's stand-in.
    this.stopAdapters = onObjectAdapterChange(() => {
      // (the adapter may be the one that knows the box to hold before the snapshot)
      if (!this.hasContent) this.applySize();
      
      // adapters after the first screen made every block in view ask and draw again, once per registration (probe58
      // on 3610 3f22579da76: three more rounds of resolve and snapshot after the pictures were in).
      const address = this.address();
      if (this.hasContent && address && this.askedAdapter && adapterForAddress(address, this.editorOf(this.resolved)) === this.askedAdapter) return;
      if (this.visible) this.load(false);
    });
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver((entries) => {
        const box = entries?.[entries.length - 1]?.borderBoxSize?.[0];
        this.laidOut = box ? { width: box.inlineSize, height: box.blockSize } : null;
        this.fitDrawing();
        this.noteSize();
      });
      this.resizeObserver.observe(this.body);
    }
    hostLabEnd("mount", labMount, this.labDetail);
  }

  /** A synced block's mounted editor, while it is there. */
  get mount(): ObjectMount | null {
    return this.mountHandle;
  }

  /** The element the mounted editor was given (`mountEditable`'s host), while it is mounted. */
  get mountElement(): HTMLElement | null {
    return this.mountHandle ? this.mountHost : null;
  }

  /**
   * A synced block -- an unlocked embed of a block of a document -- is edited where it is: its editor is
   * mounted in the block. Every other embed is only shown.
   */
  private mountsInline(): boolean {
    
    
    if (this.isDatabaseView()) return true;
    const kind = this.address()?.anchor?.kind;
    
    // (17.2 a), within its own limit of live windows -- locked, it is still the running window, shown unusable (17.8).
    if (kind === "window.instance") return this.mode === "coedit" || this.mode === "mirror";
    
    if (kind === "agent.conversation") return this.mode === "coedit" || this.mode === "mirror";
    
    if (this.isWindowPage()) return true;
    
    // locked, it is not mounted (the stand-in shows it)
    if (this.isMeetingPage()) return this.mode === "coedit" && !this.locked;
    if (this.mode !== "coedit" || this.locked) return false;
    return kind === "document.block";
  }

  /** An embed of a database view (or a record shown in one): it has no title bar or frame of the host's (bare). */
  private isDatabaseView(): boolean {
    const kind = this.address()?.anchor?.kind;
    return kind === "database.view" || kind === "database.record";
  }

  /** May the mounted editor change its object here: the container's editability, and not locked. */
  private mountEditableNow(): boolean {
    return this.container.editable() && !this.locked;
  }

  /** Device pixels per CSS px a picture is asked for at: the screen's, at least 2 (a picture is never blurred). */
  private pixelRatio(): number {
    const dpr = this.dom.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    return Math.min(4, Math.max(2, Number.isFinite(dpr) ? dpr : 1));
  }

  /** Locked as read-only: a mirror always; an embedded block when its container says so. */
  get locked(): boolean {
    return this.mode === "mirror" || Boolean(this.container.locked?.());
  }

  /** The container's lock was switched (only its attribute changed: nothing is mounted again). */
  lockChanged(): void {
    this.paintHead();
    // A synced block locked (or unlocked): its editor goes (or comes) -- the block itself stays.
    const mounted = Boolean(this.mountHandle);
    if (mounted === this.mountsInline()) {
      // (a database view stays mounted: locked, it is read-only)
      if (mounted) this.updateEditable();
      return;
    }
    if (mounted) {
      this.unmount();
      this.body.replaceChildren();
      this.body.removeAttribute("data-mr-snapshot");
      this.hasContent = false;
      this.paintCached();
    }
    if (this.visible) this.load(true);
  }

  private attrs(): EmbedAttrs {
    return this.container.attrs();
  }

  /** Its address as written (for the batch at open). */
  addressText(): string {
    return String(this.attrs().address || "");
  }

  private address(): ObjectAddress | null {
    return parseObjectAddress(this.attrs().address);
  }

  /**
   * A co-edit block's box: the object's own size (the container's width and
   * height, from its snapshot), kept in proportion, never wider than the
   * container and never taller than what it can hold. The box is the
   * container's, so moving the block or typing around it lays nothing out again.
   */
  /** The box the node itself carries (width and height both stated), whatever the mode. */
  private nodeBox(): { width: number; height: number } | null {
    const width = Number(this.attrs().width) || 0;
    const height = Number(this.attrs().height) || 0;
    return width >= 16 && height >= 16 ? { width, height } : null;
  }

  /** The object's own size as the container keeps it (written from the first snapshot: noteBox). */
  private storedBox(): { width: number; height: number } | null {
    if (this.mode !== "coedit") return null;
    const width = Number(this.attrs().width) || 0;
    const height = Number(this.attrs().height) || 0;
    if (width > 0 && height > 0) return { width, height };
    // a height only, for an object that fills the column (code lines, written when it was inserted)
    if (height >= 16 && this.fillsColumn()) return { width: 0, height };
    return null;
  }

  /** Code lines and symbols take the column's width (their box is a height only). */
  private fillsColumn(): boolean {
    const kind = this.address()?.anchor?.kind;
    return kind === "code.lines" || kind === "code.symbol";
  }

  /**
   * The box the block holds: the container's own, or -- for one that does not
   * carry one yet (just inserted, or made before boxes were kept) -- the box
   * the object's adapter says such an object most likely has, so the block
   * takes its place before its snapshot arrives instead of growing into it.
   * In order: the container's size, the resolved box, the adapter's provisional box.
   */
  private fixedBox(): { width: number; height: number } | null {
    if (this.mode === "mirror") return this.mirrorBox();
    if (this.mode !== "coedit") return null;
    // Code lines' height is the server's (resolve's box, kept by address): it comes before what the node holds --
    // a node may hold a height written from a placeholder drawing before the server stated one (probe37c: 120 held
    // over a 84 px block).
    if (this.fillsColumn() && this.resolved?.status !== "forbidden" && this.resolved?.status !== "deleted") {
      const address = this.address();
      const stated = this.resolved?.box ?? (address ? peekObjectBox(address) : null);
      if (stated) return stated;
    }
    const stored = this.storedBox();
    if (stored) return stored;
    // A notice (no access, deleted) is as tall as its words.
    if (this.resolved && (this.resolved.status === "forbidden" || this.resolved.status === "deleted")) return null;
    const address = this.address();
    if (!address) return null;
    // What the server keeps of the object's size (a PDF page's recorded size) is exact; so is what was resolved a moment ago.
    const resolvedBox = this.resolved?.box ?? peekObjectBox(address) ?? null;
    if (resolvedBox) return resolvedBox;
    // the size a picture still being printed says it will have (a chart's `pending`): its blank holds it
    if (this.pendingBox) return this.pendingBox;
    const editor = this.resolved?.editor ?? (String(this.attrs().kind ?? "").split(".")[0] || null);
    try {
      const box = adapterForAddress(address, editor as Parameters<typeof adapterForAddress>[1])?.provisionalBox?.(address) ?? null;
      return box && box.width >= 16 && box.height >= 16 ? box : null;
    } catch {
      return null;
    }
  }

  







  private mirrorBox(): { width: number; height: number } | null {
    if (this.container.sizing === "fill") return null;
    const address = this.address();
    if (!address) return null;
    const key = serializeObjectAddress(address);
    if (mirrorsDrawnAsWords.has(key) || !hasFixedAspect({ address: key, kind: String(this.attrs().kind || "") })) return null;
    // A notice, or a place that cannot be told any more, is as tall as what it says.
    const status = this.resolved?.status;
    if (status === "forbidden" || status === "deleted" || status === "unlocated") return null;
    // the object's box as resolved, else as handed over for this document (the batch at open, a region's own
    // rectangle: primeDocumentBoxes), else the one the node keeps (written by the server for an embed made through
    // the API, an agent or MCP)
    const stated = (status === "ok" ? this.resolved?.box : null) ?? peekObjectBox(address) ?? this.nodeBox() ?? this.pendingBox;
    if (stated) return stated;
    if (this.heldHeight >= 8) return null;
    const editor = this.resolved?.editor ?? (String(this.attrs().kind ?? "").split(".")[0] || null);
    try {
      const box = adapterForAddress(address, editor as Parameters<typeof adapterForAddress>[1])?.provisionalBox?.(address) ?? null;
      return box && box.width >= 16 && box.height >= 16 ? box : null;
    } catch {
      return null;
    }
  }

  /** Lay the box out again (the container's size or the object changed). */
  applySize(): void {
    const lab = hostLabStart("size-apply");
    try {
      this.layOut();
    } finally {
      hostLabEnd("size-apply", lab, this.labDetail);
    }
  }

  private layOut(): void {
    if (this.mountHandle) {
      // A synced block's editor is as tall as its text, in the column's width (it grows as it is typed in).
      this.body.style.aspectRatio = "";
      this.body.removeAttribute("data-mr-box");
      this.dom.style.width = this.container.sizing === "fill" ? "100%" : "";
      // (a database view mounting holds the height its resolution estimated until its rows are in: mountHold)
      putStyle(this.body, "minHeight", this.mountHold > 0 ? `${this.mountHold}px` : "");
      // The stand-in's stated height (the read-only drawing clipped to the estimate before the view mounted) is let
      // go once the view itself is mounted: kept, the estimate stayed the block's height for good and the view drew
      // past it -- 256 px of table under a 208 px block, over the paragraph below (a press on that line found the
      
      if (DATABASE_VIEW_LETS_STATED_HEIGHT_GO && !this.fillsColumn() && this.body.hasAttribute("data-mr-stated-height")) {
        this.body.removeAttribute("data-mr-stated-height");
        this.body.style.height = "";
      }
      return;
    }
    const box = this.fixedBox();
    if (box && !(box.width > 0) && box.height >= 16) {
      // A height only (code lines fill the column): the column's width, the stated height from the first frame --
      // and only that height: a placeholder drawn before the code's own (a taller picture) does not move the block.
      this.body.style.aspectRatio = "";
      this.body.removeAttribute("data-mr-box");
      this.dom.style.width = this.container.sizing === "fill" ? "100%" : "";
      putStyle(this.body, "minHeight", `${Math.round(box.height)}px`);
      // A database view not mounted yet holds its estimated height too: the read-only stand-in drawn first (all its
      // rows, 933 px for a 20-row view) is clipped to it, not the block grown and shrunk back to 535 when the view
      
      const holds = this.fillsColumn() || (this.isDatabaseView() && STATED_HEIGHT_HOLDS_DATABASE_VIEW);
      this.body.toggleAttribute("data-mr-stated-height", holds);
      this.body.style.height = holds ? `${Math.round(box.height)}px` : "";
      return;
    }
    if (this.body.hasAttribute("data-mr-stated-height")) {
      this.body.removeAttribute("data-mr-stated-height");
      this.body.style.height = "";
    }
    if (box && this.mode === "mirror") {
      // The mirror keeps its width (the column, or the one it states); its body takes the object's proportions.
      const width = Number(this.attrs().width) || 0;
      putStyle(this.dom, "width", width > 0 ? `${width}px` : "");
      putStyle(this.body, "aspectRatio", `${box.width} / ${box.height}`);
      putStyle(this.body, "minHeight", "");
      if (!this.body.hasAttribute("data-mr-box")) this.body.setAttribute("data-mr-box", "");
      return;
    }
    if (box) {
      const ratio = box.width / box.height;
      if (this.container.sizing === "fill") {
        this.dom.style.width = "100%";
      } else {
        const available = this.container.availableHeight?.() ?? PAGE_CONTENT_HEIGHT;
        // min(the object, the column, what the available height can hold at this proportion); 44px is the title bar.
        // The block's own padding and border (--mr-object-chrome-x, objectGraph.css) are added to the object's width:
        
        
        const chrome = "var(--mr-object-chrome-x, 0px)";
        this.dom.style.width = `min(100%, calc(${box.width}px + ${chrome}), calc((${available} - 44px) * ${ratio.toFixed(5)} + ${chrome}))`;
      }
      this.body.style.aspectRatio = `${box.width} / ${box.height}`;
      this.body.style.minHeight = "";
      this.body.setAttribute("data-mr-box", "");
      return;
    }
    this.body.style.aspectRatio = "";
    this.body.removeAttribute("data-mr-box");
    const width = Number(this.attrs().width) || 0;
    this.dom.style.width = this.container.sizing === "fill" ? "100%" : width > 0 ? `${width}px` : "";
    // The reserved height holds while nothing is shown yet; once content is
    // in, the content's own height rules (and is written back). A mirror's
    // held height stays under its content (heldHeight).
    const held = this.mode === "mirror" && this.container.sizing !== "fill" && this.heldHeight >= 8 ? this.heldHeight : 0;
    const reserved = Math.max(24, Number(this.attrs().height) || 0, held);
    putStyle(this.body, "minHeight", !this.hasContent ? `${reserved}px` : held ? `${held}px` : "");
  }

  private status(): ObjectStatus | "loading" {
    return this.resolved ? this.resolved.status : "loading";
  }

  /** Draw the title bar again (the title the container keeps may have changed). */
  paintHead(): void {
    if (hostLabDebug().noShell) {
      this.dom.setAttribute("data-status", this.status());
      return;
    }
    const lab = hostLabStart("chrome-render");
    try {
      this.drawHead();
    } finally {
      hostLabEnd("chrome-render", lab, this.labDetail);
    }
  }

  private drawHead(): void {
    const status = this.status();
    const resolved = this.resolved;
    // (before the node has its kind: the address says it -- a range is never labelled a "page" while it loads)
    const anchorKind = this.address()?.anchor?.kind;
    const kind = String(this.attrs().kind || (anchorKind && anchorKind !== "unknown" ? anchorKind : "") || "page");
    const iconKey = status === "forbidden" ? "lock" : status === "deleted" ? "missing" : resolved?.icon || kind;
    // the object's name: what resolving it said (an object that cannot be told any more still has one),
    // what the container already knows, or its file and page ("heat-engines · page 2")
    const known = objectName(resolved, String(this.attrs().title || ""), this.placeName(resolved));
    const title =
      status === "forbidden"
        ? this.runtime.translate("mrnoteWorkspace.object.forbidden")
        : status === "deleted"
          ? this.runtime.translate("mrnoteWorkspace.object.deleted")
          : // (while it loads: its kind -- "Range", "Chart" -- never the words "Loading...": the skeleton says it loads,
            
            known || knownTitle(String(this.attrs().address || "")) || (status === "loading" ? kindLabel(this.runtime, kind) : this.runtime.translate("mrnoteWorkspace.object.untitled"));
    // Only what changed is written: the title bar is drawn again on every answer (and on every lock / editability
    // change), and a write of the same value still dirties the page's style and layout -- the icon's drawing was
    
    setIfChanged(this.dom, "data-status", status);
    setIfChanged(this.dom, "data-tone", objectIconTone(iconKey));
    if (this.iconKey !== iconKey) {
      this.iconHost.innerHTML = objectIconSvg(iconKey);
      this.iconKey = iconKey;
    }
    const page = (resolved?.status === "ok" || resolved?.status === "offline") && resolved.pageTitle && !title.includes(resolved.pageTitle) ? resolved.pageTitle : "";
    textIfChanged(this.titleButton, page ? `${title} · ${page}` : title);
    const gone = status === "forbidden" || status === "deleted";
    if (this.titleButton.disabled !== gone) this.titleButton.disabled = gone;
    const openOriginal = this.runtime.translate("mrnoteWorkspace.object.openOriginal");
    if (this.titleButton.title !== openOriginal) this.titleButton.title = openOriginal;
    const locked = this.locked;
    // The label's state (CONTRACTS 11.6b item 3): edited here, edited beside on a double-click, or read-only.
    const state = this.inlineKind() ? (this.mountEditableNow() ? "editable" : "readOnly") : locked || !this.container.editable() ? "readOnly" : "doubleClick";
    textIfChanged(this.badge, this.runtime.translate(`mrnoteWorkspace.object.state_${state}`));
    setIfChanged(this.badge, "data-mr-state", state);
    if (this.dom.hasAttribute("data-mr-locked") !== locked) this.dom.toggleAttribute("data-mr-locked", locked);
    if (this.openButton) {
      textIfChanged(this.openButton, openOriginal);
      if (this.openButton.disabled !== gone) this.openButton.disabled = gone;
    }
    // (loading says nothing in words: the neutral skeleton in the block's box is the loading state)
    const quiet = status === "ok" || status === "loading";
    textIfChanged(this.state, quiet ? "" : statusText(this.runtime, status, resolved?.kind || kind));
    if (this.state.hidden !== quiet) this.state.hidden = quiet;
    const menu = this.runtime.translate("mrnoteWorkspace.object.menu");
    setIfChanged(this.menuButton, "aria-label", menu);
    if (this.menuButton.title !== menu) this.menuButton.title = menu;
    setIfChanged(
      this.dom,
      "aria-label",
      status === "forbidden" || status === "deleted"
        ? `${modeLabel(this.runtime, this.mode)}: ${title}`
        : this.runtime.translate(page ? "mrnoteWorkspace.object.ariaFrom" : "mrnoteWorkspace.object.aria", {
            mode: modeLabel(this.runtime, this.mode),
            title: `${kindLabel(this.runtime, resolved?.kind ?? kind)} ${title}`,
            page,
          }),
    );
  }

  /** The icon drawn in the title bar now (its drawing is put in only when it changes). */
  private iconKey = "";

  /** A PDF place's file and page, when the object has no name of its own ("" otherwise). */
  private placeName(resolved: ResolvedObject | null): string {
    if (!resolved || resolved.status === "forbidden" || resolved.status === "deleted" || !resolved.pageTitle) return "";
    const anchor = this.address()?.anchor;
    if (anchor && (anchor.kind === "pdf.page" || anchor.kind === "pdf.region" || anchor.kind === "pdf.annotation")) {
      return this.runtime.translate("mrnoteWorkspace.pdf.objectPage", { title: resolved.pageTitle, page: anchor.page });
    }
    return "";
  }

  /** The cached snapshot first: an open (or an offline open) shows content at once. */
  private paintCached(): void {
    // What this reader's own session last drew for the object (never the
    // document: see cache()). An open within the session shows content at once.
    const address = this.address();
    const key = address ? serializeObjectAddress(address) : "";
    const cached = key ? sessionSnapshots.get(key) ?? null : null;
    // A picture this browser kept of the object comes first: the session's own copy of a large picture (a PDF page)
    // is only its words (cacheableSnapshot keeps a data URL under MR_SNAPSHOT_CACHE_MAX), and drawn first it was
    // replaced by the picture a moment later -- two looks (probe56, a PDF page inserted again: words, then the page).
    if (key && cached?.type !== "image" && !this.mountsInline() && peekObjectPicture(key) && this.paintKeptPicture(key)) {
      return;
    }
    if (cached) {
      this.disposeBody?.();
      this.disposeBody = renderSnapshot(this.body, cached);
      this.hasContent = true;
      this.showsCachedWords = cached.type === "text";
      this.body.removeAttribute("data-skeleton");
      this.applySize();
      this.watchContent();
    } else if (!this.paintKeptPicture(key)) {
      this.body.setAttribute("data-skeleton", "");
      this.body.setAttribute("aria-busy", "true");
      // (the pictures still being read: the block takes its picture when they are, if nothing else came first)
      if (key && !objectPicturesReady()) {
        void whenObjectPicturesLoaded().then(() => {
          if (!this.destroyed && !this.hasContent && !this.mountHandle && this.address() && serializeObjectAddress(this.address()!) === key) this.paintKeptPicture(key);
        });
      }
    }
  }

  /**
   * The picture this browser last drew of the object, in the block's box from the first frame (./picture-store):
   * shown until the object's own drawing comes, which replaces it in place -- at once when it is the same picture.
   * The skeleton stays over it until the picture has decoded (one frame or two), never an empty box.
   */
  private paintKeptPicture(key: string): boolean {
    if (!key || this.mountsInline()) return false;
    const kept = peekObjectPicture(key);
    if (!kept) return false;
    this.disposeBody?.();
    this.disposeBody = renderSnapshot(this.body, { type: "image", src: kept.src, alt: kept.alt, plain: kept.alt, version: kept.version || null, intrinsic: { width: kept.width, height: kept.height } });
    this.hasContent = true;
    this.showsCachedWords = false;
    this.body.setAttribute("data-mr-kept-picture", kept.version);
    this.shownVersion = kept.version;
    this.shownSize = `${Math.round(kept.width)}x${Math.round(kept.height)}`;
    const picture = this.body.querySelector("img");
    if (picture) picture.decoding = "sync";
    this.body.removeAttribute("data-skeleton");
    // A data: picture is in the first frame where the engine loads it at once (Chromium); one that is not there yet
    // when the frame is about to be painted (WebKit loads it a moment later) has the skeleton over it until it is --
    // asked just before the paint, so a picture that is there never has the skeleton laid over it for a frame
    // (probe51 on 868a12708f5: one frame of "picture + skeleton" on reopen).
    if (picture && !(picture.complete && picture.naturalWidth > 0)) {
      const view = this.dom.ownerDocument.defaultView;
      const check = () => {
        if (this.destroyed || !picture.isConnected || (picture.complete && picture.naturalWidth > 0)) return;
        const done = () => {
          picture.removeEventListener("load", done);
          picture.removeEventListener("error", done);
          if (!this.destroyed && picture.isConnected) this.body.removeAttribute("data-skeleton");
        };
        this.body.setAttribute("data-skeleton", "");
        picture.addEventListener("load", done);
        picture.addEventListener("error", done);
      };
      if (view?.requestAnimationFrame) view.requestAnimationFrame(check);
      else check();
    }
    this.body.removeAttribute("aria-busy");
    this.applySize();
    this.watchContent();
    return true;
  }

  /** The source of the picture the body shows now ("" when it shows none). */
  private shownPictureSrc(): string {
    const first = this.body.firstElementChild;
    return first instanceof HTMLImageElement && first.classList.contains("mr-snapshot__image") ? first.getAttribute("src") ?? "" : "";
  }

  /**
   * An object drawn as a picture: a workbook range, a name, a table, a row, a chart (CONTRACTS 11.6 as amended: the
   * workbook's own print of it). Its values as a table, or its name as words, are never drawn in the picture's place.
   */
  private expectsPicture(): boolean {
    const kind = this.address()?.anchor?.kind ?? "";
    return kind.startsWith("spreadsheet.") && !this.mountsInline();
  }

  /** A picture kind that has nothing to show yet keeps its skeleton, and says it failed if no picture comes in time. */
  private pictureWait: ReturnType<typeof setTimeout> | null = null;
  private waitForPicture(): void {
    if (!this.hasContent) {
      this.body.setAttribute("data-skeleton", "");
      this.body.setAttribute("aria-busy", "true");
    }
    if (this.pictureWait) return;
    this.pictureWait = setTimeout(() => {
      this.pictureWait = null;
      if (this.destroyed || this.mountHandle || (this.hasContent && this.bodyIsDrawn())) return;
      this.refuse({ reason: "error", text: "" }, true, "timeout");
    }, PICTURE_WAIT_MS);
  }

  private stopWaitingForPicture(): void {
    if (this.pictureWait) clearTimeout(this.pictureWait);
    this.pictureWait = null;
  }

  private failedNotice: HTMLElement | null = null;
  /** The object's editor asked for the drawing shown (null: none yet, or the server's stand-in only). */
  private askedAdapter: ReturnType<typeof adapterForAddress> = null;
  /** The first answer has been weighed against the picture kept from last time (run). */
  private keptChecked = false;
  /** The version of the picture the body shows ("" when unknown): the same version is never drawn again. */
  private shownVersion = "";
  /** The CSS size of the picture the body shows ("" when none). */
  private shownSize = "";
  /** The size a picture being printed said it will have (held only when the block has no box of its own). */
  private pendingBox: { width: number; height: number } | null = null;
  private heldRefusal: SnapshotRefusal | null = null;

  /**
   * A snapshot that cannot be drawn (snapshotRefusal), or a picture that did not come in time: counted, and said.
   * A block that shows a drawing keeps it and says in its label that it could not be brought up to date; a block
   * with nothing to show says why in its body, with a retry -- never an empty box. A stand-in's refusal while the
   * object's own drawing is still on its way only waits for it.
   */
  private refuse(refusal: SnapshotRefusal, own: boolean, why: SnapshotRefusal["reason"] | "timeout" = refusal.reason): void {
    reportEmbedSnapshotRefused({ kind: String(this.attrs().kind || this.address()?.anchor?.kind || ""), editor: String(this.resolved?.editor ?? ""), reason: why, text: refusal.text, own });
    if (!own && this.pendingDraws > 0) {
      // (said if the object's own drawing brings nothing either)
      this.heldRefusal = refusal;
      return;
    }
    this.heldRefusal = null;
    // (a reason that is a code -- "chart_picture_failed" -- is not words for the reader: the plain failure is said)
    const reason = /^[a-z][a-z0-9_.]*$/u.test(refusal.text) ? "" : refusal.text;
    const said = reason ? this.runtime.translate("mrnoteWorkspace.object.drawFailedReason", { reason }) : this.runtime.translate("mrnoteWorkspace.object.drawFailed");
    if (this.hasContent && this.bodyIsDrawn() && !this.failedNotice?.isConnected) {
      this.state.textContent = said;
      this.state.hidden = false;
      this.dom.setAttribute("data-status", "draw-failed");
      return;
    }
    this.stopWaitingForPicture();
    this.disposeBody?.();
    this.disposeBody = null;
    this.hideNoPreview();
    const doc = this.dom.ownerDocument;
    const notice = el(doc, "div", "mr-object__notice mr-object__notice--failed");
    notice.setAttribute("role", "alert");
    notice.setAttribute("data-mr-draw-failed", refusal.reason);
    if (refusal.text) notice.setAttribute("data-mr-reason", refusal.text.slice(0, 80));
    const icon = el(doc, "span", "mr-object__notice-icon");
    icon.innerHTML = objectIconSvg(this.resolved?.icon || String(this.attrs().kind || "page"));
    const text = el(doc, "span", "mr-object__notice-text");
    text.textContent = said;
    const retry = el(doc, "button", "mr-object__notice-retry");
    retry.type = "button";
    retry.setAttribute("data-mr-action", "retry-draw");
    retry.textContent = this.runtime.translate("mrnoteWorkspace.object.retry");
    // (the block's own press and double-click are not this button's)
    retry.addEventListener("mousedown", (event) => event.stopPropagation());
    retry.addEventListener("dblclick", (event) => event.stopPropagation());
    retry.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.retryDraw();
    });
    notice.append(icon, text, retry);
    this.body.replaceChildren(notice);
    this.failedNotice = notice;
    this.hasContent = false;
    this.body.removeAttribute("data-skeleton");
    this.body.removeAttribute("aria-busy");
    this.body.setAttribute("data-mr-snapshot", "failed");
    this.state.textContent = "";
    this.state.hidden = true;
    this.dom.setAttribute("data-status", "draw-failed");
    this.applySize();
  }

  /** The failure's retry: the object is read and drawn again, the skeleton in its box meanwhile. */
  private retryDraw(): void {
    this.failedNotice?.remove();
    this.failedNotice = null;
    this.body.removeAttribute("data-mr-snapshot");
    this.dom.setAttribute("data-status", this.status());
    this.body.setAttribute("data-skeleton", "");
    this.body.setAttribute("aria-busy", "true");
    this.load(true);
  }

  private paintNotice(status: "deleted" | "forbidden"): void {
    this.disposeBody?.();
    this.disposeBody = null;
    const doc = this.dom.ownerDocument;
    const notice = el(doc, "div", "mr-object__notice");
    const icon = el(doc, "span", "mr-object__notice-icon");
    icon.innerHTML = objectIconSvg(status === "forbidden" ? "lock" : "missing");
    const text = el(doc, "span");
    // An AI window refused in a document the reader can read: its owner took back this document's use of it (the window's
    
    const revokedWindow = status === "forbidden" && this.address()?.anchor?.kind === "window.instance";
    text.textContent = this.runtime.translate(revokedWindow ? "mrnoteWorkspace.windowEmbed.revokedBody" : status === "forbidden" ? "mrnoteWorkspace.object.forbiddenBody" : "mrnoteWorkspace.object.deletedBody");
    notice.append(icon, text);
    this.body.replaceChildren(notice);
    this.body.removeAttribute("data-skeleton");
    this.body.removeAttribute("aria-busy");
    this.body.removeAttribute("data-mr-snapshot");
    // The body keeps its reserved height: the page below does not move.
    this.hasContent = false;
    this.applySize();
  }

  /** Read the object again (fresh: past the resolution cache). */
  load(fresh: boolean): void {
    const address = this.address();
    if (!address || this.destroyed) return;
    this.started = true;
    if (this.adoptedAtOnce) {
      // taken over when made (adoptAtOnce): nothing to ask, unless the object changed meanwhile
      this.adoptedAtOnce = false;
      if (!this.again) return;
    }
    if (!this.adoptChecked) {
      this.adoptChecked = true;
      // the block made before this one (the same identity, taken out a moment ago) still at work: its work is
      // waited for and taken over, not done twice
      const identity = this.container.identity?.() ?? "";
      const held = identity ? parkedBoxes.get(identity) : undefined;
      if (held && ADOPT_THE_DRAWN_WHILE_BUSY && held.box.busy() && (held.box.hasContent || held.box.mountHandle)) {
        // it shows the object: taken over now (what it was doing is done again here, the drawing kept meanwhile)
        if (this.adoptParked(address)) {
          queueMicrotask(() => { if (!this.destroyed) this.load(true); });
          return;
        }
      }
      if (held?.box.busy()) {
        // (kept parked until then, not torn down at PARK_MS meanwhile: gate56 on eaf1, a cold range's first snapshot
        // took 2.7 s, its block was made again when its box came, the parked one went at 1.5 s and the new block
        // asked the resolution and the snapshot again)
        held.box.keepParkedWhileRunning(identity);
        // waited for at most PARKED_RUN_MS: a wait that never ends is a block showing its words for good
        void Promise.race([held.box.settled(), new Promise<void>((done) => setTimeout(done, PARKED_RUN_MS))]).then(() => {
          if (!this.destroyed && !this.adoptParked(address)) this.load(fresh);
        });
        return;
      }
      if (this.adoptParked(address)) return;
    }
    this.unsubscribe ??= subscribeObjectChanges(address, (change) => {
      // A burst of changes (typing in the source) is one refresh.
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = null;
        if (this.visible) this.load(true);
        else this.again = true;
      }, change.reason === "status" ? 0 : 180);
    });
    if (this.loading) {
      this.again = true;
      return;
    }
    this.loading = true;
    this.running = this.run(address, fresh || this.again).finally(() => {
      this.running = null;
      this.loading = false;
      if (this.again && !this.destroyed && this.visible) {
        this.again = false;
        this.load(true);
      }
    });
    this.again = false;
  }

  private async run(address: ObjectAddress, fresh: boolean): Promise<void> {
    // Nothing in the body yet: if nothing comes (the object's editor never answers -- seen on the shared stack:
    // a sheet range whose snapshot was still pending after 20 s, the body an empty skeleton), the body says so.
    if (!this.hasContent && this.drawnTimers.length === 0) this.watchDrawn();
    const resolved = await resolveObject(address, { fresh });
    if (this.destroyed) return;
    const labApply = hostLabStart("resolved-apply");
    this.resolved = resolved;
    this.paintHead();
    // (the exact box a mirror holds may have come with the answer)
    if (this.mode === "mirror") this.applySize();
    // A database view mounted before its estimate came: held now, while it is still not drawn (the hold started at
    // its mount found no box and held nothing; the block stood at its stand-in's height until the rows came).
    if (HOLD_WHEN_THE_BOX_COMES_LATE && this.mountHandle && this.mountHost && !this.mountHold && this.isDatabaseView() && resolved.box
        && !this.mountHost.querySelector('[data-lab-db]:not([data-testid="db-loading"])')) {
      this.holdWhileMounting(this.mountHost);
      this.applySize();
    }
    hostLabEnd("resolved-apply", labApply, this.labDetail);
    if (resolved.status === "forbidden" || resolved.status === "deleted") {
      this.paintNotice(resolved.status);
      // Nothing an older build kept of the object stays in a page whose reader may not see it.
      const kept = this.attrs();
      // (an older build's title or snapshot on the node: not written away on open -- the server strips it from what
      
      if (WRITE_SIZES_ON_OPEN && (kept.title || kept.snapshot)) this.container.writeCache({ title: "", snapshot: "" });
      return;
    }
    if (resolved.status === "offline" && this.resolveRetries < RETRY_AFTER_MS.length && !this.resolveRetry) {
      // The server did not answer in time: asked again, a few times.
      this.resolveRetry = setTimeout(() => {
        this.resolveRetry = null;
        if (!this.destroyed && this.visible) this.load(true);
      }, RETRY_AFTER_MS[this.resolveRetries++]);
    } else if (resolved.status !== "offline") this.resolveRetries = 0;
    if (resolved.status === "offline") {
      // The last content stays; the chip says it is not synced (and it catches up when the server answers).
      if (!this.hasContent) this.paintCached();
      this.body.removeAttribute("aria-busy");
      return;
    }
    // (the lab switch "no-adapter": the object's editor is never asked, nor the server -- host-lab-debug.ts)
    if (hostLabDebug().noAdapter) {
      for (const timer of this.drawnTimers) clearTimeout(timer);
      this.drawnTimers = [];
      return;
    }
    const adapter = adapterForAddress(address, this.editorOf(resolved));
    this.askedAdapter = adapter;
    if (!adapter) {
      // No editor has said how to draw this yet: the server's rendering stands in (the block is drawn again when one registers).
      void this.standIn(address, Math.max(240, this.bodyWidth() || 600), resolved, ++this.drawTurn);
      return;
    }
    // The document's content styles stop here for another editor's object
    // (CONTRACTS §2 v1.3; the build's postcss-mount-boundary guards the
    // document's rules on this attribute). A document's own block keeps them.
    const drawnBy = this.editorOf(resolved);
    if (drawnBy && drawnBy !== "document" && drawnBy !== "page") this.body.setAttribute(MOUNT_BOUNDARY_ATTR, drawnBy);
    else this.body.removeAttribute(MOUNT_BOUNDARY_ATTR);
    if (this.mountsInline() && adapter.mountEditable) {
      const key = serializeObjectAddress(address);
      if (this.mountHandle && this.mountedFor === key) {
        this.mountHandle.update?.({ editable: this.mountEditableNow(), locked: this.locked, theme: this.runtime.theme() });
      } else {
        this.unmount();
        this.disposeBody?.();
        this.disposeBody = null;
        const host = el(this.dom.ownerDocument, "div", "mr-object__editor");
        this.mountHost = host;
        this.noPreview = null;
        this.body.replaceChildren(host);
        const contextElement = this.container.contextElement();
        try {
          this.mountHandle = await adapter.mountEditable(address, host, {
            editable: this.mountEditableNow(),
            locked: this.locked,
            theme: this.runtime.theme(),
            hostAddress: this.runtime.hostAddress(contextElement),
            // The same page-level context for every mounted editor (read when the adapter renders).
            withPageContext: (children) => {
              const page = this.runtime.pageContext?.(this.container.contextElement());
              return page ? withObjectMountContext(page, { notebookId: address.notebookId }, children) : children;
            },
            pageWorkspaceId: this.runtime.pageContext?.(contextElement)?.workspaceId ?? null,
            onStatus: (status, detail) => {
              if (this.destroyed) return;
              // a save state (either form): a failed save is said in the block (never hidden); the others are the editor's own
              const save = saveStatusOf(status, detail);
              const failed = save?.save === "failed";
              if (save && !failed) {
                if (this.dom.getAttribute("data-status") === "save-failed") {
                  this.state.textContent = "";
                  this.state.hidden = true;
                  this.dom.setAttribute("data-status", "ok");
                }
                return;
              }
              const text = failed
                ? save.reason || this.runtime.translate("mrnoteWorkspace.sidePanel.saveFailed")
                : status === "offline" ? statusText(this.runtime, "offline") : status === "syncing" ? this.runtime.translate("mrnoteWorkspace.object.syncing") : "";
              this.state.textContent = text;
              this.state.hidden = !text;
              this.dom.setAttribute("data-status", failed ? "save-failed" : status === "offline" ? "offline" : "ok");
            },
          });
        } catch {
          this.mountHandle = null;
        }
        if (this.destroyed) {
          this.unmount();
          return;
        }
        if (this.mountHandle) {
          this.mountedFor = key;
          this.releaseCaret?.();
          this.releaseCaret = this.container.holdMounted?.(this.body) ?? null;
          this.followEditable();
          // A database view brings its own header (name, views, tools): no title bar or frame of the host's. So does a
          // meeting (its own header: title, controls; CONTRACTS 15.3.1).
          this.dom.toggleAttribute("data-mr-bare", this.isDatabaseView() || this.isMeetingPage());
          this.hasContent = true;
          this.body.removeAttribute("data-skeleton");
          this.body.removeAttribute("aria-busy");
          this.body.setAttribute("data-mr-snapshot", "editor");
          this.holdWhileMounting(host);
          this.applySize();
        }
      }
      if (this.mountHandle) {
        // The export and the offline open still need a stand-in: kept for this session.
        void adapter
          .snapshot(address, { width: Math.max(240, this.bodyWidth() || 600), theme: "light" })
          .then((snapshot) => this.cache(presentableSnapshot(snapshot, labelOf(resolved, this.runtime, String(this.attrs().title || ""))), resolved))
          .catch(() => undefined);
        return;
      }
    } else if (this.mountHandle) this.unmount();
    // The picture kept from last time is of the object's version now (its own version is "<page version>:<fingerprint>"
    
    // a page opened again asked twice and swapped the same picture's bytes twice). Only on the open; a change asks.
    if (!this.keptChecked) {
      this.keptChecked = true;
      const kept = this.body.getAttribute("data-mr-kept-picture");
      const version = String(resolved.version ?? "");
      if (kept && version && (kept === version || kept.startsWith(`${version}:`)) && this.shownPictureSrc()) {
        this.body.removeAttribute("data-mr-kept-picture");
        this.stopWaitingForPicture();
        this.ownDrawn = ++this.drawTurn;
        return;
      }
    }
    const width = Math.max(240, this.bodyWidth() || 600);
    const turn = ++this.drawTurn;
    // The object's own editor draws it. It is given the grace period; past that -- or when it refuses -- the host
    // draws what the server can show of the object (words, a table, a PDF page's picture), and the editor's own
    // drawing takes its place whenever it does come: the block keeps its box, nothing is mounted again.
    this.pendingDraws += 1;
    const own = Promise.resolve()
      .then(() => {
        const lab = hostLabStart("adapter-ask");
        try {
          return sharedSnapshot(address, width, this.runtime.theme(), this.pixelRatio(), () => adapter.snapshot(address, { width, theme: this.runtime.theme(), pixelRatio: this.pixelRatio() }));
        } finally {
          hostLabEnd("adapter-ask", lab, this.labDetail);
        }
      })
      // (Never an editor's own record line as the body: display-text.ts.)
      .then(
        (snapshot) => ({ snapshot: presentableSnapshot(snapshot, labelOf(resolved, this.runtime, String(this.attrs().title || ""))) as ObjectSnapshot | null }),
        // an editor that says why it cannot draw the object (a chart's ChartPictureError: its `reason`) is a failure
        // said in the block; any other refusal lets the server's drawing stand in
        (error: unknown) => ({ snapshot: failureOf(error) }),
      )
      .finally(() => {
        this.pendingDraws -= 1;
      });
    const first = await Promise.race([own, new Promise<"late">((resolve) => setTimeout(() => resolve("late"), OBJECT_GRACE_MS))]);
    if (this.destroyed || this.mountHandle || turn !== this.drawTurn) return;
    if (first !== "late" && first.snapshot) {
      this.draw(first.snapshot, resolved, true);
      return;
    }
    // The server stands in only for a block that shows nothing yet: a block redrawn after a change keeps what it
    // shows until its own editor's drawing comes (asking the server as well drew the same picture twice, in a
    
    // A picture kind's own drawing IS the server's picture (the workbook's adapter asks /objects/snapshot, which waits
    
    // waited for, never asked a second time beside it -- the stand-in printed the same picture again at another
    // density, and its answer came no sooner. The stand-in is asked only if the adapter brings nothing.
    const pictureLate = first === "late" && this.expectsPicture();
    if (!pictureLate && (!this.hasContent || first !== "late")) void this.standIn(address, width, resolved, turn);
    if (first === "late") {
      // (the drawing that comes late is this block's work still under way: a successor waits for it -- settled)
      const lateWork = (this.lateDraw = own.then(() => undefined, () => undefined).finally(() => {
        if (this.lateDraw === lateWork) this.lateDraw = null;
      }));
      void own.then((late) => {
        if (this.destroyed || this.mountHandle || turn !== this.drawTurn) return;
        if (late.snapshot) this.draw(late.snapshot, resolved, true);
        else if (this.heldRefusal && !this.hasContent) this.refuse(this.heldRefusal, true);
        else if (pictureLate && !this.hasContent) void this.standIn(address, width, resolved, turn);
      });
    }
  }

  /** The picture last decoded for drawing (draw puts it in at once). */
  private decodedSrc = "";

  private decodeThen(snapshot: Extract<ObjectSnapshot, { type: "image" }>, resolved: ResolvedObject, own: boolean): void {
    const turn = this.drawTurn;
    const doc = this.dom.ownerDocument;
    const image = doc.createElement("img");
    image.src = snapshot.src;
    const go = () => {
      if (this.destroyed || this.mountHandle || turn !== this.drawTurn) return;
      // (an own drawing that came while a stand-in decoded wins: it set ownDrawn)
      if (!own && this.ownDrawn === turn) return;
      this.decodedSrc = snapshot.src;
      this.draw(snapshot, resolved, own);
    };
    const decoding = typeof image.decode === "function" ? image.decode() : Promise.resolve();
    // (a successor made meanwhile waits for this too: settled -- WebKit gate56 on 01f5, a cold PDF page's block made
    // again when its box came took over a parked block whose picture was still decoding, found nothing drawn, and
    // asked the snapshot a second time, 4 ms after the first was answered)
    const done = Promise.race([decoding, new Promise((resolve) => setTimeout(resolve, 2500))]).then(go, go);
    const mine = (this.decoding = done.finally(() => {
      if (this.decoding === mine) this.decoding = null;
    }));
  }

  /** This browser's copy of the object's picture, for the next open (./picture-store). */
  private keepPicture(snapshot: Extract<ObjectSnapshot, { type: "image" }>): void {
    const address = this.address();
    if (!address || !/^data:image\//iu.test(snapshot.src)) return;
    keepObjectPicture(serializeObjectAddress(address), {
      src: snapshot.src,
      width: Math.round(snapshot.intrinsic.width),
      height: Math.round(snapshot.intrinsic.height),
      alt: snapshot.alt ?? "",
      version: String(snapshot.version ?? this.resolved?.version ?? ""),
    });
  }

  /** Counts the block's drawings: an answer that belongs to an older one is dropped. */
  private drawTurn = 0;
  




  private pendingDraws = 0;
  private resolveRetries = 0;
  private resolveRetry: ReturnType<typeof setTimeout> | null = null;

  /** What the server can show of the object, while (or instead of) its own editor's drawing. */
  private async standIn(address: ObjectAddress, width: number, resolved: ResolvedObject, turn: number): Promise<void> {
    let snapshot: ObjectSnapshot | null = null;
    try {
      snapshot = await Promise.race([
        // (no density of its own: the object's adapter asks for its pictures at the screen's density itself, and the
        // server keeps one picture per density -- a second density drew every picture twice)
        serverSnapshot(address, width),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), RESOLVE_DEADLINE_MS)),
      ]);
    } catch {
      snapshot = null;
    }
    if (this.destroyed || this.mountHandle || turn !== this.drawTurn) return;
    // The editor's own drawing arrived first: it stays.
    if (this.ownDrawn === turn) return;
    if (snapshot) this.draw(presentableSnapshot(snapshot, labelOf(resolved, this.runtime, String(this.attrs().title || ""))), resolved, false);
    else if (!this.hasContent) {
      // (a picture kind: its skeleton waits for the picture, and says it failed if none comes)
      if (this.expectsPicture()) this.waitForPicture();
      else this.showNoPreview();
    }
  }

  private ownDrawn = 0;

  /** Put a snapshot in the body. `own`: the object's editor made it (it sets the block's box and is kept for the session); a stand-in changes neither. */
  private draw(snapshot: ObjectSnapshot, resolved: ResolvedObject, own: boolean): void {
    const lab = hostLabStart("draw");
    try {
      this.putDrawing(snapshot, resolved, own);
    } finally {
      hostLabEnd("draw", lab, this.labDetail);
    }
  }

  private putDrawing(snapshot: ObjectSnapshot, resolved: ResolvedObject, own: boolean): void {
    if (this.expectsPicture() && snapshot.type === "text" && !String(snapshot.text ?? "").trim() && snapshot.version !== "deleted") {
      
      // the box it says it will have -- unless the block already holds one -- and the block asks again. Never words.
      const width = Math.round(Number(snapshot.intrinsic?.width) || 0);
      const height = Math.round(Number(snapshot.intrinsic?.height) || 0);
      if (!this.pendingBox && width >= 16 && height >= 16 && !this.fixedBox()) {
        this.pendingBox = { width, height };
        this.applySize();
      }
      this.waitForPicture();
      return;
    }
    const refusal = snapshotRefusal(snapshot, resolved.editor);
    if (refusal) {
      this.refuse(refusal, own);
      return;
    }
    if (this.expectsPicture()) {
      if (snapshot.type === "text" || snapshot.type === "table" || snapshot.type === "html") {
        // The values while the picture is printed (or the name of a chart): the picture shown stays, or the skeleton.
        this.waitForPicture();
        return;
      }
      this.stopWaitingForPicture();
    }
    if (snapshot.type === "image") {
      const sameVersion = !!snapshot.version && snapshot.version === this.shownVersion && !!this.shownPictureSrc();
      // A workbook picture's version is "<page version>:<fingerprint>": two pictures of the same page version and the
      // same size are the same picture drawn twice (another density served, the range read through its followed
      // name) -- probe51 on 65c13116b84, "away": three swaps of one look; an older page version than the one shown is
      // the last picture kept while the new one prints ("stale") -- neither replaces what is shown.
      const shownPage = pageVersionOf(this.shownVersion);
      const nextPage = pageVersionOf(String(snapshot.version ?? ""));
      const samePicture = shownPage !== null && nextPage !== null && !!this.shownPictureSrc() &&
        (nextPage < shownPage || (nextPage === shownPage && this.shownSize === `${Math.round(snapshot.intrinsic.width)}x${Math.round(snapshot.intrinsic.height)}`));
      if ((this.shownPictureSrc() === snapshot.src || sameVersion || samePicture) && !this.failedNotice) {
        // The same picture as shown (the one kept from last time, still the object's): nothing is drawn again.
        if (own) this.ownDrawn = this.drawTurn;
        if (own && this.mode === "mirror") this.noteMirrorDrawing(snapshot);
        this.body.removeAttribute("data-mr-kept-picture");
        this.body.toggleAttribute("data-mr-stand-in", !own);
        if (this.dom.getAttribute("data-status") === "draw-failed") this.paintHead();
        if (own) {
          this.cache(snapshot, resolved);
          this.noteBox(snapshot);
        }
        this.keepPicture(snapshot);
        return;
      }
      if (this.decodedSrc !== snapshot.src) {
        // Decoded before it goes in: what is shown stays until the new picture can be painted at once -- no blank
        // frame between them, no change of size (the block's box is held: applySize).
        this.decodeThen(snapshot, resolved, own);
        return;
      }
    }
    if (own) this.ownDrawn = this.drawTurn;
    if (own && this.mode === "mirror") this.noteMirrorDrawing(snapshot);
    // the height the block has now (its loading state's, or the drawing before): kept until a new picture has loaded
    const heightBefore = this.laidOut?.height ?? hostLabRead("height-before", () => this.body.getBoundingClientRect().height, this.labDetail);
    this.unmount();
    this.disposeBody?.();
    this.hideNoPreview();
    try {
      this.disposeBody = renderSnapshot(this.body, snapshot);
    } catch {
      // The snapshot's own drawing failed (an adapter's element could not be mounted): said, not left empty.
      this.disposeBody = null;
      this.showNoPreview();
      return;
    }
    this.hasContent = true;
    this.showsCachedWords = false;
    this.failedNotice = null;
    this.body.removeAttribute("data-skeleton");
    this.body.removeAttribute("aria-busy");
    this.body.removeAttribute("data-mr-kept-picture");
    if (this.dom.getAttribute("data-status") === "draw-failed") this.paintHead();
    this.body.toggleAttribute("data-mr-stand-in", !own);
    this.shownVersion = snapshot.type === "image" ? String(snapshot.version ?? "") : "";
    this.shownSize = snapshot.type === "image" ? `${Math.round(snapshot.intrinsic.width)}x${Math.round(snapshot.intrinsic.height)}` : "";
    if (snapshot.type === "image") {
      const picture = this.body.querySelector("img");
      if (picture) picture.decoding = "sync";
      this.keepPicture(snapshot);
    }
    this.drawnAt = snapshot.type === "element" || snapshot.type === "html" ? snapshot.intrinsic.width : 0;
    this.applySize();
    this.holdUntilPictureLoads(heightBefore);
    this.judgeWhenPictureLoads();
    this.fitDrawing();
    this.watchContent();
    if (own) {
      this.cache(snapshot, resolved);
      this.noteBox(snapshot);
    }
    this.watchDrawn();
  }

  




  private holdUntilPictureLoads(height: number): void {
    if (!(height >= 8) || this.body.hasAttribute("data-mr-box")) return;
    const picture = this.body.querySelector("img");
    if (!picture || (picture.complete && picture.naturalWidth > 0)) return;
    putStyle(this.body, "minHeight", `${Math.round(height)}px`);
    const done = () => {
      picture.removeEventListener("load", done);
      picture.removeEventListener("error", done);
      if (!this.destroyed && picture.isConnected) this.applySize();
    };
    picture.addEventListener("load", done);
    picture.addEventListener("error", done);
  }

  




  private judgeWhenPictureLoads(): void {
    const picture = this.body.querySelector("img");
    if (!picture || (picture.complete && picture.naturalWidth > 0)) return;
    const loaded = () => {
      picture.removeEventListener("load", loaded);
      if (!this.destroyed && picture.isConnected && this.noPreview && this.bodyIsDrawn()) this.hideNoPreview();
    };
    picture.addEventListener("load", loaded);
  }

  /** The width the object's editor drew its presentation at (an element or markup it painted itself); 0: none. */
  private drawnAt = 0;

  /**
   * What the object's own editor painted is placed as it is and scaled, in proportion, to the box (CONTRACTS
   * §11.6 rule 3 and its change order: the same rendering as the source, never redrawn by the host): drawn at
   * the object's own width, shrunk when the box is narrower. A picture already fills its box.
   */
  private fitDrawing(): void {
    const drawing = this.body.firstElementChild;
    if (!(drawing instanceof HTMLElement) || drawing === this.noPreview) return;
    if (!(this.drawnAt >= 16)) {
      if (drawing.hasAttribute("data-mr-fitted")) {
        drawing.removeAttribute("data-mr-fitted");
        drawing.style.width = drawing.style.transform = drawing.style.transformOrigin = "";
      }
      return;
    }
    const room = this.bodyWidth("fit-width");
    if (!(room > 0)) return;
    const scale = Math.min(1, room / this.drawnAt);
    drawing.setAttribute("data-mr-fitted", "");
    drawing.style.width = `${this.drawnAt}px`;
    drawing.style.transformOrigin = "0 0";
    drawing.style.transform = scale < 0.999 ? `scale(${scale.toFixed(4)})` : "";
  }

  /** Which embed a lab measure was (host-lab-debug): its address. */
  private labDetail = () => ({ address: this.addressText() });

  /** The body's width as last laid out; read from the layout only before the first observation. */
  private bodyWidth(where = "width"): number {
    return this.laidOut?.width ?? hostLabRead(where, () => this.body.clientWidth, this.labDetail);
  }

  private noPreview: HTMLElement | null = null;
  private drawnTimers: Array<ReturnType<typeof setTimeout>> = [];

  









  private showNoPreview(): void {
    if (this.destroyed || this.noPreview?.isConnected) return;
    const doc = this.dom.ownerDocument;
    const attrs = this.attrs();
    const notice = el(doc, "div", "mr-object__notice mr-object__notice--no-preview");
    notice.setAttribute("role", "status");
    notice.setAttribute("data-mr-no-preview", "");
    const icon = el(doc, "span", "mr-object__notice-icon");
    icon.innerHTML = objectIconSvg(this.resolved?.icon || String(attrs.kind || "page"));
    const name = el(doc, "span", "mr-object__notice-name");
    name.textContent = objectName(this.resolved, String(attrs.title || ""), this.placeName(this.resolved)) || knownTitle(attrs.address) || "";
    const text = el(doc, "span");
    text.textContent = this.runtime.translate("mrnoteWorkspace.object.noPreview");
    notice.append(icon, ...(name.textContent ? [name] : []), text);
    this.body.appendChild(notice);
    this.noPreview = notice;
    this.body.removeAttribute("data-skeleton");
    this.body.removeAttribute("aria-busy");
    this.applySize();
  }

  private hideNoPreview(): void {
    this.noPreview?.remove();
    this.noPreview = null;
  }

  /**
   * Whether the snapshot in the body shows anything. Words or a table are drawn whatever size the
   * block is laid out at this moment (during a window's opening or zoom transform, or a reflow from
   * another block mounting, a block with its text in it can measure 0 for a frame); only a picture
   * (an image that has loaded, a canvas, an SVG, a video) is judged by its size.
   */
  private bodyIsDrawn(): boolean {
    for (const child of this.body.children) {
      if (child === this.noPreview) continue;
      if ((child.textContent ?? "").trim()) return true;
      if (child.matches("table") || child.querySelector("table")) return true;
      const pictures = child.matches("img, canvas, svg, video") ? [child] : [...child.querySelectorAll("img, canvas, svg, video")];
      for (const picture of pictures) {
        const box = hostLabRead("drawn", () => picture.getBoundingClientRect(), this.labDetail);
        if (box.height < 4 || box.width < 4) continue;
        if (picture instanceof HTMLImageElement) {
          if (picture.complete && picture.naturalWidth > 0) return true;
        } else if (picture instanceof HTMLCanvasElement) {
          if (picture.width > 0 && picture.height > 0) return true;
        } else return true;
      }
    }
    return false;
  }

  /**
   * Whether the block can be seen at all now. A block that is not in the page, or is inside
   * something not displayed (a hidden window, a collapsed part, `display: none` / `visibility:
   * hidden` / content-visibility), is not judged: what it shows cannot be told until it is seen.
   */
  private isShown(): boolean {
    if (!this.dom.isConnected) return false;
    const check = (this.dom as HTMLElement & { checkVisibility?: (options?: Record<string, boolean>) => boolean }).checkVisibility;
    if (typeof check === "function") return check.call(this.dom, { contentVisibilityAuto: true, visibilityProperty: true });
    // (an engine without checkVisibility: the styles of the block and its ancestors)
    const view = this.dom.ownerDocument.defaultView;
    for (let node: Element | null = this.dom; node; node = node.parentElement) {
      if (node instanceof HTMLElement && node.hidden) return false;
      const style = view?.getComputedStyle(node);
      if (style && (style.display === "none" || style.visibility === "hidden")) return false;
    }
    return true;
  }

  /** Say "preview unavailable" (mayShow) or take it away, once the block can be seen; until then, wait. */
  private judgeDrawn(mayShow: boolean, last = false): void {
    if (this.destroyed || this.mountHandle) return;
    // A drawing still on its way: the loading state stays, up to 9 s (then it is said, and the drawing still takes its place when it comes).
    if (mayShow && !last && this.pendingDraws > 0 && !this.bodyIsDrawn()) mayShow = false;
    // (a picture kind waiting for its picture says it failed itself, at PICTURE_WAIT_MS; a failure said is not covered)
    if (this.pictureWait || this.failedNotice?.isConnected) mayShow = false;
    if (!hostLabRead("shown", () => this.isShown(), this.labDetail)) {
      this.judgeWhenShown = this.judgeWhenShown || mayShow;
      this.waitUntilShown();
      return;
    }
    if (this.bodyIsDrawn()) this.hideNoPreview();
    else if (mayShow) this.showNoPreview();
  }

  private judgeWhenShown = false;
  private shownWatch: { observer: ResizeObserver | null; timer: ReturnType<typeof setInterval> } | null = null;

  /** A block not seen yet is judged when it is: its size appears (ResizeObserver), or at the latest within a second. */
  private waitUntilShown(): void {
    if (this.shownWatch) return;
    const settle = () => {
      if (this.destroyed || !this.isShown()) return;
      this.stopWaitingUntilShown();
      const mayShow = this.judgeWhenShown;
      this.judgeWhenShown = false;
      this.judgeDrawn(mayShow);
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(settle) : null;
    observer?.observe(this.dom);
    this.shownWatch = { observer, timer: setInterval(settle, 1000) };
  }

  private stopWaitingUntilShown(): void {
    this.shownWatch?.observer?.disconnect();
    if (this.shownWatch) clearInterval(this.shownWatch.timer);
    this.shownWatch = null;
  }

  /** A snapshot is given a moment to draw (a page image still loading or rendering); after that the body says when it shows nothing, and stops saying it the moment it does. */
  private watchDrawn(): void {
    for (const timer of this.drawnTimers) clearTimeout(timer);
    this.drawnTimers = [1200, 4000, 9000, 20000].map((after) => setTimeout(() => this.judgeDrawn(after >= 4000, after >= 9000), after));
  }

  /** The object's own size becomes the container's box (once, and again only when the object's proportions change). */
  private noteBox(snapshot: ObjectSnapshot): void {
    
    // room, saves and moves the version). A block's size is written only when it is inserted, when the person
    // resizes it, and by the server's blocks/insert; on open its box comes from resolving, this browser's kept sizes
    // or the adapter's provisional box -- for drawing only. What follows is kept for the count of adjustments.
    if (!WRITE_SIZES_ON_OPEN) {
      if (this.mode === "coedit" && !this.storedBox() && !this.resolved?.box) {
        const width = Math.round(snapshot.intrinsic.width);
        const height = Math.round(snapshot.intrinsic.height);
        if (width >= 16 && height >= 16) {
          const held = this.fixedBox();
          reportEmbedBoxAdjusted({
            kind: String(this.attrs().kind || this.resolved?.kind || ""),
            editor: String(this.resolved?.editor ?? ""),
            from: held ? "provisional" : "none",
            moved: !held || !(held.width > 0) || Math.abs(held.width / held.height - width / height) > 0.005,
            width,
            height,
          });
        }
      }
      return;
    }
    if (this.mode !== "coedit") return;
    const width = Math.round(snapshot.intrinsic.width);
    const height = Math.round(snapshot.intrinsic.height);
    if (!(width >= 16 && height >= 16)) return;
    // An object whose size the server stated (a workbook range: its picture's size, order H) is sized by pictures
    // only: words or a table drawn in the meantime fill the held box and never change it (no jump in between).
    if (this.resolved?.box && snapshot.type !== "image" && snapshot.type !== "element") return;
    // A stated height only (code lines, the column's width): the server's height is the block's, nothing written --
    // a drawing never writes one either (its first may be a placeholder: probe37c wrote 120 over 84).
    if ((this.resolved?.box && !(this.resolved.box.width > 0)) || this.fillsColumn()) return;
    const box = this.storedBox();
    if (box && Math.abs(box.width - width) < 2 && Math.abs(box.height - height) < 2) return;
    if (!box) {
      // A block that was made without its size gets it now (CONTRACTS 11.6: the one adjustment a block may have).
      // Said once, as a structured event, so how often this happens can be counted.
      const held = this.fixedBox();
      reportEmbedBoxAdjusted({
        kind: String(this.attrs().kind || this.resolved?.kind || ""),
        editor: String(this.resolved?.editor ?? ""),
        // what the block held before: the size the object's resolution stated, a provisional box, or none
        from: this.resolved?.box ? "resolved" : held ? "provisional" : "none",
        moved: !held || !(held.width > 0) || Math.abs(held.width / held.height - width / height) > 0.005,
        width,
        height,
      });
    }
    // The box held from the first frame (resolved -- the workbook's picture size, maybe estimated -- or provisional)
    // stays when the drawing's proportions are within 0.5 % of it: no correction for a difference no one sees
    
    const held = !box ? this.fixedBox() : null;
    if (held && held.width > 0 && Math.abs(held.width / held.height - width / height) <= 0.005 * (width / height)) {
      this.container.writeCache({ width: Math.round(held.width), height: Math.round(held.height) });
      return;
    }
    this.container.writeCache({ width, height });
  }

  private cache(snapshot: ObjectSnapshot, resolved: ResolvedObject): void {
    if (this.destroyed) return;
    // The snapshot is kept for this reader's session only. In the document
    // it would travel to every reader of the page, whatever they may see of
    // the object; the document keeps the object's kind and version, and a
    // title or snapshot an older build kept there is taken out.
    const cached = readCachedSnapshot(cacheableSnapshot(snapshot, MR_SNAPSHOT_CACHE_MAX));
    const address = this.address();
    if (cached && address) rememberSessionSnapshot(serializeObjectAddress(address), cached);
    const kept = this.attrs();
    const attrs: Record<string, unknown> = {};
    if (kept.title) attrs.title = "";
    if (kept.snapshot) attrs.snapshot = "";
    if (resolved.kind !== kept.kind) attrs.kind = resolved.kind;
    // (on open nothing is written: the kind, version and time below are the session's only -- WRITE_SIZES_ON_OPEN)
    if (!WRITE_SIZES_ON_OPEN) return;
    const version = String(snapshot.version ?? resolved.version ?? "");
    if (version !== kept.sourceVersion) attrs.sourceVersion = version;
    if (Object.keys(attrs).length === 0) return;
    attrs.syncedAt = new Date().toISOString();
    this.container.writeCache(attrs);
  }

  /** The body's settled height is what the container reserves next time. */
  private noteSize(): void {
    // A co-edit block's box is its container's (fixedBox): the body's height follows it and is never written back.
    if (this.destroyed || !this.hasContent || this.mode === "coedit") return;
    if (this.mode === "mirror" && !this.mirrorSettled()) return;
    let height = Math.round(hostLabRead("note-size", () => this.body.getBoundingClientRect().height, this.labDetail));
    if (this.mode === "mirror" && this.container.sizing !== "fill" && !this.body.hasAttribute("data-mr-box")) {
      // The one adjustment: the content's own height, held from now on.
      height = this.contentHeight(height);
      if (height >= 8 && Math.abs(height - this.heldHeight) >= 3) {
        this.heldHeight = height;
        putStyle(this.body, "minHeight", `${height}px`);
      }
    }
    if (height < 8 || Math.abs(height - (Number(this.attrs().height) || 0)) < 3) return;
    if (!WRITE_SIZES_ON_OPEN) return; // (held for this session only: opening never writes)
    this.container.writeCache({ height });
  }

  /**
   * Whether a mirror's content is as it will stay: not a skeleton, nothing in it still loading (a PDF page
   * still rendering says aria-busy), and -- once the mirror has a height -- not a stand-in waiting for the
   * object's own drawing. Only that height is held.
   */
  private mirrorSettled(): boolean {
    if (this.body.hasAttribute("data-skeleton") || this.body.getAttribute("aria-busy") === "true") return false;
    if (this.body.querySelector("[aria-busy='true']")) return false;
    return !(this.heldHeight >= 8 && this.body.hasAttribute("data-mr-stand-in"));
  }

  /** The body's height as its content alone would make it (the held min-height taken away), from the body's own height. */
  private contentHeight(bodyHeight: number): number {
    // Taller than held: the content already decides the height.
    if (bodyHeight > this.heldHeight + 2) return bodyHeight;
    const view = this.dom.ownerDocument.defaultView;
    if (!view) return bodyHeight;
    let top = Infinity;
    let bottom = -Infinity;
    for (const child of this.body.children) {
      if (child === this.noPreview) continue;
      const style = view.getComputedStyle(child);
      if (style.position === "absolute" || style.position === "fixed" || style.display === "none") continue;
      const rect = hostLabRead("content-height", () => child.getBoundingClientRect(), this.labDetail);
      top = Math.min(top, rect.top - (parseFloat(style.marginTop) || 0));
      bottom = Math.max(bottom, rect.bottom + (parseFloat(style.marginBottom) || 0));
    }
    if (!(bottom > top)) return bodyHeight;
    const own = view.getComputedStyle(this.body);
    const edges = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"] as const;
    const extra = edges.reduce((sum, name) => sum + (parseFloat(own[name]) || 0), 0);
    return Math.min(bodyHeight, Math.round(bottom - top + extra));
  }

  /** The content in the body is watched for its own size: a mirror held taller than its content is told when that shrinks. */
  private watchContent(): void {
    if (!this.resizeObserver || this.mode !== "mirror") return;
    for (const element of this.watchedContent) this.resizeObserver.unobserve(element);
    this.watchedContent = [...this.body.children].filter((child) => child !== this.noPreview);
    for (const element of this.watchedContent) this.resizeObserver.observe(element);
  }

  /** What a mirror's own drawing says of its box: a picture kind drawn as words or a table holds a height, not proportions. */
  private noteMirrorDrawing(snapshot: ObjectSnapshot): void {
    const address = this.address();
    if (!address) return;
    const key = serializeObjectAddress(address);
    const words = snapshot.type === "text" || snapshot.type === "table";
    if (words === mirrorsDrawnAsWords.has(key)) return;
    if (words) mirrorsDrawnAsWords.add(key);
    else mirrorsDrawnAsWords.delete(key);
    // From proportions to a height (or back): the words' own height is the one adjustment.
    if (words && this.body.hasAttribute("data-mr-box")) this.heldHeight = 0;
  }

  /**
   * A synced block's editor is as editable as the page it is in. A page is read-only for a moment while its
   * room connects, and a node view is not told when that ends: the container is looked at while the editor is
   * mounted (a boolean read), and the editor told when it changed.
   */
  private followEditable(): void {
    this.editableGiven = this.mountEditableNow();
    if (this.editableTimer) return;
    this.editableTimer = setInterval(() => {
      if (this.destroyed || !this.mountHandle) {
        if (this.editableTimer) clearInterval(this.editableTimer);
        this.editableTimer = null;
        return;
      }
      const now = this.mountEditableNow();
      if (now === this.editableGiven) return;
      this.editableGiven = now;
      this.mountHandle?.update?.({ editable: now });
    }, 400);
  }

  





  private mountHold = 0;
  private mountHoldWatch: { observer: ResizeObserver | null; timer: ReturnType<typeof setTimeout>; poll?: ReturnType<typeof setInterval> | null } | null = null;
  private holdWhileMounting(host: HTMLElement): void {
    this.releaseMountHold();
    const box = this.isDatabaseView() ? this.resolved?.box ?? null : null;
    const height = box && box.height >= 24 ? Math.round(box.height) : 0;
    if (!height) return;
    this.mountHold = height;
    const release = () => {
      if (!this.mountHold) return;
      const held = this.mountHold;
      this.releaseMountHold();
      if (this.destroyed) return;
      
      const own = Math.round(host.scrollHeight);
      if (Math.abs(own - held) > 4) {
        reportEmbedBoxAdjusted({ kind: "database.view", editor: String(this.resolved?.editor ?? "database"), from: "resolved", moved: true, width: Math.round(host.clientWidth), height: own });
      }
      this.applySize();
    };
    const View = this.dom.ownerDocument.defaultView as (Window & typeof globalThis) | null;
    // Held until the view is drawn: its content reached the estimate, or it says it has finished loading (no loading
    // row, nothing busy) -- then it takes its own height once. A fixed 4 s let go before a view loading under load
    
    const loading = () => Boolean(host.querySelector('[data-testid="db-loading"], [aria-busy="true"]'));
    // Drawn: the view itself is in the host (its root, not the loading one). "Not loading and not empty" was met by
    // what stood in before the view's own tree was there -- a 32 px block for a 284 px view at 2 s in Chromium
    // (coord-dbheight 3610 936d), the page laid out short and moved again when the rows came.
    const drawn = () => !DRAWN_MEANS_THE_VIEW || Boolean(host.querySelector('[data-lab-db]:not([data-testid="db-loading"])'));
    const check = () => {
      if (!this.mountHold) return;
      if (host.scrollHeight >= this.mountHold - 4 || (MOUNT_HOLD_UNTIL_DRAWN && !loading() && drawn() && host.scrollHeight > 0)) release();
    };
    const observer = View?.ResizeObserver ? new View.ResizeObserver(check) : null;
    observer?.observe(host);
    const poll = MOUNT_HOLD_UNTIL_DRAWN ? setInterval(check, 250) : null;
    const timer = setTimeout(release, MOUNT_HOLD_UNTIL_DRAWN ? MOUNT_HOLD_MAX_MS : MOUNT_HOLD_MS);
    this.mountHoldWatch = { observer, timer, poll };
  }

  private releaseMountHold(): void {
    this.mountHold = 0;
    this.mountHoldWatch?.observer?.disconnect();
    if (this.mountHoldWatch) clearTimeout(this.mountHoldWatch.timer);
    if (this.mountHoldWatch?.poll) clearInterval(this.mountHoldWatch.poll);
    this.mountHoldWatch = null;
  }

  private unmount(): void {
    this.releaseMountHold();
    this.releaseCaret?.();
    this.releaseCaret = null;
    if (this.editableTimer) clearInterval(this.editableTimer);
    this.editableTimer = null;
    try {
      this.mountHandle?.destroy();
    } catch {
      // an editor that failed to tear down must not take the page with it
    }
    this.mountHandle = null;
    this.mountedFor = null;
    this.dom.removeAttribute("data-mr-bare");
  }

  /** Tell a synced block's editor the container's editability now. */
  updateEditable(): void {
    this.mountHandle?.update?.({ editable: this.mountEditableNow(), locked: this.locked });
  }

  /** The container now holds another object: everything shown of the old one goes. */
  reset(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unmount();
    this.resolved = null;
    this.hasContent = false;
    this.keptChecked = false;
    this.shownVersion = "";
    this.shownSize = "";
    if (this.mode === "mirror") this.heldHeight = Number(this.attrs().height) || 0;
    this.paintCached();
    if (this.visible) this.load(true);
  }

  /** A double-click on the object opens the original, where it is changed (§11.6 change order). */
  private onBodyDoubleClick = (event: MouseEvent) => {
    // In a synced block's editor a double-click selects a word, as anywhere in a text.
    if (this.mountHandle) return;
    event.preventDefault();
    // An object edited elsewhere (a slide, a workbook range, a PDF page, code lines, a page) opens in its own
    // editor's window beside this one, at the object -- edited whole, as Word opens a linked object in its program
    
    // edited in the block (a database view, a synced block) keeps its own way (editAside). The side panel stays
    // on the block's menu ("Edit beside").
    if (DOUBLE_CLICK_OPENS_EDITOR_WINDOW && !this.inlineKind()) {
      this.openOriginal();
      return;
    }
    void this.editAside();
  };

  




  private onBodyPress = (event: MouseEvent) => {
    if (event.button !== 0 || !this.mountHandle?.focus || this.address()?.anchor?.kind !== "document.block") return;
    const target = event.target instanceof Element ? event.target : null;
    const editorRoot = this.body.querySelector(".ProseMirror");
    if (!target || !editorRoot || editorRoot.contains(target) || target.closest("button, input, textarea, select, a[href]")) return;
    event.preventDefault();
    this.mountHandle.focus({ x: event.clientX, y: event.clientY });
  };

  /** Edited where it is (a database view, a synced block): its editor is in the block. */
  private inlineKind(): boolean {
    const kind = this.address()?.anchor?.kind;
    
    return kind === "database.view" || kind === "database.record" || kind === "document.block" || kind === "window.instance" || kind === "agent.conversation" || this.isWindowPage() || this.isMeetingPage();
  }

  /** A plain embed of a meeting's page (the server says so): the meeting block, edited here (CONTRACTS 15.3.1). */
  private isMeetingPage(): boolean {
    return !this.address()?.anchor && this.resolved?.meeting === true;
  }

   
  private isWindowPage(): boolean {
    return !this.address()?.anchor && this.resolved?.window === true;
  }

  /** The editor whose adapter draws this embed: an AI window's code page is drawn by the window's. */
  private editorOf(resolved: ResolvedObject | null): ResolvedObject["editor"] {
    return !this.address()?.anchor && resolved?.window === true ? "window" : (resolved?.editor ?? null);
  }

  /**
   * Edit the object beside the container (CONTRACTS 11.6b item 2): the side panel of the container's window, with
   * the object's own editor showing it selected; read-only when the embed is locked or the page may not be changed.
   * An object edited in the block (a database view, a synced block) takes the focus there instead; one whose editor
   * cannot be mounted beside, or a container with no panel, opens the object's own window.
   */
  async editAside(options: { onClose?: () => void } = {}): Promise<void> {
    if (this.destroyed) return;
    const status = this.status();
    if (status === "forbidden" || status === "deleted") return;
    const address = this.address();
    if (!address) return;
    // An object edited in the block (a synced block, a database view) is never opened beside (11.6b item 1, owner
    
    // opens in its own window.
    if (this.mountHandle) {
      this.mountHandle.focus?.();
      return;
    }
    if (this.inlineKind()) {
      this.openOriginal();
      return;
    }
    const container = this.container.sidePanelContainer?.() ?? null;
    if (!container) {
      this.openOriginal();
      return;
    }
    const resolved = this.resolved;
    const contextElement = this.container.contextElement();
    const panel = await openSidePanel(address, {
      container,
      insetTop: this.container.sidePanelInsetTop?.() ?? 0,
      insetBottom: this.container.sidePanelInsetBottom?.() ?? 0,
      editable: this.container.editable() && !this.locked,
      title: objectName(resolved, String(this.attrs().title || ""), this.placeName(resolved)) || knownTitle(address),
      icon: objectIconSvg(resolved?.icon || String(this.attrs().kind || "page")),
      editor: resolved?.editor ?? null,
      // (closed -- Esc, its close button: the focus back on this block, the caller's way or the container's)
      ...(options.onClose ?? this.container.refocus ? { onClose: options.onClose ?? (() => this.container.refocus?.()) } : {}),
      runtime: {
        translate: (key, values) => this.runtime.translate(key, values),
        theme: () => this.runtime.theme(),
        hostAddress: () => this.runtime.hostAddress(contextElement),
        pageContext: () => this.runtime.pageContext?.(this.container.contextElement()) ?? null,
        reveal: (target) => void reveal(target, this.runtime, this.editorOf(resolved ?? null)),
      },
    });
    if (!panel) {
      this.openOriginal();
      return;
    }
    // the panel has the focus, however it was opened (Alt+Enter left it on the document, where Esc could not close
    
    const doc = this.dom.ownerDocument;
    const settle = () => {
      if (panel.element.contains(doc.activeElement)) return;
      // the first place that takes typing and is drawn (a hidden file input of a ribbon came first in the code
      
      const target = [...panel.element.querySelectorAll<HTMLElement>('[contenteditable="true"], textarea, input:not([type="hidden"]):not([type="file"])')]
        .find((element) => element.getClientRects().length > 0 && !element.closest("[hidden], [inert]")) ?? panel.element;
      if (target === panel.element && !panel.element.hasAttribute("tabindex")) panel.element.tabIndex = -1;
      target.focus({ preventScroll: true });
    };
    settle();
    doc.defaultView?.requestAnimationFrame(settle);
  }

  /** The side panel of this block's container, when it shows this block's object. */
  sidePanelShowsMe(): boolean {
    const container = this.container.sidePanelContainer?.() ?? null;
    const address = this.address();
    return Boolean(container && address && sidePanelOf(container)?.address() === serializeObjectAddress(address));
  }

  /** Open (or bring forward) the object's own window at the object -- a sheet at the range, a PDF at the page. */
  openOriginal(): void {
    if (this.destroyed) return;
    const status = this.status();
    if (status === "forbidden" || status === "deleted") return;
    const address = this.address();
    
    // opens goes beside the window this block is in
    const besideWindowId = this.dom.closest<HTMLElement>(".wm-window[data-window-id]")?.getAttribute("data-window-id") ?? undefined;
    if (address) void reveal(address, this.runtime, this.editorOf(this.resolved), besideWindowId);
  }

  private onOpen = (event: MouseEvent) => {
    event.preventDefault();
    this.openOriginal();
  };

  private onMenu = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    this.openMenu(this.menuButton);
  };

  private onContextMenu = (event: MouseEvent) => {
    // Inside a synced block's editor the context menu is that editor's.
    if (this.mountHandle && event.target instanceof Node && this.body.contains(event.target)) return;
    event.preventDefault();
    this.openMenu(this.menuButton);
  };

  private openMenu(anchor: HTMLElement): void {
    const items = this.container.menuItems(this.resolved);
    const address = this.address();
    if (address && this.mode === "mirror") {
      items.splice(1, 0, {
        id: "refresh",
        label: this.runtime.translate("mrnoteWorkspace.object.refresh"),
        icon: objectIconSvg("refresh"),
        run: () => this.load(true),
      });
    }
    openMrMenu(anchor, items, { label: this.runtime.translate("mrnoteWorkspace.object.menu"), align: "end" });
  }

  destroy(): void {
    // A block that shows something, with an identity, waits a moment for the block made again in its place.
    const identity = this.container.identity?.() ?? "";
    if (identity && !this.destroyed && !this.parked && (this.hasContent || this.mountHandle || this.resolved || this.running)) {
      this.park(identity);
      return;
    }
    // (a mark for the acceptance's count: a block taken out before it read or drew anything -- made again by the page
    // layout as its box came, say -- did no work of its own; gate56 counts it apart from a second mount)
    if (!this.destroyed && !this.started && !this.hasContent && !this.mountHandle) hostLabEnd("unused", hostLabStart("unused"), this.labDetail);
    this.tearDown();
  }

  private parked = false;
  /** It shows only the words of the session's copy (paintCached), not the object's own drawing. */
  private showsCachedWords = false;
  /** It shows the object's drawing (or a mounted editor): not the session copy's words alone. */
  private showsDrawing(): boolean {
    return !!this.mountHandle || (this.hasContent && !(cachedWordsAreNotADrawing() && this.showsCachedWords));
  }
  /** The object changed while this block was parked: its successor reads it again. */
  private staleWhileParked = false;
  /** It has begun to read its object (load), or taken over a block that had. */
  private started = false;
  /** Taken over when it was made (adoptAtOnce): its first load asks nothing. */
  private adoptedAtOnce = false;

  /** Take over, as it is made, a parked block of the same identity that shows something and is not at work. */
  private adoptAtOnce(): boolean {
    const address = this.address();
    const identity = this.container.identity?.() ?? "";
    const held = identity ? parkedBoxes.get(identity) : undefined;
    if (!address || !held || (!held.box.hasContent && !held.box.mountHandle)) return false;
    // A parked block still at work is taken over too when it shows the object: what it shows comes at once, and the
    
    const unfinished = held.box.busy();
    if (unfinished && !ADOPT_THE_DRAWN_WHILE_BUSY) return false;
    this.adoptChecked = true;
    if (!this.adoptParked(address)) return false;
    this.adoptedAtOnce = true;
    if (unfinished) this.again = true;
    this.started = true;
    return true;
  }
  private adoptChecked = false;
  /** The read and drawing under way (load), for a successor to wait for. */
  private running: Promise<void> | null = null;
  /** A picture being decoded before it goes in (decodeThen): its block has not drawn it yet, but will. */
  private decoding: Promise<void> | null = null;
  /** The object's own drawing still to come after the grace period (run: "late"). */
  private lateDraw: Promise<void> | null = null;

  /** Still reading or drawing: a read under way, or a picture got and still being decoded. */
  private busy(): boolean {
    // (a parked block's own drawing waits for its body to be in a page -- the deck's React tree draws only what is in
    // its editor -- so it cannot come while parked: a successor that waited for it waited for good, showing words)
    const lateDraw = !!this.lateDraw && !(PARKED_DRAWING_IS_NOT_WORK && this.parked);
    return !!this.running || (WAIT_FOR_DECODE && (!!this.decoding || lateDraw));
  }

  /** When the read and the drawing under way are done (a read may end in a decode, a decode in another read). */
  private async settled(): Promise<void> {
    for (let i = 0; i < 4 && this.busy(); i += 1) {
      await this.running;
      if (WAIT_FOR_DECODE) {
        await this.lateDraw;
        await this.decoding;
      }
    }
  }

  /** Stop watching and asking; keep what is drawn and mounted, for PARK_MS, for a successor (adoptParked). */
  private park(identity: string): void {
    // A successor that took nothing over yet (made again and taken out again within a keystroke or two, as a page
    // re-laid out on every Backspace) leaves the parked block that shows the object where it is, and goes: it parked
    
    const earlier = parkedBoxes.get(identity);
    if (PARK_KEEPS_THE_DRAWN && earlier && earlier.box !== this && !this.showsDrawing() && earlier.box.showsDrawing()) {
      clearTimeout(earlier.timer);
      earlier.timer = setTimeout(() => earlier.box.expireParked(identity), PARK_MS);
      this.tearDown();
      return;
    }
    this.parked = true;
    liveBoxes.delete(this);
    this.stopWatching();
    this.stopAdapters();
    // a change of the object while parked (or one still to be read) is kept for the successor: it reads the object
    // again once it has taken over (v2 on eaf1: an edit in the side panel re-laid the page out, every block was made
    // again, and the range's adopted block kept its old picture -- redrawn only 15 s later)
    this.staleWhileParked = this.again || this.refreshTimer !== null;
    this.unsubscribe?.();
    const address = this.address();
    this.unsubscribe = address ? subscribeObjectChanges(address, () => { this.staleWhileParked = true; }) : null;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    if (earlier && earlier.box !== this) {
      clearTimeout(earlier.timer);
      earlier.box.tearDown();
    }
    const timer = setTimeout(() => this.expireParked(identity), PARK_MS);
    parkedBoxes.set(identity, { box: this, timer });
  }

  private expireParked(identity: string): void {
    if (parkedBoxes.get(identity)?.box === this) parkedBoxes.delete(identity);
    this.tearDown();
  }

  /** A successor waits for this parked block's work: it stays parked until that ends (at most PARKED_RUN_MS). */
  private keepParkedWhileRunning(identity: string): void {
    const entry = parkedBoxes.get(identity);
    if (!entry || entry.box !== this) return;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.expireParked(identity), PARKED_RUN_MS);
  }

  /**
   * Take over a parked block of the same identity and object: its resolution, its drawing or mounted editor (moved
   * into this body), its versions -- nothing is asked or mounted again. False when there is none to take.
   */
  private adoptParked(address: ObjectAddress): boolean {
    const identity = this.container.identity?.() ?? "";
    const held = identity ? parkedBoxes.get(identity) : undefined;
    if (!held) return false;
    const old = held.box;
    if (old.address() === null || serializeObjectAddress(old.address()!) !== serializeObjectAddress(address) || old.mode !== this.mode) return false;
    parkedBoxes.delete(identity);
    clearTimeout(held.timer);
    // (a mark for the acceptance's count: a block made again that took over the one before is not a second mount)
    hostLabEnd("adopt", hostLabStart("adopt"), this.labDetail);
    const stale = old.staleWhileParked;
    if (!old.hasContent && !old.mountHandle) {
      // nothing drawn to take: what it learned is (its resolution); the rest is asked here (a drawing still on its
      // way is joined, not asked again: sharedSnapshot)
      if (!stale) this.resolved ??= old.resolved;
      old.tearDown();
      return false;
    }
    // what this block drew meanwhile (its skeleton, a cached copy) gives way to the old block's own
    this.disposeBody?.();
    this.body.replaceChildren(...old.body.childNodes);
    for (const name of ["data-mr-snapshot", "data-mr-stand-in", MOUNT_BOUNDARY_ATTR, "data-mr-kept-picture", "data-skeleton", "aria-busy"]) {
      const value = old.body.getAttribute(name);
      if (value === null) this.body.removeAttribute(name);
      else this.body.setAttribute(name, value);
    }
    this.dom.toggleAttribute("data-mr-bare", old.dom.hasAttribute("data-mr-bare"));
    this.resolved = old.resolved;
    this.hasContent = old.hasContent;
    this.showsCachedWords = old.showsCachedWords;
    this.disposeBody = old.disposeBody;
    this.mountHandle = old.mountHandle;
    this.mountHost = old.mountHost;
    this.mountedFor = old.mountedFor;
    this.shownVersion = old.shownVersion;
    this.shownSize = old.shownSize;
    this.decodedSrc = old.decodedSrc;
    this.drawnAt = old.drawnAt;
    this.keptChecked = true;
    this.mountHold = old.mountHold;
    this.askedAdapter = old.askedAdapter;
    // a hold still waiting for the view to be drawn is watched again here (the old block's watch goes with it)
    const heldHost = old.mountHost;
    if (this.mountHold > 0 && heldHost) queueMicrotask(() => { if (!this.destroyed && this.mountHold > 0) this.holdWhileMounting(heldHost); });
    // the old block lets go of all of it (its tear-down must not dispose what moved here)
    old.disposeBody = null;
    old.mountHandle = null;
    old.mountHost = null;
    old.mountedFor = null;
    old.releaseCaret?.();
    old.releaseCaret = null;
    old.releaseMountHold();
    old.tearDown();
    if (this.mountHandle) {
      this.releaseCaret?.();
      this.releaseCaret = this.container.holdMounted?.(this.body) ?? null;
      this.followEditable();
    }
    this.paintHead();
    this.applySize();
    this.fitDrawing();
    this.watchContent();
    // the changes of the object are heard from here on, as by a block that asked
    this.unsubscribe ??= subscribeObjectChanges(address, () => {
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = null;
        if (this.visible) this.load(true);
        else this.again = true;
      }, 180);
    });
    // what changed while the old block was parked is read now -- and a block that showed only the session copy's words
    // still asks for the object's drawing
    if (stale || (cachedWordsAreNotADrawing() && this.showsCachedWords)) queueMicrotask(() => {
      if (this.destroyed) return;
      if (this.visible) this.load(true);
      else this.again = true;
    });
    return true;
  }

  /** The block goes for good. */
  private tearDown(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    liveBoxes.delete(this);
    for (const timer of this.drawnTimers) clearTimeout(timer);
    this.stopWaitingUntilShown();
    if (this.resolveRetry) clearTimeout(this.resolveRetry);
    this.stopWaitingForPicture();
    this.body.removeEventListener("dblclick", this.onBodyDoubleClick);
    this.body.removeEventListener("mousedown", this.onBodyPress);
    this.openButton?.removeEventListener("click", this.onOpen);
    this.stopWatching();
    this.stopAdapters();
    this.unsubscribe?.();
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.resizeObserver?.disconnect();
    this.unmount();
    this.disposeBody?.();
    this.titleButton.removeEventListener("click", this.onOpen);
    this.menuButton.removeEventListener("click", this.onMenu);
    this.dom.removeEventListener("contextmenu", this.onContextMenu);
  }
}
