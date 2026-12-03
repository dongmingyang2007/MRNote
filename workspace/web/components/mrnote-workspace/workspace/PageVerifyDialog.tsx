"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiDelete, apiGet, apiPut } from "@/lib/api";

import styles from "./PageAnalyticsDialog.module.css";

interface Verification {
  readonly verified: boolean;
  readonly lapsed?: boolean;
  readonly owner?: { id: string; name: string } | null;
  readonly verified_by?: { id: string; name: string } | null;
  readonly expires_at?: string | null;
}

const SPANS = [7, 30, 90, 0] as const;

export default function PageVerifyDialog({ pageId, onClose }: { readonly pageId: string; readonly onClose: () => void }) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const [state, setState] = useState<Verification | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const base = `/api/v1/mrnote-workspace/pages/${encodeURIComponent(pageId)}/verification`;
  useEffect(() => {
    void apiGet<Verification>(base).then(setState, () => setFailed(t("mrnoteWorkspace.workspace.trash.failed")));
  }, [base, t]);
  const verify = (days: number) =>
    void apiPut<Verification>(base, { days: days || null }).then(setState, (error: { status?: number }) =>
      setFailed(error?.status === 403 ? t("mrnoteWorkspace.workspace.verify.forbidden") : t("mrnoteWorkspace.workspace.trash.failed")));
  const remove = () => void apiDelete<Verification>(base).then(() => setState({ verified: false }), () => setFailed(t("mrnoteWorkspace.workspace.trash.failed")));
  const until = state?.expires_at ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(state.expires_at)) : null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={styles.dialog} data-testid="page-verify">
        <DialogHeader>
          <DialogTitle>{t("mrnoteWorkspace.workspace.verify.title")}</DialogTitle>
          <DialogDescription>
            {state?.verified
              ? `${t("mrnoteWorkspace.workspace.quickFind.verified")}${state.verified_by?.name ? ` · ${state.verified_by.name}` : ""}${until ? ` · ${t("mrnoteWorkspace.workspace.verify.until", { date: until })}` : ""}`
              : state?.lapsed ? t("mrnoteWorkspace.workspace.verify.lapsed") : t("mrnoteWorkspace.workspace.verify.none")}
          </DialogDescription>
        </DialogHeader>
        {failed ? <p className={styles.note} role="alert">{failed}</p> : null}
        <div className={styles.totals} role="group" aria-label={t("mrnoteWorkspace.workspace.verify.title")}>
          {SPANS.map((days) => (
            <button key={days} type="button" className={styles.spanButton} data-testid={`page-verify-${days || "always"}`} onClick={() => verify(days)}>
              {days ? t("mrnoteWorkspace.workspace.verify.days", { days: String(days) }) : t("mrnoteWorkspace.workspace.verify.always")}
            </button>
          ))}
        </div>
        {state?.verified || state?.lapsed ? (
          <button type="button" className={styles.spanButton} data-testid="page-verify-remove" onClick={remove}>{t("mrnoteWorkspace.workspace.verify.remove")}</button>
        ) : null}
        <p className={styles.note}>{t("mrnoteWorkspace.workspace.verify.hint")}</p>
      </DialogContent>
    </Dialog>
  );
}
