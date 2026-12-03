/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { pageAddress, parseObjectAddress, serializeObjectAddress } from "./address";
import type { MentionProvider } from "./mention-registry";

const pageList = async (notebookId: string) => {
  const [{ getSharedWikiLinkPageListCache }, { notebookSDK }] = await Promise.all([
    import("@/components/console/editor/wikiLinkPageListCache"),
    import("@/lib/notebook-sdk"),
  ]);
  return getSharedWikiLinkPageListCache(async (id) => {
    const list = await notebookSDK.listPages(id);
    return list.items.map((page) => ({ id: page.id, title: page.title || "" }));
  }).get(notebookId);
};

/** Pages of the notebook, by title. */
export const pageMentionProvider: MentionProvider = {
  id: "core.pages",
  kind: "page",
  labelKey: "mrnoteWorkspace.mention.groupPages",
  order: 10,
  async search(context) {
    const pages = await pageList(context.host.notebookId);
    return pages
      .filter((page) => page.id !== context.host.pageId)
      .map((page) => ({
        id: page.id,
        kind: "page" as const,
        label: page.title || context.translate("mrnoteWorkspace.object.untitled"),
        icon: "page",
        insertion: { type: "reference" as const, address: serializeObjectAddress(pageAddress(context.host.notebookId, page.id)), title: page.title || "" },
      }));
  },
};

/** People who can open this page. */
export const personMentionProvider: MentionProvider = {
  id: "core.people",
  kind: "person",
  labelKey: "mrnoteWorkspace.mention.groupPeople",
  order: 20,
  ranked: true,
  async search(context) {
    const { fetchMentionCandidates } = await import("@/lib/comment-mentions");
    const page = await fetchMentionCandidates(context.host.pageId, context.query, { limit: 8, signal: context.signal });
    return page.items.map((person) => ({
      id: person.userId,
      kind: "person" as const,
      label: person.displayName,
      detail: person.email ?? undefined,
      icon: "person",
      insertion: { type: "person" as const, userId: person.userId, name: person.displayName },
    }));
  },
};

/** An object address typed or pasted after `@`. */
export const addressMentionProvider: MentionProvider = {
  id: "core.address",
  kind: "object",
  labelKey: "mrnoteWorkspace.mention.groupObjects",
  order: 5,
  ranked: true,
  async search(context) {
    const address = parseObjectAddress(context.query.trim());
    if (!address) return [];
    const { resolveObject } = await import("./resolve");
    const resolved = await resolveObject(address);
    if (resolved.status !== "ok") return [];
    return [
      {
        id: resolved.address,
        kind: "object" as const,
        label: resolved.title || context.translate("mrnoteWorkspace.object.untitled"),
        detail: resolved.pageTitle && resolved.pageTitle !== resolved.title ? resolved.pageTitle : undefined,
        icon: resolved.icon,
        insertion: { type: "reference" as const, address: resolved.address, title: resolved.title },
      },
    ];
  },
};

export const CORE_MENTION_PROVIDERS: readonly MentionProvider[] = [addressMentionProvider, pageMentionProvider, personMentionProvider];
