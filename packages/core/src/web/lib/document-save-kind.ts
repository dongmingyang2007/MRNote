/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * Whether a document save holds an edit or housekeeping only.
 *
 * Some changes a window saves are no one's edit: a Like or a comment's
 * materialized id (commentExtension), a pasted `data:` picture moved to the
 * page's picture objects (document-picture-objects-upload), a pasted web
 * picture fetched into the page (documentWebPictures). Each is dispatched kept
 * out of Undo and marked SAVED_WITHOUT_HISTORY_META, published by the legacy
 * room and by the paged canonical bridge alike, and saved through the same
 * PATCH. A save that held nothing else says so (`save_kind: "maintenance"`):
 * the server checks the body against the stored one and then records no
 * automatic version in the saver's name (document_save_maintenance). A save
 * that holds anything authored -- a keystroke, a command, an Undo, a
 * collaborator's change it carries -- is an edit, as every save was before.
 */

import { SAVED_WITHOUT_HISTORY_META } from "../components/console/editor/native-document/readOnlyTransactionAuthority";
import { REBALANCE_META } from "../components/console/editor/native-document/paged/pageRebalanceExtension";

interface TransactionLike {
  readonly docChanged: boolean;
  getMeta(key: string): unknown;
}

/** What one editor update brings to the next save: an authored change,
 * housekeeping only, or neither (a normalization or a layout pass, which
 * says nothing either way). */
export type DocumentUpdateSaveKind = "authored" | "maintenance" | null;

export function documentUpdateSaveKind(
  transaction: TransactionLike | null | undefined,
  appendedTransactions: readonly TransactionLike[] = [],
  options: { readonly history?: boolean; readonly remote?: boolean } = {},
): DocumentUpdateSaveKind {
  const changed = [transaction, ...appendedTransactions].filter(
    (tr): tr is TransactionLike => Boolean(tr?.docChanged),
  );
  if (!changed.length) return null;
  // An Undo/Redo of the canonical bridge, or a collaborator's change the
  // room projected here: never housekeeping.
  if (options.history || options.remote) return "authored";
  if (changed.some((tr) =>
    tr.getMeta(SAVED_WITHOUT_HISTORY_META) !== true &&
    tr.getMeta("addToHistory") !== false &&
    tr.getMeta(REBALANCE_META) !== true)) {
    return "authored";
  }
  return changed.some((tr) => tr.getMeta(SAVED_WITHOUT_HISTORY_META) === true) ? "maintenance" : null;
}

/** The kinds the updates since the last save brought, folded. */
export interface PendingSaveKinds {
  authored: boolean;
  maintenance: boolean;
}

export function foldDocumentUpdateSaveKind(pending: PendingSaveKinds, kind: DocumentUpdateSaveKind): PendingSaveKinds {
  if (kind === "authored" && !pending.authored) return { ...pending, authored: true };
  if (kind === "maintenance" && !pending.maintenance) return { ...pending, maintenance: true };
  return pending;
}

/** The `save_kind` a save made of those updates says: housekeeping only when
 * some came and nothing authored did; otherwise nothing (an edit). */
export function documentSaveKindField(pending: PendingSaveKinds): { save_kind?: "maintenance" } {
  return pending.maintenance && !pending.authored ? { save_kind: "maintenance" } : {};
}

/** Two drafts folded into one save: housekeeping only when both are (a draft
 * with no body says nothing of the body's kind). */
export function mergedDraftSaveKind(
  current: { content_json?: unknown; save_kind?: "maintenance" } | null,
  next: { content_json?: unknown; save_kind?: "maintenance" },
): "maintenance" | undefined {
  if (next.content_json === undefined) return current?.save_kind;
  const currentIsMaintenance = !current || current.content_json === undefined || current.save_kind === "maintenance";
  return currentIsMaintenance && next.save_kind === "maintenance" ? "maintenance" : undefined;
}
