"use client";

import { useTranslations } from "next-intl";

import { OfficeColorPalettePanel } from "@/components/office-ribbon/OfficeColorPalettePanel";
import { rememberCanvasColor, useCanvasRecentColors } from "@/lib/mrnote-workspace/whiteboard/recent-colors";

export function CanvasColorPalette(props: {
  value?: string | null;
  onPick(color: string | null): void;
  testIdPrefix: string;
  /** A "No Fill" / "No Outline" row, named so. */
  noFill?: { label: string; selected?: boolean };
  disabled?: boolean;
}) {
  const t = useTranslations("console-notebooks");
  const recents = useCanvasRecentColors();
  return (
    <OfficeColorPalettePanel
      value={props.value ?? undefined}
      recents={recents}
      labels={{
        themeColors: t("spreadsheet.themeColors"),
        standardColors: t("spreadsheet.standardColors"),
        recentColors: t("spreadsheet.recentColors"),
        moreColors: t("spreadsheet.moreColors"),
        noFill: props.noFill?.label ?? t("presentation.home.noFill"),
      }}
      allowNoFill={Boolean(props.noFill)}
      noFillSelected={props.noFill?.selected}
      disabled={props.disabled}
      onPick={(color) => {
        rememberCanvasColor(color);
        props.onPick(color);
      }}
      testIdPrefix={props.testIdPrefix}
    />
  );
}
