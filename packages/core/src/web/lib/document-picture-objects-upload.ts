/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { Extension, type AnyExtension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import type { EditorView } from "@tiptap/pm/view";

import { uploadPagePicture } from "./page-picture-upload";
import { registerDocumentPictureReferences } from "./document-picture-references";
import { notePictureObjectForData } from "./page-picture-objects";
import { SAVED_WITHOUT_HISTORY_META } from "../components/console/editor/native-document/readOnlyTransactionAuthority";

/** A picture smaller than this stays in the page (an icon costs nothing). */
export const DOCUMENT_PICTURE_OBJECT_MIN_CHARS = 16 * 1024;
const CONCURRENT_UPLOADS = 2;
const RETRY_AFTER_MS = 60_000;

/** Upload one `data:` picture; its `mrai-picture:` token, or null. */
export const uploadDocumentPicture = uploadPagePicture;

/** The `data:` pictures of `doc` worth moving out, by their `src`. */
export function documentDataPictures(doc: ProseMirrorNode): Set<string> {
  const found = new Set<string>();
  doc.descendants((node) => {
    const src = (node.attrs as { src?: unknown } | null)?.src;
    if (typeof src === "string" && src.length >= DOCUMENT_PICTURE_OBJECT_MIN_CHARS && src.startsWith("data:image/")) found.add(src);
    return true;
  });
  return found;
}

/** `view`'s nodes whose `src` is a key of `tokens`, renamed to its token. */
function swapPictures(view: EditorView, tokens: ReadonlyMap<string, string>): boolean {
  const tr = view.state.tr;
  view.state.doc.descendants((node, pos) => {
    const src = (node.attrs as { src?: unknown } | null)?.src;
    const token = typeof src === "string" ? tokens.get(src) : undefined;
    if (token) tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: token });
    return true;
  });
  if (!tr.docChanged) return false;
  // Housekeeping, not an edit: undo never brings the bytes back, and the
  // page ledger does not read it as typing at the seams around the picture
  // (corpus R279-D20: the swap of Figure 3's src, 228 positions from a page
  // seam, marked that seam edited; the paragraph was re-cut a row short and
  // kept two rows on its page where Word keeps three). Still the page's to
  // save (SAVED_WITHOUT_HISTORY_META): without it a collaborative page took
  // the swap for maintenance and never saved it -- the window drew the
  
  // 31 KB pasted picture, v3 for 90 s), so the page never left its budget.
  view.dispatch(tr.setMeta("addToHistory", false).setMeta(SAVED_WITHOUT_HISTORY_META, true));
  return true;
}

/** The sha256 (hex) of a `data:` picture's bytes, or null when it cannot be
 * read here. */
export async function dataPictureSha256(dataUrl: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  const match = /^data:[^,]*;base64,(.*)$/s.exec(dataUrl);
  if (!subtle || !match) return null;
  try {
    const binary = atob(match[1]!);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

const PICTURE_TOKEN_PREFIX = "mrai-picture:";

export function createDocumentPictureObjectsExtension(options: {
  getPageId: () => string | undefined;
  upload?: (pageId: string, dataUrl: string) => Promise<string | null>;
  delayMs?: number;
  /** Whether this window may write the page now (its write access is held):
   * a window that may not leaves its pictures as they are. */
  canWrite?: () => boolean;
}): AnyExtension {
  const upload = options.upload ?? uploadDocumentPicture;
  return Extension.create({
    name: "documentPictureObjects",
    addProseMirrorPlugins() {
      const brought = new Set<string>();
      return [
        new Plugin({
          key: new PluginKey("documentPictureObjects"),
          // The `data:` pictures this window's own edits brought (a paste, a
          // drop, a command): only those are moved. A page that already held
          // some when it opened keeps them until a save can say it is
          // housekeeping, not the opener's edit (an autosave version and the
          // calendar's "edited" would name whoever opened it).
          appendTransaction: (transactions, oldState, newState) => {
            const authored = transactions.some((tr) => {
              if (!tr.docChanged || tr.getMeta("addToHistory") === false || tr.getMeta("preventUpdate") === true) return false;
              const sync = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: unknown } | undefined;
              return sync?.isChangeOrigin !== true;
            });
            if (!authored) return null;
            const before = documentDataPictures(oldState.doc);
            for (const src of documentDataPictures(newState.doc)) if (!before.has(src)) brought.add(src);
            return null;
          },
          view: (view) => {
            const tokens = new Map<string, string>();
            const inFlight = new Set<string>();
            const retryAt = new Map<string, number>();
            let timer: ReturnType<typeof setTimeout> | null = null;
            let destroyed = false;
            const schedule = (delay = options.delayMs ?? 800) => {
              if (timer === null && !destroyed) timer = setTimeout(run, delay);
            };
            const retryLater = () => {
              setTimeout(() => { if (!destroyed) schedule(0); }, RETRY_AFTER_MS + 50);
            };
            const run = () => {
              timer = null;
              const pageId = options.getPageId();
              if (destroyed || !pageId || !view.editable || options.canWrite?.() === false) return;
              const wanted = new Set([...documentDataPictures(view.state.doc)].filter((src) => brought.has(src)));
              if (wanted.size === 0) return;
              // Pictures already stored: renamed now (again, if a refused
              // transaction or an Undo brought the `data:` URI back).
              if ([...wanted].some((src) => tokens.has(src))) swapPictures(view, tokens);
              for (const src of wanted) {
                if (inFlight.size >= CONCURRENT_UPLOADS) break;
                if (tokens.has(src) || inFlight.has(src) || (retryAt.get(src) ?? 0) > Date.now()) continue;
                inFlight.add(src);
                void upload(pageId, src)
                  .then(async (token) => {
                    if (!token) { retryAt.set(src, Date.now() + RETRY_AFTER_MS); retryLater(); return; }
                    // Renamed only to the object holding these very bytes:
                    // the token names its object by the sha256 of its bytes.
                    const digest = await dataPictureSha256(src);
                    if (!token.startsWith(PICTURE_TOKEN_PREFIX) || digest === null ||
                        token.slice(PICTURE_TOKEN_PREFIX.length).toLowerCase() !== digest) {
                      retryAt.set(src, Number.POSITIVE_INFINITY);
                      return;
                    }
                    registerDocumentPictureReferences(pageId, { src: token });
                    notePictureObjectForData(src, token);
                    tokens.set(src, token);
                  })
                  .catch(() => { retryAt.set(src, Date.now() + RETRY_AFTER_MS); retryLater(); })
                  .finally(() => { inFlight.delete(src); schedule(0); });
              }
            };
            schedule(options.delayMs ?? 1_500);
            return {
              update: (current, previous) => { if (current.state.doc !== previous.doc) schedule(); },
              destroy: () => { destroyed = true; if (timer !== null) clearTimeout(timer); },
            };
          },
        }),
      ];
    },
  });
}
