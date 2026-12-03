/**
 * The SmartArt Design commands on a deck graphic on the canvas (CANVAS-PPT-PORT P2): the canvas's SmartArt ribbon
 * (the shared OfficeSmartArtDesignTab) reads the graphic as its node tree and layout, and each of its patches is done
 * the deck's way -- words and shapes added, promoted or demoted through the outline and a relayout by the shared
 * engine (`presentation.rebuild`), Change Layout as a rebuild in the new layout, Change Colors and the SmartArt Styles
 * as `presentation.restyle` -- the answer written back as the graphic's members in one step of the undo.
 */

import type { PresentationBlock } from "@/components/console/editor/native-document/documentCommands";
import type { OfficeSmartArtHostNode, SmartArtNodePaint, SmartArtStyle } from "@/lib/office-smartart/model";
import type { SmartArtStyleId } from "@/lib/office-smartart/styles-model";
import { readSmartArtOutline, type SmartArtOutlineItem } from "@/lib/office-smartart/outline";

import type { SmartArtTextNode } from "../events";
import { newElementId, type BoardElement, type BoardOp, type XYWH } from "../model";
import { flattenSmartArt } from "../smartart-text";
import type { BoardStore } from "../store";
import { keyBetween } from "../z-key";
import { canvasSlide, placedBlock, slideCommitOps, EMU_PER_PX, type CanvasView } from "./canvas-deck-host";
import { graphicView, nodesFromOutline, outlineFromNodes, smartArtInsertOps, smartArtMembers } from "./smartart";

/** The graphic as the canvas's SmartArt ribbon reads a canvas SmartArt (its layout, node tree, style and colours). */
export function smartArtRibbonView(group: BoardElement, members: readonly BoardElement[]): BoardElement {
  const view = graphicView(group);
  const placed = members.map((member) => placedBlock(member, view)).filter(Boolean) as unknown as OfficeSmartArtHostNode[];
  const smartart = (group.data.smartart ?? {}) as { kind?: unknown; layoutUrn?: unknown; colorsId?: unknown; styleId?: unknown };
  const outline = readSmartArtOutline(placed, group.id) ?? [];
  return {
    ...group,
    kind: "smartart",
    data: {
      layout: String(smartart.kind ?? ""),
      ...(typeof smartart.layoutUrn === "string" ? { layout_urn: smartart.layoutUrn } : {}),
      ...(typeof smartart.styleId === "string" ? { style: smartart.styleId } : {}),
      ...(typeof smartart.colorsId === "string" ? { colors: smartart.colorsId } : {}),
      nodes: nodesFromOutline(outline),
      deck: true,
    },
  };
}

/** The ops that replace a graphic's members with the engine's answer (and its group's frame and design). */
function memberOps(store: BoardStore, group: BoardElement, answer: readonly PresentationBlock[], design: Record<string, unknown>, topKey: () => string): BoardOp[] {
  const view = graphicView(group);
  const before = { ...canvasSlide({ get: (id) => store.get(id), order: () => smartArtMembers(store, group.id).map((each) => each.id) }, view) };
  // each member the answer adds takes its own place above the last (topKey reads the board, which this step changes)
  let key = topKey();
  const nextKey = () => {
    const now = key;
    key = keyBetween(key, null);
    return now;
  };
  const ops = slideCommitOps(store, before, { ...before, blocks: answer }, nextKey, view);
  // the members the answer adds belong to the graphic
  for (const op of ops) if (op.op === "put") op.group_id = group.id;
  const boxes = answer.map((block) => {
    const record = block as unknown as Record<string, number>;
    return [record.left / EMU_PER_PX + view.x, record.top / EMU_PER_PX + view.y, record.width / EMU_PER_PX, record.height / EMU_PER_PX];
  });
  const left = Math.min(...boxes.map((box) => box[0]!));
  const top = Math.min(...boxes.map((box) => box[1]!));
  const right = Math.max(...boxes.map((box) => box[0]! + box[2]!));
  const bottom = Math.max(...boxes.map((box) => box[1]! + box[3]!));
  ops.unshift({
    op: "patch",
    id: group.id,
    set: {
      ...(boxes.length ? { xywh: [Math.round(left), Math.round(top), Math.max(1, Math.round(right - left)), Math.max(1, Math.round(bottom - top))] } : {}),
      data: { smartart: { ...((group.data.smartart ?? {}) as Record<string, unknown>), ...design } },
    },
  });
  return ops;
}

/** What a command asks of the outline: the next outline (and the row to select), or null for nothing to do. */
export type DeckOutlineChange = (outline: readonly SmartArtOutlineItem[], kind: string) => { items: SmartArtOutlineItem[]; selectedItemId?: string } | null;

/**
 * The commands on one graphic run one after another, each planned from the graphic as it is when its turn comes, and
 * its answer written only while the graphic is still the one it was planned from (else planned again): two relayouts
 * in flight wrote over each other's words (the deck's PPT-012).
 */
const queues = new Map<string, Promise<unknown>>();
function queued<T>(groupId: string, run: () => Promise<T>): Promise<T> {
  const before = queues.get(groupId) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(run);
  const tail = next.catch(() => undefined);
  queues.set(groupId, tail);
  void tail.then(() => {
    if (queues.get(groupId) === tail) queues.delete(groupId);
  });
  return next;
}

/** The graphic's state a plan was made from (its group's and members' versions). */
function stamp(store: BoardStore, groupId: string): string {
  const group = store.get(groupId);
  return [group?.version ?? -1, ...smartArtMembers(store, groupId).map((member) => `${member.id}:${member.version}`)].join("|");
}

type Plan = (args: { group: BoardElement; placed: OfficeSmartArtHostNode[]; outline: SmartArtOutlineItem[]; frame: unknown; kind: string; smartart: Record<string, unknown> }) => Promise<{ members: PresentationBlock[]; design: Record<string, unknown> } | null>;

/** One command on a graphic: queued, planned from the live graphic, written in one step while it is unchanged. */
function runOnGraphic(store: BoardStore, groupId: string, plan: Plan, topKey: () => string): Promise<boolean> {
  return queued(groupId, async () => {
    const { readSmartArtGroupFrame } = await import("@/lib/office-smartart/design-model");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const group = store.get(groupId);
      if (!group || group.kind !== "group" || !store.editable) return false;
      const view = graphicView(group);
      const placed = smartArtMembers(store, groupId).map((member) => placedBlock(member, view)).filter(Boolean) as unknown as OfficeSmartArtHostNode[];
      const smartart = (group.data.smartart ?? {}) as Record<string, unknown>;
      const frame = readSmartArtGroupFrame(placed as never) ?? { left: 0, top: 0, width: view.width * EMU_PER_PX, height: view.height * EMU_PER_PX };
      const outline = readSmartArtOutline(placed, groupId) ?? [];
      const planned = stamp(store, groupId);
      let answer: Awaited<ReturnType<Plan>>;
      try {
        answer = await plan({ group, placed, outline, frame, kind: String(smartart.kind ?? ""), smartart });
      } catch {
        return false;
      }
      if (!answer) return false;
      if (stamp(store, groupId) !== planned) continue;
      const live = store.get(groupId);
      if (!live) return false;
      store.perform(memberOps(store, live, answer.members, answer.design, topKey));
      return true;
    }
    return false;
  });
}

/** A relayout of the graphic from an outline (the words and structure), in its frame, by the shared engine. */
function rebuildPlan(change: DeckOutlineChange, extra: { layout?: string | null; layoutUrn?: string | null; reset?: boolean } = {}): Plan {
  return async ({ group, placed, outline, frame, kind: ownKind }) => {
    const [{ smartArtEngine }, catalog] = await Promise.all([import("@/lib/office-smartart/remote"), import("@/lib/office-smartart/catalog")]);
    const kind = extra.layout ? (catalog.canonicalSmartArtKind(extra.layout) ?? ownKind) : ownKind;
    const next = change(outline, kind);
    if (!next) return null;
    const answer = await smartArtEngine("presentation.rebuild", {
      members: placed,
      groupId: group.id,
      kind: kind as never,
      ...(extra.layout ? { layoutUrn: extra.layoutUrn ?? null } : {}),
      frame: frame as never,
      outline: next.items,
      allowItemChanges: true,
      ...(extra.reset ? { resetPaint: true, resetCustomGeometry: true, colorsId: null } : { keepAuthorPaint: true }),
    });
    if (!answer.members) return null;
    return {
      members: answer.members as unknown as PresentationBlock[],
      design: { ...(extra.layout ? { kind, layoutUrn: extra.layoutUrn ?? null } : {}), ...(extra.reset ? { styleId: null, colorsId: null } : {}) },
    };
  };
}

export function resizeDeckSmartArt(store: BoardStore, groupId: string, box: XYWH, topKey: () => string): Promise<boolean> {
  return runOnGraphic(
    store,
    groupId,
    async ({ group, placed, outline, kind }) => {
      const { smartArtEngine } = await import("@/lib/office-smartart/remote");
      const view = graphicView(group);
      const frame = {
        left: Math.round((box[0] - view.x) * EMU_PER_PX),
        top: Math.round((box[1] - view.y) * EMU_PER_PX),
        width: Math.max(1, Math.round(box[2] * EMU_PER_PX)),
        height: Math.max(1, Math.round(box[3] * EMU_PER_PX)),
      };
      const answer = await smartArtEngine("presentation.rebuild", {
        members: placed,
        groupId: group.id,
        kind: kind as never,
        frame,
        outline,
        allowItemChanges: false,
        keepAuthorPaint: true,
      });
      if (!answer.members || !answer.members.length) return null;
      return { members: answer.members as unknown as PresentationBlock[], design: {} };
    },
    topKey,
  );
}

/**
 * Shapes of a graphic deleted (not the whole graphic): PowerPoint takes their points out of the diagram and lays the
 * rest out again -- here their rows out of the outline, a relayout by the shared engine, one step of the undo (a shape
 * deleted from the board alone left a hole in the graphic). False when nothing was taken (the caller deletes them).
 */
export function deleteDeckSmartArtShapes(store: BoardStore, groupId: string, memberIds: readonly string[], topKey: () => string): Promise<boolean> {
  const itemIds = new Set(
    memberIds
      .map((id) => (store.get(id)?.data.block as { smartArtItemId?: unknown } | undefined)?.smartArtItemId)
      .filter((itemId): itemId is string => typeof itemId === "string" && itemId.length > 0),
  );
  if (!itemIds.size) return Promise.resolve(false);
  return applyDeckSmartArtOutline(
    store,
    groupId,
    (outline) => {
      const items = outline.filter((row) => !itemIds.has(row.id));
      return items.length === outline.length || !items.length ? null : { items };
    },
    topKey,
  );
}

/** A Text Pane command (its words, a row added, promoted, demoted, moved or deleted) on a deck graphic. */
export function applyDeckSmartArtOutline(store: BoardStore, groupId: string, change: DeckOutlineChange, topKey: () => string): Promise<boolean> {
  return runOnGraphic(store, groupId, rebuildPlan(change), topKey);
}

/**
 * One SmartArt ribbon patch done on a deck graphic: `nodes` (words, Add Shape, Promote / Demote), `layout` /
 * `layout_urn` (Change Layout), Reset Graphic, `deck_restyle` (SmartArt Styles, Change Colors). True when written.
 */
export function applyDeckSmartArtPatch(store: BoardStore, groupId: string, patch: Record<string, unknown>, topKey: () => string): Promise<boolean> {
  // SmartArt Styles and Change Colors: the deck's restyle (PresentationWindow's), each member repainted
  const restyle = patch.deck_restyle as { colors?: SmartArtStyle | null; nodePaint?: readonly SmartArtNodePaint[] | null; variantId?: string | null; styleId?: SmartArtStyleId | null } | undefined;
  if (restyle) {
    return runOnGraphic(
      store,
      groupId,
      async ({ group, placed }) => {
        const [{ smartArtEngine }, { smartArtRecolourIsAuthors }] = await Promise.all([import("@/lib/office-smartart/remote"), import("@/lib/office-smartart/design-model")]);
        const colors = restyle.colors ?? null;
        const styleId = restyle.styleId ?? null;
        const variantId = restyle.variantId ?? null;
        const authorPaint = variantId ? false : smartArtRecolourIsAuthors(colors, styleId);
        const colorsId = variantId ? (variantId === "accent1_2" ? null : variantId) : undefined;
        const answer = await smartArtEngine("presentation.restyle", {
          members: placed,
          groupId: group.id,
          colors,
          styleId,
          nodePaint: restyle.nodePaint ? [...restyle.nodePaint] : null,
          ...(authorPaint === undefined ? {} : { authorPaint }),
          ...(colorsId === undefined ? {} : { colorsId }),
        });
        return { members: answer.members as unknown as PresentationBlock[], design: { ...(styleId ? { styleId } : {}), ...(colorsId !== undefined ? { colorsId } : {}) } };
      },
      topKey,
    );
  }
  // Reset Graphic: laid out again in its frame, the author's paint and moved shapes undone
  const reset = patch.style === null && patch.colors === null && patch.paint === null;
  const layout = typeof patch.layout === "string" ? patch.layout : null;
  const change: DeckOutlineChange = (outline) => ({ items: "nodes" in patch ? outlineFromNodes(patch.nodes, outline, newElementId) : [...outline] });
  return runOnGraphic(store, groupId, rebuildPlan(change, { layout, layoutUrn: (patch.layout_urn as string | null | undefined) ?? null, reset }), topKey);
}

/** A graphic's outline as the Text Pane lists it (its labels' words and levels, in the outline's order). */
export function deckSmartArtOutline(store: BoardStore, group: BoardElement): SmartArtOutlineItem[] {
  const view = graphicView(group);
  const placed = smartArtMembers(store, group.id).map((member) => placedBlock(member, view)).filter(Boolean) as unknown as OfficeSmartArtHostNode[];
  return readSmartArtOutline(placed, group.id) ?? [];
}

/**
 * SmartArt Design > Convert (PowerPoint's): Convert to Shapes -- the graphic's shapes as ordinary shapes in a plain
 * group (each label's words into its shape; the deck's own presentationSmartArtMembersAsShapes), so a second Ungroup
 * takes them apart; Convert to Text -- one text box in the graphic's frame holding its outline, a row a paragraph at
 * its level. One step of the undo; the older SmartArt the board kept for the revert goes (the change is the person's).
 */
export function convertDeckSmartArt(store: BoardStore, groupId: string, target: "shapes" | "text", topKey: () => string): Promise<boolean> {
  return queued(groupId, async () => {
    const group = store.get(groupId);
    if (!group || group.kind !== "group" || !group.data.smartart || !store.editable) return false;
    const members = smartArtMembers(store, groupId);
    const view = graphicView(group);
    const placed = members.map((member) => placedBlock(member, view)).filter(Boolean) as unknown as PresentationBlock[];
    if (!placed.length) return false;
    if (target === "shapes") {
      const [{ presentationSmartArtMembersAsShapes }, { presentationThemeGridColors }, { defaultPresentationTheme }] = await Promise.all([
        import("@/lib/presentation-smartart-shapes"),
        import("@/lib/presentation-theme-color-binding"),
        import("@/lib/presentation-theme"),
      ]);
      const shapes = presentationSmartArtMembersAsShapes(placed, { siblings: placed, keepGroup: true, themeColors: presentationThemeGridColors(defaultPresentationTheme()) });
      const ops = memberOps(store, group, shapes, {}, topKey);
      // the group: a plain group now (no SmartArt, nothing to put back)
      ops[0] = { op: "patch", id: groupId, set: { ...(ops[0]!.op === "patch" ? (ops[0] as Extract<BoardOp, { op: "patch" }>).set : {}), data: { smartart: null, legacy: null } } };
      store.perform(ops);
      return true;
    }
    const { smartArtOutlineParagraphs } = await import("@/lib/office-smartart/design-model");
    const outline = readSmartArtOutline(placed as unknown as OfficeSmartArtHostNode[], groupId) ?? [];
    if (!outline.length) return false;
    const id = newElementId();
    const block = { id, type: "text", text: outline.map((item) => item.text).join("\n"), paragraphs: smartArtOutlineParagraphs(outline) };
    store.perform([
      ...members.map((member) => ({ op: "delete" as const, id: member.id })),
      { op: "delete", id: groupId },
      { op: "put", id, kind: "block", xywh: group.xywh, z: group.z, group_id: group.group_id, data: { block }, base_version: 0 },
    ]);
    return true;
  });
}

export async function withEngineRetry<T>(call: () => Promise<T>, budgetMs = 12_000, sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): Promise<T> {
  const { EngineUnavailableError } = await import("@/lib/engine-host/client");
  let spent = 0;
  for (;;) {
    try {
      return await call();
    } catch (error) {
      const busy = error instanceof EngineUnavailableError && (error.reason === "busy" || error.reason === "rate_limited");
      const wait = Math.min(Math.max(busy ? (error as InstanceType<typeof EngineUnavailableError>).retryAfterMs ?? 1000 : 0, 250), 4000);
      if (!busy || spent + wait > budgetMs) throw error;
      spent += wait;
      await sleep(wait);
    }
  }
}

/**
 * Insert > SmartArt on the canvas (CANVAS-PPT-PORT P2): the dock's layout and words laid out by the shared engine as the
 * deck lays them out (`presentation.build`, on the slide the view is, in the box drawn), its members put on the board
 * as one graphic -- a group and its blocks -- in one step of the undo, the graphic selected. False when nothing came.
 */
export async function insertDeckSmartArt(
  store: BoardStore,
  args: {
    layoutId: string;
    nodes: readonly SmartArtTextNode[];
    box: XYWH;
    view: CanvasView;
    topKey: () => string;
    select: (ids: string[]) => void;
    /** Convert to SmartArt: the words (and their list levels) of the text it replaces. */
    outline?: { items: string[]; levels: number[] };
    /** Convert to SmartArt: the text box or shape it replaces, in that one's place in the order (one undo step). */
    replace?: { id: string; z: string; nextZ: string | null };
    /** Its box was grown for a zoomed-out view (new-item-scale): its words grow with it. */
    fontScale?: number;
  },
): Promise<boolean> {
  const [{ smartArtEngine }, { officeSmartArtSeed }, { DEFAULT_SMARTART_STYLE }] = await Promise.all([
    import("@/lib/office-smartart/remote"),
    import("@/lib/office-smartart/catalog"),
    import("@/lib/office-smartart/model"),
  ]);
  const seed = officeSmartArtSeed(args.layoutId, () => "", "");
  if (!seed) return false;
  const flat = args.outline ?? flattenSmartArt(args.nodes);
  const items = flat.items.length ? flat.items : seed.items;
  const levels = flat.items.length ? flat.levels : seed.levels;
  const { view, box, replace } = args;
  try {
    const answer = await withEngineRetry(() => smartArtEngine("presentation.build", {
      kind: seed.kind,
      items,
      ...(levels ? { levels } : {}),
      ...(seed.assistants && !flat.items.length ? { assistants: seed.assistants } : {}),
      ...(seed.layoutUrn ? { layoutUrn: seed.layoutUrn } : {}),
      bounds: { width: Math.round(view.width * EMU_PER_PX), height: Math.round(view.height * EMU_PER_PX) },
      style: DEFAULT_SMARTART_STYLE,
      geometry: { left: Math.round((box[0] - view.x) * EMU_PER_PX), top: Math.round((box[1] - view.y) * EMU_PER_PX), width: Math.round(box[2] * EMU_PER_PX), height: Math.round(box[3] * EMU_PER_PX) },
    }));
    const laid = answer.nodes as unknown as PresentationBlock[];
    const grow = args.fontScale ?? 1;
    const scaleFonts = grow > 1 ? (await import("@/lib/presentation-slide-size")).scaleSlideSizeBlockFonts : null;
    const members = scaleFonts ? laid.map((member) => scaleFonts(member, grow)) : laid;
    // inserted: on top; converted: where the text stood (between it and the next thing above)
    let key = replace ? keyBetween(replace.z, replace.nextZ) : args.topKey();
    const nextKey = () => {
      const now = key;
      key = keyBetween(key, replace ? replace.nextZ : null);
      return now;
    };
    const ops = smartArtInsertOps(members, view, { kind: seed.kind, layoutUrn: seed.layoutUrn ?? null }, nextKey);
    if (!ops.length || !store.editable) return false;
    if (replace) {
      // the text may have gone (or been changed) while the engine laid the graphic out: nothing then
      const now = store.get(replace.id);
      if (!now || now.z !== replace.z) return false;
      ops.unshift({ op: "delete", id: replace.id });
    }
    store.perform(ops);
    args.select(ops.filter((op) => op.op === "put" && op.kind === "block").map((op) => op.id));
    return true;
  } catch {
    return false;
  }
}

/**
 * Home > Paragraph > Convert to SmartArt on the canvas (PowerPoint's; the deck's rule): the one text box or shape with
 * words in it (presentationBlockConvertsToSmartArt: not a SmartArt's own member, nor in a group) becomes a graphic of
 * the layout picked -- its paragraphs the items, their list levels the outline (smartArtOutlineFromTextBlock), laid out
 * by the shared engine in the text's own box -- standing where the text stood in the order; one undo step. False when
 * the text cannot be converted or nothing came.
 */
export async function convertToDeckSmartArt(
  store: BoardStore,
  id: string,
  args: { layoutId: string; view: CanvasView; select: (ids: string[]) => void },
): Promise<boolean> {
  const element = store.get(id);
  if (!element || element.kind !== "block" || element.group_id || element.data.lock === true || !store.editable) return false;
  const [{ presentationBlockConvertsToSmartArt }, { smartArtOutlineFromTextBlock }] = await Promise.all([
    import("@/lib/presentation-convert-to-smartart"),
    import("@/lib/presentation-conveniences"),
  ]);
  const block = element.data.block as PresentationBlock | undefined;
  if (!block || !presentationBlockConvertsToSmartArt(block)) return false;
  const outline = smartArtOutlineFromTextBlock(block);
  const order = store.order();
  const at = order.indexOf(id);
  const nextZ = at >= 0 && at + 1 < order.length ? (store.get(order[at + 1]!)?.z ?? null) : null;
  return insertDeckSmartArt(store, {
    layoutId: args.layoutId,
    nodes: [],
    box: element.xywh,
    view: args.view,
    topKey: () => keyBetween(element.z, nextZ),
    select: args.select,
    outline: { items: outline.labels, levels: outline.levels },
    replace: { id, z: element.z, nextZ },
  });
}
