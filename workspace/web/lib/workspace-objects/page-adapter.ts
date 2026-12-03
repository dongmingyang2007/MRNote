/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { addressPage, serializeObjectAddress, type ObjectAddress } from "./address";
import type { ObjectAdapter, ObjectExportFallback, ObjectSnapshot } from "./adapters";
import { objectHref, revealObjectByLocate } from "./references";
import { resolveObject, subscribeObjectChanges } from "./resolve";

export const CARD_SNAPSHOT_HEIGHT = 56;

export async function cardSnapshot(address: ObjectAddress, width: number): Promise<ObjectSnapshot> {
  const resolved = await resolveObject(address);
  const plain = resolved.status === "ok" ? resolved.title || resolved.pageTitle || "" : "";
  return { type: "text", text: plain, plain, version: resolved.version, intrinsic: { width, height: CARD_SNAPSHOT_HEIGHT } };
}

export async function hyperlinkFallback(address: ObjectAddress): Promise<ObjectExportFallback> {
  const resolved = await resolveObject(address);
  const text = resolved.status === "ok" ? resolved.title || resolved.pageTitle || serializeObjectAddress(address) : "";
  return { type: "hyperlink", text, href: objectHref(address) };
}

export const pageObjectAdapter: ObjectAdapter = {
  resolve: (address) => resolveObject(address),
  reveal: async (address, options) => revealObjectByLocate(address, options),
  snapshot: (address, options) => cardSnapshot(address, options.width),
  exportFallback: (address) => hyperlinkFallback(address),
  subscribe: (address, callback) => subscribeObjectChanges(address, callback),
};

/** The page an object lives on, as an address (a mirror's "open original"). */
export function owningPage(address: ObjectAddress): ObjectAddress {
  return addressPage(address);
}
