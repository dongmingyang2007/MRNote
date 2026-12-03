"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiGet } from "@/lib/api";
import { usePageViewsRecorded } from "@/lib/mrnote-workspace/workspace/page-views-preference";

import styles from "./PageAnalyticsDialog.module.css";
import { Switch } from "@/components/ui/FieldControls";

interface Analytics {
  readonly days: ReadonlyArray<{ day: string; views: number; viewers: number }>;
  readonly total_views: number;
  readonly unique_viewers: number;
  readonly viewers: ReadonlyArray<{ user_id: string; name: string; views: number; last_at: string }>;
  readonly editors: ReadonlyArray<{ user_id: string; name: string; last_at: string }>;
}

export function PageViewsSwitch() {
  const t = useTranslations("console-notebooks");
  const { on, set } = usePageViewsRecorded();
  return (
    <label className={styles.switchRow}>
      <span>
        <strong>{t("mrnoteWorkspace.workspace.analytics.record")}</strong>
        <span className={styles.muted}>{t("mrnoteWorkspace.workspace.analytics.recordHint")}</span>
      </span>
      <Switch checked={on !== false} disabled={on === null} data-testid="page-analytics-record"
        aria-label={t("mrnoteWorkspace.workspace.analytics.record")} onChange={(event) => void set(event.target.checked)} />
    </label>
  );
}

export default function PageAnalyticsDialog({ pageId, title, onClose }: { readonly pageId: string; readonly title?: string | null; readonly onClose: () => void }) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const [data, setData] = useState<Analytics | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "forbidden" | "failed">("loading");
  useEffect(() => {
    let live = true;
    apiGet<Analytics>(`/api/v1/mrnote-workspace/pages/${encodeURIComponent(pageId)}/analytics`)
      .then((answer) => { if (live) { setData(answer); setState("ready"); } })
      .catch((error: { status?: number }) => live && setState(error?.status === 403 ? "forbidden" : "failed"));
    return () => { live = false; };
  }, [pageId]);
  const most = Math.max(1, ...(data?.days ?? []).map((day) => day.views));
  const when = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const dayLabel = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={styles.dialog} data-testid="page-analytics">
        <DialogHeader>
          <DialogTitle>{t("mrnoteWorkspace.workspace.analytics.title")}</DialogTitle>
          <DialogDescription>{title ?? ""}</DialogDescription>
        </DialogHeader>
        {state === "loading" ? <div className={styles.loading} aria-busy="true" /> : null}
        {state === "forbidden" ? <p className={styles.note}>{t("mrnoteWorkspace.workspace.analytics.forbidden")}</p> : null}
        {state === "failed" ? <p className={styles.note} role="alert">{t("mrnoteWorkspace.workspace.trash.failed")}</p> : null}
        {data && state === "ready" ? (
          <>
            <div className={styles.totals}>
              <span><strong data-testid="page-analytics-views">{data.total_views}</strong>{t("mrnoteWorkspace.workspace.analytics.views")}</span>
              <span><strong data-testid="page-analytics-viewers">{data.unique_viewers}</strong>{t("mrnoteWorkspace.workspace.analytics.viewers")}</span>
              <span className={styles.muted}>{t("mrnoteWorkspace.workspace.analytics.last30")}</span>
            </div>
            <div className={styles.chart} role="img" aria-label={t("mrnoteWorkspace.workspace.analytics.last30")}>
              {data.days.map((day) => (
                <span key={day.day} className={styles.bar} style={{ height: `${Math.max(2, (day.views / most) * 100)}%` }}
                  data-empty={day.views === 0 || undefined} title={`${dayLabel.format(new Date(`${day.day}T00:00:00`))} · ${day.views}`} />
              ))}
            </div>
            <h3 className={styles.heading}>{t("mrnoteWorkspace.workspace.analytics.whoViewed")}</h3>
            {data.viewers.length === 0 ? <p className={styles.note}>{t("mrnoteWorkspace.workspace.analytics.none")}</p> : (
              <ul className={styles.people} data-testid="page-analytics-who-viewed">
                {data.viewers.map((person) => (
                  <li key={person.user_id}><span>{person.name || t("mrnoteWorkspace.workspace.inbox.someone")}</span><span className={styles.muted}>{when.format(new Date(person.last_at))}</span></li>
                ))}
              </ul>
            )}
            <h3 className={styles.heading}>{t("mrnoteWorkspace.workspace.analytics.whoEdited")}</h3>
            <ul className={styles.people}>
              {data.editors.map((person) => (
                <li key={person.user_id}><span>{person.name || t("mrnoteWorkspace.workspace.inbox.someone")}</span><span className={styles.muted}>{when.format(new Date(person.last_at))}</span></li>
              ))}
            </ul>
          </>
        ) : null}
        <PageViewsSwitch />
      </DialogContent>
    </Dialog>
  );
}
