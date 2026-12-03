/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * The repairs an import made to open a damaged Office file (the server's
 * `office_package_repair`: page `content_json.importRepairs`, resource
 * `metadata_json.import_repairs`), in the shape of a spreadsheet repair log:
 * "Removed Part: /xl/styles.xml (XML error ...)".
 */
export type ImportRepairAction = "removed_part" | "replaced_part" | "removed_records" | "repaired_records";

export interface ImportRepair {
  part: string;
  action: ImportRepairAction;
  detail: string;
}

const ACTIONS = new Set<ImportRepairAction>(["removed_part", "replaced_part", "removed_records", "repaired_records"]);
const MAX_REPAIRS = 64;

export function readImportRepairs(value: unknown): ImportRepair[] {
  if (!Array.isArray(value)) return [];
  const repairs: ImportRepair[] = [];
  for (const entry of value.slice(0, MAX_REPAIRS)) {
    if (!entry || typeof entry !== "object") continue;
    const { part, action, detail } = entry as Record<string, unknown>;
    if (typeof action !== "string" || !ACTIONS.has(action as ImportRepairAction)) continue;
    repairs.push({
      part: typeof part === "string" ? part.slice(0, 300) : "",
      action: action as ImportRepairAction,
      detail: typeof detail === "string" ? detail.slice(0, 600) : "",
    });
  }
  return repairs;
}

/** One line of the log: "<Action>: <part> (<detail>)". */
export function importRepairLine(repair: ImportRepair, actionLabel: string): string {
  const where = repair.part ? ` ${repair.part}` : "";
  const why = repair.detail ? ` (${repair.detail})` : "";
  return `${actionLabel}:${where}${why}`;
}

/** Identifies one report (a later import with other repairs shows again). */
export function importRepairsFingerprint(repairs: readonly ImportRepair[]): string {
  const text = JSON.stringify(repairs);
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16_777_619);
  return `${repairs.length}:${(hash >>> 0).toString(16)}`;
}

/** How long, after a deck read in parts has its last slides, its report is waited for. */
export const IMPORT_REPAIRS_FOLLOW_MS = 60_000;
/** At most this many page reads for it (one at once; the last part's save notices come close together). */
export const IMPORT_REPAIRS_FOLLOW_READS = 3;

/**
 * The Open and Repair report of a deck read in parts, followed once its last
 * slides have come: the whole reading writes it into the body in a commit of
 * its own after the last part (server `deck_progressive_import.finish_body`,
 * then its page-saved notice), so the read the window made when it opened the
 * page early had none, and the import's own window said nothing until it was
 * opened again (e2e10 corrupt). Reads the page now (the notice may have come
 * before the window saw the last part) and again on each page-saved notice of
 * it, until the report is there, `maxReads` reads are spent or `windowMs` has
 * passed. Answers the function that stops following.
 */
export function followImportRepairs(options: {
  pageId: string;
  read: () => Promise<unknown>;
  onRepairs: (repairs: ImportRepair[], page: Record<string, unknown>) => void;
  savedEvent: string;
  windowMs?: number;
  maxReads?: number;
}): () => void {
  const { pageId, read, onRepairs, savedEvent } = options;
  const maxReads = options.maxReads ?? IMPORT_REPAIRS_FOLLOW_READS;
  let stopped = false;
  let reads = 0;
  let reading = false;
  let again = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener(savedEvent, onSaved);
  };
  const readOnce = async () => {
    if (stopped) return;
    if (reading) {
      again = true;
      return;
    }
    if (reads >= maxReads) {
      stop();
      return;
    }
    reading = true;
    reads += 1;
    try {
      const page = await read();
      if (stopped || !page || typeof page !== "object") return;
      const record = page as Record<string, unknown>;
      if (record.id !== pageId) return;
      const content = record.content_json;
      const repairs = readImportRepairs(content && typeof content === "object" ? (content as Record<string, unknown>).importRepairs : null);
      if (repairs.length) {
        stop();
        onRepairs(repairs, record);
      }
    } catch {
      // the next notice reads again
    } finally {
      reading = false;
      if (again && !stopped) {
        again = false;
        void readOnce();
      } else if (reads >= maxReads) {
        stop();
      }
    }
  };
  const onSaved = (event: Event) => {
    const detail = (event as CustomEvent<{ pageId?: string; allPages?: boolean }>).detail;
    if (detail?.allPages === true || detail?.pageId === pageId) void readOnce();
  };
  const timer = window.setTimeout(stop, options.windowMs ?? IMPORT_REPAIRS_FOLLOW_MS);
  window.addEventListener(savedEvent, onSaved);
  void readOnce();
  return stop;
}
