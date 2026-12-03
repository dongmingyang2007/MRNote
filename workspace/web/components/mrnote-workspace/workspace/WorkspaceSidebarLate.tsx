"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { ButtonGlyph, SidebarGlyph } from "./SidebarGlyph";
import { SidebarRow, sidebarRowStyles as rowStyles } from "./SidebarRow";
import { NotebookSidebarAccount } from "@/components/console/SidebarAccount";
import { OfficeWorkspaceShareSheet, OfficeWorkspaceSwitcher } from "@/components/notebook/OfficeWorkspaceShare";
import { useWindowManagerActions } from "@/components/notebook/WindowManager";
import MinimizedTray from "@/components/notebook/MinimizedTray";
import { X } from "@/components/office-ribbon/icons/houseIcons";
import { apiGet, apiPost } from "@/lib/api";
import { localizedConversationTitle } from "@/components/console/conversation-title";

import styles from "./WorkspaceSidebarLate.module.css";

// ---- The notebook's AI conversations (MR Note's AI window) ---------------------------------

interface ConversationRow {
  readonly id: string;
  readonly title?: string | null;
  readonly updated_at?: string | null;
}

export function ChatList({ notebookId }: { readonly notebookId: string }) {
  const t = useTranslations("console-notebooks");
  const { openWindow } = useWindowManagerActions();
  const [items, setItems] = useState<ConversationRow[] | null>(null);
  useEffect(() => {
    let live = true;
    
    // earlier AI panel made go first, then the list (a refused tidy still lists)
    const notebook = encodeURIComponent(notebookId);
    apiPost(`/api/v1/mrnote-workspace/conversations/tidy?notebook_id=${notebook}`, {})
      .catch(() => undefined)
      .then(() => apiGet<ConversationRow[]>(`/api/v1/chat/conversations?notebook_id=${notebook}&limit=20`))
      .then((rows) => live && setItems(Array.isArray(rows) ? rows : []))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [notebookId]);
  if (items === null) return <div className={styles.loadingRow} aria-busy="true" />;
  return (
    <section className={rowStyles.group} aria-label={t("mrnoteWorkspace.workspace.chat.recent")}>
      <div className={rowStyles.heading}>{t("mrnoteWorkspace.workspace.chat.recent")}</div>
      {items.length === 0 ? (
        <p className={rowStyles.note}>{t("mrnoteWorkspace.workspace.chat.empty")}</p>
      ) : (
        items.map((item) => (
          <SidebarRow
            key={item.id}
            data-testid="workspace-sidebar-conversation"
            icon={<SidebarGlyph kind="conversation" />}
            label={localizedConversationTitle(item.title, t)}
            onClick={() =>
              openWindow({
                type: "ai_panel",
                title: localizedConversationTitle(item.title, t),
                meta: { notebookId, conversationId: item.id },
              })
            }
          />
        ))
      )}
    </section>
  );
}

// ---- Invite (the card, or the Shared section's "Start collaborating") -----------------------

export function InviteCard({
  notebookId,
  variant,
  onDismiss,
}: {
  readonly notebookId: string;
  readonly variant: "card" | "row";
  readonly onDismiss?: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const [open, setOpen] = useState(false);
  const sheet = <OfficeWorkspaceShareSheet notebookId={notebookId} open={open} onOpenChange={setOpen} />;
  if (variant === "row") {
    return (
      <>
        <SidebarRow
          data-testid="workspace-sidebar-start-collaborating"
          icon={<SidebarGlyph kind="invite" />}
          label={t("mrnoteWorkspace.workspace.shared.start")}
          onClick={() => setOpen(true)}
        />
        {sheet}
      </>
    );
  }
  return (
    <div className={styles.card} data-testid="workspace-sidebar-invite-card">
      <button
        type="button"
        className={styles.cardClose}
        aria-label={t("mrnoteWorkspace.workspace.invite.dismiss")}
        title={t("mrnoteWorkspace.workspace.invite.dismiss")}
        onClick={onDismiss}
        data-testid="workspace-sidebar-invite-dismiss"
      >
        <X size={12} aria-hidden="true" />
      </button>
      <button type="button" className={styles.cardBody} onClick={() => setOpen(true)} data-testid="workspace-sidebar-invite">
        <SidebarGlyph kind="invite" />
        <span>
          <strong>{t("mrnoteWorkspace.workspace.invite.title")}</strong>
          <span className={styles.cardText}>{t("mrnoteWorkspace.workspace.invite.body")}</span>
        </span>
      </button>
      {sheet}
    </div>
  );
}

// ---- The foot: workspace, help, apps -------------------------------------------------------

export function SidebarFootLate({ notebookId }: { readonly notebookId: string }) {
  const t = useTranslations("console-notebooks");
  return (
    <>
      <div className={styles.tray}>
        <MinimizedTray />
      </div>
      <div className={styles.foot} data-testid="workspace-sidebar-foot">
        <OfficeWorkspaceSwitcher
          notebookId={notebookId}
          look={{ root: styles.switcher, button: styles.switcherButton, title: styles.switcherTitle, menu: `${styles.popover} ${styles.popoverUp} ${styles.switcherMenu}` }}
        />
        <button
          type="button"
          className={styles.footIcon}
          aria-label={t("mrnoteWorkspace.workspace.help")}
          title={t("mrnoteWorkspace.workspace.help")}
          // the workspace's keyboard help (components/console/ShortcutsHelp) answers "?"
          onClick={() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }))}
          data-testid="workspace-sidebar-help"
        >
          <ButtonGlyph kind="help" size={16} />
        </button>
        <a
          className={styles.footIcon}
          href="/office/download"
          target="_blank"
          rel="noreferrer"
          aria-label={t("mrnoteWorkspace.workspace.apps")}
          title={t("mrnoteWorkspace.workspace.apps")}
          data-testid="workspace-sidebar-apps"
        >
          <ButtonGlyph kind="apps" size={16} />
        </a>
      </div>
      <div className={styles.account}>
        <NotebookSidebarAccount />
      </div>
    </>
  );
}

// ---- Inbox: the side panel (InboxSidePanel.tsx), in this late chunk ----------------------------

export { InboxSidePanel } from "./InboxSidePanel";

// ---- Quick Find: "Search or ask" -----------------------------------------------------------


export { QuickFind } from "./QuickFind";

// ---- a page's sharing (a page dropped on Shared or Private: who may see it is chosen here) ---

export function PageShareSheet({
  notebookId,
  page,
  onClose,
}: {
  readonly notebookId: string;
  readonly page: { readonly pageId: string; readonly title: string };
  readonly onClose: () => void;
}) {
  return <OfficeWorkspaceShareSheet notebookId={notebookId} open file={page} onOpenChange={(open) => !open && onClose()} />;
}
