"use client";




















/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState, type ReactNode } from "react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";

import { PageWorkspaceScopeProvider } from "@/lib/collab/page-writable";
import { resolveNotebookRouteAuthority } from "@/lib/notebook-route-authority";
import { mountWorkspaceFor } from "@/lib/workspace-mounts";

/** What the host page has, as its own window gave it. */
export interface HostPageContext {
  /** The host page's notebook. */
  notebookId: string | null;
  /** The host page's workspace scope (`usePageWorkspaceId()` in the host's tree). */
  workspaceId: string | null;
  /** The host's translations; absent, the mounted tree gets none from here. */
  intl?: { locale: string; messages: AbstractIntlMessages; timeZone?: string } | null;
}

/**
 * The workspace scope of the notebook `notebookId` for a tree mounted in
 * `host`: the host's own when the object is in the host's notebook, else the
 * notebook's mount as a window opening it would resolve it (the cached mount
 * at once, the route authority's answer when it comes).
 */
export function ObjectMountScope({ notebookId, host, children }: { notebookId: string; host: HostPageContext; children: ReactNode }) {
  const same = !!host.notebookId && host.notebookId.toLowerCase() === notebookId.toLowerCase();
  const own = same ? host.workspaceId : null;
  const [resolved, setResolved] = useState<string | null>(() => own ?? mountWorkspaceFor(notebookId));
  useEffect(() => {
    if (own) {
      setResolved(own);
      return undefined;
    }
    let active = true;
    void resolveNotebookRouteAuthority(notebookId)
      .then((authority) => {
        if (active) setResolved(authority.workspaceId);
      })
      .catch(() => {
        // The cached mount, if any, stands; with none the editor stays read-only, as an unresolved window does.
      });
    return () => {
      active = false;
    };
  }, [notebookId, own]);
  return <PageWorkspaceScopeProvider workspaceId={own ?? resolved}>{children}</PageWorkspaceScopeProvider>;
}

/** `children` with the page-level providers a window gives its editor (see the header). */
export function withObjectMountContext(host: HostPageContext, object: { notebookId: string }, children: ReactNode): ReactNode {
  const scoped = (
    <ObjectMountScope notebookId={object.notebookId} host={host}>
      {children}
    </ObjectMountScope>
  );
  if (!host.intl) return scoped;
  return (
    <NextIntlClientProvider locale={host.intl.locale} messages={host.intl.messages} timeZone={host.intl.timeZone}>
      {scoped}
    </NextIntlClientProvider>
  );
}
