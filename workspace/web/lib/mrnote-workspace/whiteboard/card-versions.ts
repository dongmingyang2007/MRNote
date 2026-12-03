/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { parseObjectAddress } from "@/lib/workspace-objects/address";
import { resolveObject } from "@/lib/workspace-objects/resolve";
import { PAGE_REMOTE_SAVED_EVENT } from "@/lib/notebook-events";

/** After a page is told changed, its editors' caches read it again before the card does. */
const REREAD_AFTER_MS = 1200;

export const CARD_VERSION_CHECK_MS = 10_000;

interface Watch {
  address: string;
  inSight(): boolean;
  changed(): void;
  version?: string | null;
}

const watches = new Set<Watch>();
let timer: ReturnType<typeof setInterval> | null = null;
let checking = false;

async function check(): Promise<void> {
  if (checking || typeof document === "undefined" || document.visibilityState !== "visible") return;
  const due = [...watches].filter((watch) => watch.inSight());
  if (!due.length) return;
  checking = true;
  try {
    const answers = await resolveObjectsFresh(due.map((watch) => watch.address));
    const told = new Set<string>();
    due.forEach((watch, index) => {
      const answer = answers[index];
      const now = answer?.status === "ok" ? answer.version ?? null : null;
      if (watch.version !== undefined && now !== watch.version && watches.has(watch)) {
        const address = parseObjectAddress(watch.address);
        if (address && !told.has(address.pageId)) {
          told.add(address.pageId);
          // (a database object's version is "<page content version>.<data revision>": the page's part is what views compare)
          const contentVersion = Number(String(now ?? "").split(".")[0]);
          window.dispatchEvent(
            new CustomEvent(PAGE_REMOTE_SAVED_EVENT, {
              detail: { pageId: address.pageId, notebookId: address.notebookId, at: Date.now(), catalogue: true, ...(Number.isFinite(contentVersion) ? { contentVersion } : {}) },
            }),
          );
        }
        setTimeout(() => watches.has(watch) && watch.changed(), REREAD_AFTER_MS);
      }
      watch.version = now;
    });
  } finally {
    checking = false;
  }
}

/** Fresh answers (past the 30 s cache): asked in the same moment, resolve.ts sends them as one request. */
function resolveObjectsFresh(addresses: string[]) {
  return Promise.all(addresses.map((address) => resolveObject(address, { fresh: true })));
}

const onVisible = () => {
  if (document.visibilityState === "visible") void check();
};

/** Watch one card's object; returns the end of the watch. */
export function watchCardVersion(watch: Omit<Watch, "version">): () => void {
  const entry: Watch = { ...watch };
  watches.add(entry);
  if (!timer && typeof window !== "undefined") {
    timer = setInterval(() => void check(), CARD_VERSION_CHECK_MS);
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    watches.delete(entry);
    if (!watches.size && timer) {
      clearInterval(timer);
      timer = null;
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

/** For tests. */
export function checkCardVersionsNow(): Promise<void> {
  return check();
}
