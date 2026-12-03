/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
interface MeasurableNode {
  type: { name: string };
  attrs: Record<string, unknown>;
  descendants?: (visit: (node: MeasurableNode) => boolean | void) => void;
}

interface MeasurableEditor {
  state?: { doc?: { descendants: (visit: (node: MeasurableNode, pos: number) => boolean) => void } };
  view?: { nodeDOM: (pos: number) => Node | null };
}

const EMBEDS = new Set(["mrMirror", "mrCoedit"]);
/** Blocks of ours that are not embeds but leave as words of another height than they have here: their box goes too,
 *  with the editor's text line and their own margins (the server gives their words that room). */
const ROW_BLOCKS = new Set(["mrButton", "mrMeetingNotes"]);
const CHIPS = new Set(["mrLink", "mrLiveField", "mrMention"]);
const TEXT_BLOCKS = new Set(["paragraph", "heading"]);

function holdsChip(node: MeasurableNode): boolean {
  let found = false;
  node.descendants?.((child) => {
    if (CHIPS.has(child.type.name)) found = true;
    return !found;
  });
  return found;
}

const px = (value: string | undefined): number => {
  const number = Number.parseFloat(value ?? "");
  return Number.isFinite(number) ? Math.round(number * 10) / 10 : 0;
};
/** At most this many blocks are measured and sent (the API keeps as many). */
const MAX_BOXES = 2000;

export type EmbedBoxes = Record<string, { width: number; height: number; line?: number; mt?: number; mb?: number }>;

/** The boxes of the embeds of page `pageId` in the windows showing it, or null when none is laid out. */
export function measuredEmbedBoxes(pageId: string, root: ParentNode | null = typeof document === "undefined" ? null : document): EmbedBoxes | null {
  if (!root || !pageId) return null;
  const out: EmbedBoxes = {};
  let count = 0;
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(pageId) : pageId.replace(/["\\]/g, "\\$&");
  for (const host of root.querySelectorAll(`[data-page-id="${escaped}"]`)) {
    for (const element of host.querySelectorAll(".ProseMirror")) {
      // the document's own editor, not one mounted in a block (a synced block, a database view)
      if (element.closest(".mr-object__body, .mr-object")) continue;
      const editor = (element as HTMLElement & { editor?: MeasurableEditor }).editor;
      const doc = editor?.state?.doc;
      const view = editor?.view;
      if (!doc || !view) continue;
      // the editor's text line (a plain paragraph's), for a block whose words leave as one line of it
      const plain = [...element.querySelectorAll<HTMLElement>(":scope p")].find((p) => !p.closest(".mr-object, .mr-meeting, li, td, th"));
      const line = plain ? px(getComputedStyle(plain).lineHeight) : 0;
      doc.descendants((node, pos) => {
        if (count >= MAX_BOXES) return false;
        const name = node.type.name;
        const row = ROW_BLOCKS.has(name) || (TEXT_BLOCKS.has(name) && holdsChip(node));
        if (!EMBEDS.has(name) && !row) return !TEXT_BLOCKS.has(name);
        const id = node.attrs.block_id;
        const dom = view.nodeDOM(pos);
        if (typeof id === "string" && id && !(id in out) && dom instanceof HTMLElement && dom.offsetWidth > 0 && dom.offsetHeight > 0) {
          if (!row) {
            out[id] = { width: dom.offsetWidth, height: dom.offsetHeight };
            count += 1;
          } else {
            const style = getComputedStyle(dom);
            const own = TEXT_BLOCKS.has(name) ? px(style.lineHeight) : line;
            if (own >= 8) {
              out[id] = { width: dom.offsetWidth, height: dom.offsetHeight, line: own, mt: px(style.marginTop), mb: px(style.marginBottom) };
              count += 1;
            }
          }
        }
        return false;
      });
    }
  }
  return count ? out : null;
}

/** The longest picture sent for one block (data URL characters) and for all of them: a Word export's body stays small. */
const MAX_PICTURE_CHARS = 2_000_000;
const MAX_PICTURES_CHARS = 10_000_000;

export type EmbedPictures = Record<string, { src: string; width: number; height: number }>;

/** A data URL of what `element` shows (an image, a canvas), or null when it cannot be read here (another origin's
 *  picture, a tainted canvas, one too large). */
async function pictureOf(element: HTMLImageElement | HTMLCanvasElement): Promise<string | null> {
  try {
    if (element instanceof HTMLCanvasElement) return element.toDataURL("image/png");
    const src = element.currentSrc || element.src;
    if (src.startsWith("data:image/")) return src;
    if (!src.startsWith("blob:") && new URL(src, window.location.href).origin !== window.location.origin) return null;
    const blob = await (await fetch(src)).blob();
    if (!/^image\/(png|jpeg|webp)$/u.test(blob.type) || blob.size > (MAX_PICTURE_CHARS * 3) / 4) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}







export async function drawnEmbedPictures(pageId: string, root: ParentNode | null = typeof document === "undefined" ? null : document): Promise<EmbedPictures | null> {
  if (!root || !pageId) return null;
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(pageId) : pageId.replace(/["\\]/g, "\\$&");
  const found: Array<[string, HTMLImageElement | HTMLCanvasElement, number, number]> = [];
  for (const host of root.querySelectorAll(`[data-page-id="${escaped}"]`)) {
    for (const element of host.querySelectorAll(".ProseMirror")) {
      if (element.closest(".mr-object__body, .mr-object")) continue;
      const editor = (element as HTMLElement & { editor?: MeasurableEditor }).editor;
      const doc = editor?.state?.doc;
      const view = editor?.view;
      if (!doc || !view) continue;
      doc.descendants((node, pos) => {
        if (!EMBEDS.has(node.type.name)) return true;
        const id = node.attrs.block_id;
        const dom = view.nodeDOM(pos);
        const body = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>(".mr-object__body") : null;
        if (typeof id !== "string" || !body || body.offsetWidth < 8 || body.offsetHeight < 8) return false;
        const area = body.offsetWidth * body.offsetHeight;
        const picture = [...body.querySelectorAll<HTMLImageElement | HTMLCanvasElement>("img, canvas")].find((candidate) => {
          const shown = candidate.getBoundingClientRect();
          const whole = body.getBoundingClientRect();
          // (one picture filling the body: the block shows it, not words or a view around it)
          return shown.width * shown.height >= 0.8 * whole.width * whole.height && (candidate instanceof HTMLCanvasElement || candidate.complete);
        });
        if (picture && area > 0) found.push([id, picture, body.offsetWidth, body.offsetHeight]);
        return false;
      });
    }
  }
  const out: EmbedPictures = {};
  let total = 0;
  for (const [id, element, width, height] of found) {
    const src = await pictureOf(element);
    if (!src || src.length > MAX_PICTURE_CHARS || total + src.length > MAX_PICTURES_CHARS) continue;
    out[id] = { src, width, height };
    total += src.length;
  }
  return Object.keys(out).length ? out : null;
}
