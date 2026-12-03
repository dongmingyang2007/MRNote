/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiGet, apiPost } from "@/lib/api";
import { getApiHttpBaseUrl } from "@/lib/env";
import { toast } from "@/hooks/use-toast";

import { publicLinkUrl } from "@/lib/public-links";
import { serializeObjectAddress, type ObjectAddress } from "./address";
import { registerInsertItems, type InsertContext, type InsertItem } from "./insert-registry";

interface PublishAnswer {
  status: string;
  published?: boolean;
  created?: boolean;
  /** The published page's static rendering (for search engines). */
  url?: string | null;
  /** The public link's code: `/p/<code>`. */
  code?: string | null;
  allow_copy?: boolean;
}

/** The link to share: the public link, or (a server before public links) the static page. */
export function publishedLink(answer: PublishAnswer): string | null {
  if (answer.code) return publicLinkUrl(answer.code);
  return answer.url ? publishedPageUrl(answer.url) : null;
}

function pageOnly(address: ObjectAddress): string {
  return serializeObjectAddress({ notebookId: address.notebookId, pageId: address.pageId });
}

export function publishedPageUrl(path: string): string {
  
  if (/^https?:\/\//u.test(path)) return path;
  // The API's own address when the browser talks to it directly; else this
  // site's (which passes /api through to it): a link to paste anywhere needs one.
  const base = getApiHttpBaseUrl().replace(/\/$/, "") || (typeof window !== "undefined" ? window.location.origin : "");
  return `${base}${path}`;
}

export async function publishState(page: ObjectAddress): Promise<PublishAnswer> {
  return apiGet<PublishAnswer>(`/api/v1/objects/publish?address=${encodeURIComponent(pageOnly(page))}`);
}

/** Publish the page (or get the link it already has). The two labels are printed for what the web page may not show. */
export async function publishPage(page: ObjectAddress, labels: { no_access: string; deleted: string }): Promise<PublishAnswer> {
  return apiPost<PublishAnswer>("/api/v1/objects/publish", { address: pageOnly(page), labels });
}

export async function unpublishPage(page: ObjectAddress): Promise<PublishAnswer> {
  return apiPost<PublishAnswer>("/api/v1/objects/unpublish", { address: pageOnly(page) });
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type Translate = (key: string) => string;

/** Publish a page and copy its link, with the outcome as a toast (the `/` item's and the page menu's action). */
export async function publishWithToast(page: ObjectAddress, translate: Translate): Promise<boolean> {
  try {
    const answer = await publishPage(page, {
      no_access: translate("mrnoteWorkspace.object.forbidden"),
      deleted: translate("mrnoteWorkspace.object.deleted"),
    });
    const url = answer.status === "ok" ? publishedLink(answer) : null;
    if (!url) {
      toast({ title: translate("mrnoteWorkspace.publish.failed") });
      return false;
    }
    const copied = await copy(url);
    toast({ title: translate(copied ? "mrnoteWorkspace.publish.published" : "mrnoteWorkspace.publish.publishedNoCopy"), description: url });
    return true;
  } catch {
    toast({ title: translate("mrnoteWorkspace.publish.failed") });
    return false;
  }
}

/** Stop publishing a page, with the outcome as a toast. */
export async function unpublishWithToast(page: ObjectAddress, translate: Translate): Promise<boolean> {
  try {
    const answer = await unpublishPage(page);
    toast({ title: translate(answer.status === "ok" ? "mrnoteWorkspace.publish.unpublished" : "mrnoteWorkspace.publish.failed") });
    return answer.status === "ok";
  } catch {
    toast({ title: translate("mrnoteWorkspace.publish.failed") });
    return false;
  }
}

async function runPublish(context: InsertContext): Promise<void> {
  await publishWithToast(context.host, (key) => context.translate(key));
}

async function runUnpublish(context: InsertContext): Promise<void> {
  await unpublishWithToast(context.host, (key) => context.translate(key));
}

const SURFACES = ["document", "spreadsheet", "presentation", "pdf", "code", "ink", "database"] as const;

export const PUBLISH_INSERT_ITEMS: readonly InsertItem[] = [
  {
    id: "workspace.publish",
    group: "page",
    labelKey: "mrnoteWorkspace.publish.title",
    descriptionKey: "mrnoteWorkspace.publish.hint",
    icon: "link",
    keywords: ["publish", "web", "share", "public", "link", "site", "发布", "网页", "分享", "公开", "链接", "fabu", "gongkai", "lianjie"],
    surfaces: SURFACES,
    run: runPublish,
  },
  {
    id: "workspace.unpublish",
    group: "page",
    labelKey: "mrnoteWorkspace.publish.unpublish",
    descriptionKey: "mrnoteWorkspace.publish.unpublishHint",
    icon: "link",
    keywords: ["unpublish", "stop", "private", "remove link", "取消发布", "停止发布", "取消公开", "quxiao", "tingzhi"],
    surfaces: SURFACES,
    run: runUnpublish,
  },
];

let registered = false;

export function registerPublishItems(): void {
  if (registered) return;
  registered = true;
  registerInsertItems(PUBLISH_INSERT_ITEMS);
}
