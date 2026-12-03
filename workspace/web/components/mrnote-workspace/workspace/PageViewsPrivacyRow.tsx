"use client";

import { useTranslations } from "next-intl";

import { CupertinoRow, CupertinoSwitch } from "@/components/console/settings/Cupertino";
import { usePageViewsRecorded } from "@/lib/mrnote-workspace/workspace/page-views-preference";

export default function PageViewsPrivacyRow() {
  const t = useTranslations("console-notebooks");
  const { on, set } = usePageViewsRecorded();
  return (
    <CupertinoRow
      title={t("mrnoteWorkspace.workspace.analytics.record")}
      description={t("mrnoteWorkspace.workspace.analytics.recordHint")}
      control={<CupertinoSwitch checked={on !== false} disabled={on === null} label={t("mrnoteWorkspace.workspace.analytics.record")}
        testId="settings-privacy-page-views" onChange={() => void set(on === false)} />}
    />
  );
}
