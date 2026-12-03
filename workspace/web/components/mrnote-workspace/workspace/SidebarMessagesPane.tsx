"use client";





/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

import { offerMessagesRailSlot, useMessagesRailFilled } from "@/lib/mrnote-workspace/workspace/messages-rail-slot";

import { SidebarGlyph } from "./SidebarGlyph";
import styles from "./SidebarMessagesPane.module.css";
import { SidebarRow } from "./SidebarRow";

export function SidebarMessagesPane({ onOpenMessages }: { readonly onOpenMessages: () => void }) {
  const t = useTranslations("console");
  const filled = useMessagesRailFilled();
  const slotRef = useRef<HTMLDivElement | null>(null);
  const openRef = useRef(onOpenMessages);
  useEffect(() => {
    openRef.current = onOpenMessages;
  }, [onOpenMessages]);
  useEffect(() => {
    const slot = slotRef.current;
    if (!slot) return undefined;
    offerMessagesRailSlot(slot);
    // a conversation chosen here is read in the window: bring it to the front. A DOM listener: the
    // list is the window's portal, so its React events go up the window's tree, not this one.
    const bringForward = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest("[data-message-thread-id], [data-message-search-result]")) openRef.current();
    };
    slot.addEventListener("click", bringForward);
    return () => {
      slot.removeEventListener("click", bringForward);
      offerMessagesRailSlot(null);
    };
  }, []);
  return (
    <>
      {filled ? null : (
        <SidebarRow
          data-testid="workspace-sidebar-messages"
          icon={<SidebarGlyph kind="messages" />}
          label={t("messages.title")}
          onClick={onOpenMessages}
        />
      )}
      <div
        ref={slotRef}
        className={styles.slot}
        data-testid="workspace-sidebar-messages-slot"
      />
    </>
  );
}
