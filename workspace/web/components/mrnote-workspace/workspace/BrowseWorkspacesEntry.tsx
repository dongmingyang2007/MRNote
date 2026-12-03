"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

const BrowseWorkspacesDialog = dynamic(() => import("./BrowseWorkspacesDialog"), { ssr: false });
const OPEN_EVENT = "mrai:mrnote-workspace:browse-workspaces";

export function BrowseWorkspacesItem({ className, onDone }: { readonly className?: string; readonly onDone: () => void }) {
  const t = useTranslations("console-notebooks");
  return (
    <button type="button" role="menuitem" className={className} data-testid="office-workspace-browse"
      onClick={() => { onDone(); window.dispatchEvent(new Event(OPEN_EVENT)); }}>
      <span>{t("mrnoteWorkspace.workspace.join.browse")}…</span>
    </button>
  );
}

// One dialog however many switchers are drawn (the sidebar's foot and the home's heading each have one): the first

// overlay took the next press).
const hosts: Array<() => void> = [];

export function BrowseWorkspacesHost({ notebookId }: { readonly notebookId: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const me = () => setOpen(true);
    hosts.push(me);
    const show = () => {
      if (hosts[0] === me) me();
    };
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      window.removeEventListener(OPEN_EVENT, show);
      hosts.splice(hosts.indexOf(me), 1);
    };
  }, []);
  return open ? <BrowseWorkspacesDialog notebookId={notebookId} onClose={() => setOpen(false)} /> : null;
}
