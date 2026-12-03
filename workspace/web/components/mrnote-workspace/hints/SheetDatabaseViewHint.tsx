"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";

import { FeatureHint } from "./FeatureHint";

const BUTTON = '[data-testid="spreadsheet-statusbar-view-database"]';

export function SheetDatabaseViewHint() {
  const t = useTranslations("console-notebooks");
  // the button of this window's own status bar: the nearest ancestor of the probe that holds one
  const findAnchor = useCallback((probe: HTMLElement) => {
    for (let node: HTMLElement | null = probe.parentElement; node; node = node.parentElement) {
      const button = node.querySelector(BUTTON);
      if (button) return button;
    }
    return null;
  }, []);
  return (
    <FeatureHint
      id="sheet.database-view"
      title={t("mrnoteWorkspace.hint.sheetDatabaseView.title")}
      body={t("mrnoteWorkspace.hint.sheetDatabaseView.body")}
      okLabel={t("mrnoteWorkspace.hint.gotIt")}
      findAnchor={findAnchor}
    />
  );
}
