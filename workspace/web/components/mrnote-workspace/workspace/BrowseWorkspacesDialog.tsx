"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import { apiGet, apiPost, apiPut } from "@/lib/api";

import { notebookSheetStyles as sheet } from "@/components/notebook/NotebookSheet";

import styles from "./PageAnalyticsDialog.module.css";
import { Select, Switch } from "@/components/ui/FieldControls";

interface OpenWorkspace {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly members: number;
  readonly joined: boolean;
}

interface Joining {
  readonly open_to_join: boolean;
  readonly default_for_new_members: boolean;
  readonly join_role: "viewer" | "editor";
  readonly can_manage?: boolean;
}




export function WorkspaceJoiningSettings({ notebookId, look = "dialog" }: { readonly notebookId: string; readonly look?: "dialog" | "share" }) {
  const t = useTranslations("console-notebooks");
  const [state, setState] = useState<Joining | null>(null);
  const base = `/api/v1/mrnote-workspace/notebooks/${encodeURIComponent(notebookId)}/joining`;
  useEffect(() => {
    void apiGet<Joining>(base).then(setState, () => undefined);
  }, [base]);
  if (!state || !state.can_manage) return null;
  const change = (patch: Partial<Joining>) => {
    setState({ ...state, ...patch });
    void apiPut<Joining>(base, patch).then((answer) => setState({ ...answer, can_manage: true }), () => setState(state));
  };
  const rows = (
    <div data-testid="workspace-joining-settings" className={look === "share" ? styles.shareRows : undefined}>
      <label className={styles.switchRow}>
        <span><strong>{t("mrnoteWorkspace.workspace.join.open")}</strong><span className={styles.muted}>{t("mrnoteWorkspace.workspace.join.openHint")}</span></span>
        <Switch checked={state.open_to_join} data-testid="workspace-joining-open" onChange={(event) => change({ open_to_join: event.target.checked })} />
      </label>
      <label className={styles.switchRow}>
        <span><strong>{t("mrnoteWorkspace.workspace.join.default")}</strong><span className={styles.muted}>{t("mrnoteWorkspace.workspace.join.defaultHint")}</span></span>
        <Switch checked={state.default_for_new_members} data-testid="workspace-joining-default" onChange={(event) => change({ default_for_new_members: event.target.checked })} />
      </label>
      <label className={styles.switchRow}>
        <span><strong>{t("mrnoteWorkspace.workspace.join.role")}</strong></span>
        <Select value={state.join_role} onChange={(event) => change({ join_role: event.target.value === "viewer" ? "viewer" : "editor" })}>
          <option value="editor">{t("mrnoteWorkspace.workspace.join.editor")}</option>
          <option value="viewer">{t("mrnoteWorkspace.workspace.join.viewer")}</option>
        </Select>
      </label>
    </div>
  );
  if (look === "dialog") return rows;
  return (
    <section className={sheet.group} data-testid="office-share-who-can-join">
      <h3 className={sheet.groupLabel}>{t("mrnoteWorkspace.workspace.join.whoCanJoin")}</h3>
      <div className={sheet.card}>{rows}</div>
    </section>
  );
}

export default function BrowseWorkspacesDialog({ notebookId, onClose }: { readonly notebookId?: string | null; readonly onClose: () => void }) {
  const t = useTranslations("console-notebooks");
  const router = useRouter();
  const [items, setItems] = useState<OpenWorkspace[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // a list that could not be read, or a join the server refused, says so: an empty list read as "none open"
  // and a refused Join only flickered
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    void apiGet<{ notebooks?: OpenWorkspace[] }>("/api/v1/mrnote-workspace/notebooks/browse").then(
      (answer) => setItems(answer.notebooks ?? []),
      () => { setItems([]); setFailed(true); },
    );
  }, []);
  useEffect(() => load(), [load]);
  const open = (id: string) => {
    onClose();
    router.push(`/app/notebooks/${encodeURIComponent(id)}`);
  };
  const join = (id: string) => {
    setBusy(id);
    setFailed(false);
    void apiPost(`/api/v1/mrnote-workspace/notebooks/${encodeURIComponent(id)}/join`, {}).then(() => load(), () => setFailed(true)).finally(() => setBusy(null));
  };
  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent className={styles.dialog} data-testid="workspace-browse">
        <DialogHeader>
          <DialogTitle>{t("mrnoteWorkspace.workspace.join.browse")}</DialogTitle>
          <DialogDescription>{t("mrnoteWorkspace.workspace.join.browseHint")}</DialogDescription>
        </DialogHeader>
        {items === null ? <div className={styles.loading} aria-busy="true" /> : null}
        {items && items.length === 0 && !failed ? <p className={styles.note}>{t("mrnoteWorkspace.workspace.join.none")}</p> : null}
        {failed ? <p className={styles.note} role="alert" data-testid="workspace-browse-failed">{t("mrnoteWorkspace.workspace.trash.failed")}</p> : null}
        <ul className={styles.people}>
          {(items ?? []).map((item) => (
            <li key={item.id} data-testid="workspace-browse-item">
              <span>
                <strong>{item.title || t("mrnoteWorkspace.workspace.auto.untitled")}</strong>{" "}
                <span className={styles.muted}>{t("mrnoteWorkspace.workspace.join.members", { count: String(item.members) })}</span>
              </span>
              {item.joined ? (
                <button type="button" className={styles.spanButton} onClick={() => open(item.id)}>{t("mrnoteWorkspace.workspace.auto.openButton")}</button>
              ) : (
                <button type="button" className={styles.spanButton} disabled={busy === item.id} data-testid="workspace-browse-join" onClick={() => join(item.id)}>{t("mrnoteWorkspace.workspace.join.join")}</button>
              )}
            </li>
          ))}
        </ul>
        {notebookId ? <WorkspaceJoiningSettings notebookId={notebookId} /> : null}
      </DialogContent>
    </Dialog>
  );
}
