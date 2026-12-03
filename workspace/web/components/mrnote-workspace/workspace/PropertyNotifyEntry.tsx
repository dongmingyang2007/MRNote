"use client";












/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";

import styles from "@/components/databases/Database.module.css";
import type { DatabaseProperty } from "@/lib/databases/types";
import { Select, Switch, TimeField } from "@/components/ui/FieldControls";

export interface ColumnRemind {
  readonly days_before: number;
  readonly at: string;
  readonly tz: string;
}

/** What the panel writes into the column's config (merged by the menu's saveConfig). */
export interface ColumnNotices {
  notify?: false;
  remind?: ColumnRemind | null;
}

const SPANS = [0, 1, 2, 7] as const;

function zone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

export default function PropertyNotifyEntry({ property, config, onSave }: {
  readonly property: Pick<DatabaseProperty, "id" | "type">;
  readonly config: object;
  readonly onSave: (patch: ColumnNotices) => void;
}) {
  const t = useTranslations("console-notebooks");
  const [open, setOpen] = useState(false);
  const notices = config as ColumnNotices;
  const person = property.type === "person";
  const remind = notices.remind ?? null;
  const say = (key: string, values?: Record<string, string>) => t(`mrnoteWorkspace.workspace.colNotify.${key}`, values);
  const spanWords = (days: number) => (days === 0 ? say("sameDay") : say("daysBefore", { days: String(days) }));
  const state = person
    ? (notices.notify === false ? say("off") : say("on"))
    : remind ? `${spanWords(remind.days_before)} ${remind.at}` : say("off");
  return (
    <>
      <button type="button" className={styles.menuItem} aria-expanded={open} data-testid={`db-property-${person ? "notify" : "remind"}`} onClick={() => setOpen((shown) => !shown)}>
        <span className={styles.menuGrow}>{say(person ? "notify" : "remind")}</span>
        <span className={styles.muted}>{state}</span>
      </button>
      {open ? (
        <div role="group" aria-label={say(person ? "notify" : "remind")} data-testid="db-property-notices">
          {person ? (
            <label className={styles.formRow}>
              <span className={styles.menuGrow}>{say("notifyAssigned")}</span>
              <Switch checked={notices.notify !== false} data-testid="db-property-notify-switch"
                onChange={(event) => onSave({ notify: event.target.checked ? undefined : false })} />
            </label>
          ) : (
            <>
              <div className={styles.formRow}>
                <label htmlFor={`db-remind-span-${property.id}`}>{say("when")}</label>
                <Select id={`db-remind-span-${property.id}`} className={styles.field} data-testid="db-property-remind-span"
                  value={remind ? String(remind.days_before) : ""}
                  onChange={(event) => onSave({ remind: event.target.value === "" ? null : { days_before: Number(event.target.value), at: remind?.at ?? "09:00", tz: remind?.tz ?? zone() } })}>
                  <option value="">{say("off")}</option>
                  {SPANS.map((days) => <option key={days} value={String(days)}>{spanWords(days)}</option>)}
                </Select>
              </div>
              {remind ? (
                <div className={styles.formRow}>
                  <label htmlFor={`db-remind-at-${property.id}`}>{say("at")}</label>
                  <TimeField id={`db-remind-at-${property.id}`} className={styles.field} defaultValue={remind.at} data-testid="db-property-remind-at"
                    onBlur={(event) => { const at = event.target.value; if (/^\d{2}:\d{2}$/.test(at) && at !== remind.at) onSave({ remind: { ...remind, at, tz: zone() } }); }} />
                </div>
              ) : null}
            </>
          )}
          <p className={styles.muted} style={{ margin: "2px 8px 6px", fontSize: 12 }}>{say(person ? "notifyHint" : "remindHint")}</p>
        </div>
      ) : null}
    </>
  );
}
