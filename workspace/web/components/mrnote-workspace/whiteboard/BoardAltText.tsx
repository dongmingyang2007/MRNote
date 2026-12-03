"use client";






/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useTranslations } from "next-intl";

import { OfficeAltTextPane } from "@/components/office-ribbon/OfficeAltTextPane";
import type { BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";

import styles from "./whiteboard.module.css";

/** The server keeps up to this many characters (validate.py). */
const ALT_TEXT_MAX = 1000;

export function BoardAltText(props: { element: BoardElement; editable: boolean; onClose(): void; onPatch(data: Record<string, unknown>): void }) {
  const t = useTranslations("console-notebooks");
  const { element } = props;
  return (
    <div className={styles.altTextPane} data-whiteboard-toolbar="" onPointerDown={(event) => event.stopPropagation()}>
      <OfficeAltTextPane
        title={t("toolbar.altTextPaneTitle")}
        closeLabel={t("toolbar.altTextPaneClose")}
        onClose={props.onClose}
        testIdPrefix="whiteboard-alt-text"
        label={t("presentation.altTextPane.label")}
        placeholder={t("presentation.altTextPane.hint")}
        hint=""
        unavailableMessage={props.editable ? null : t("presentation.smartartContext.commandUnavailableReason")}
        value={typeof element.data.alt_text === "string" ? element.data.alt_text : ""}
        targetKey={element.id}
        onChange={(value, key) => {
          if (key === element.id) props.onPatch({ alt_text: value.trim() ? value.trim() : null });
        }}
        maxLength={ALT_TEXT_MAX}
        inputTestId="whiteboard-alt-text-description"
        dockRight
        decorative={{
          label: t("presentation.imageAltDecorative"),
          checked: element.data.decorative === true,
          hint: t("presentation.altTextPane.decorativeHint"),
          onChange: (decorative, key) => {
            if (key === element.id) props.onPatch({ decorative: decorative ? true : null });
          },
          testId: "whiteboard-alt-text-decorative",
        }}
      />
    </div>
  );
}
