"use client";






/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";

import { Loader2 } from "@/components/console/calendar/CalendarIcons";
import { CalendarCheck, CalendarDays } from "@/components/office-ribbon/icons/houseIcons";
import { putSource, useCalendarDatabaseSources } from "@/lib/mrnote-workspace/calendar/database-sources";

const K = "mrnoteWorkspace.calendar.databases";

export default function ShowInCalendarToggle({ databaseId, propertyId, className, iconClassName, withLabel = false, testId = "db-show-in-calendar" }: {
  databaseId: string; propertyId?: string | null; className?: string; iconClassName?: string; withLabel?: boolean; testId?: string;
}) {
  const t = useTranslations("console-notebooks");
  const sources = useCalendarDatabaseSources(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const source = sources?.find((item) => item.database_id === databaseId);
  const shown = Boolean(source?.visible);
  const label = shown ? t(`${K}.shownInCalendar`) : t(`${K}.showInCalendar`);
  const press = async () => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try {
      await putSource(databaseId, shown ? { visible: false } : { visible: true, ...(propertyId ? { property_id: propertyId } : {}) });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const Icon = shown ? CalendarCheck : CalendarDays;
  return (
    <button type="button" className={className} aria-pressed={shown} aria-label={label} title={failed ? t(`${K}.error`) : label} data-testid={testId}
      data-active={shown || undefined} disabled={sources === null} onClick={() => void press()}>
      {busy ? <Loader2 size={14} className="is-spinning" aria-hidden="true" /> : <Icon className={iconClassName} aria-hidden />}
      {withLabel ? <span>{label}</span> : null}
    </button>
  );
}
