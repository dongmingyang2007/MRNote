"use client";






/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useTranslations } from "next-intl";

import { OfficeColorPalettePanel } from "@/components/office-ribbon/OfficeColorPalettePanel";
import { rememberCanvasColor, useCanvasRecentColors } from "@/lib/mrnote-workspace/whiteboard/recent-colors";

import styles from "./whiteboard.module.css";

export function CanvasColorPalette(props: {
  value?: string | null;
  onPick(color: string | null): void;
  testIdPrefix: string;
  /** A "No Fill" / "No Outline" row, named so. */
  noFill?: { label: string; selected?: boolean };
  disabled?: boolean;
  

  featured?: { label: string; colors: readonly string[] };
}) {
  const t = useTranslations("console-notebooks");
  const recents = useCanvasRecentColors();
  const value = props.value?.toLowerCase() ?? null;
  const panel = (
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
  if (!props.featured) return panel;
  return (
    <div className={styles.featuredPalette}>
      <div className={styles.featuredLabel}>{props.featured.label}</div>
      <div className={styles.featuredRow} role="group" aria-label={props.featured.label} data-testid={`${props.testIdPrefix}-featured`}>
        {props.featured.colors.map((color) => (
          <button
            key={color}
            type="button"
            className={styles.swatch}
            data-size="large"
            style={{ background: color }}
            aria-label={color}
            title={color}
            aria-pressed={value === color.toLowerCase()}
            disabled={props.disabled}
            data-testid={`${props.testIdPrefix}-featured-${color.slice(1)}`}
            onClick={() => {
              rememberCanvasColor(color);
              props.onPick(color);
            }}
          />
        ))}
      </div>
      {panel}
    </div>
  );
}
