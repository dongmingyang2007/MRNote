"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { ReactNode } from "react";

import styles from "./InboxSidePanel.module.css";

export { styles as inboxStyles };

/** The inbox's time: the clock for today, else the day. */
export function inboxTime(when: string | null, now = new Date()): string {
  if (!when) return "";
  const at = new Date(when);
  if (Number.isNaN(at.getTime())) return "";
  const today = at.toDateString() === now.toDateString();
  return today
    ? at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function InboxIconButton({
  label,
  pressed,
  disabled,
  busy,
  onClick,
  testId,
  children,
}: {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-pressed={pressed}
      aria-label={label}
      aria-busy={busy || undefined}
      title={label}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

export function InboxItemRow({
  leading,
  page,
  line,
  excerpt,
  when,
  unread,
  source,
  testId = "workspace-inbox-item",
  onOpen,
  actions,
}: {
  leading: ReactNode;
  page?: string | null;
  line: string;
  excerpt?: string | null;
  when: string;
  unread: boolean;
  source?: string;
  testId?: string;
  onOpen: () => void;
  actions?: ReactNode;
}) {
  return (
    <li className={styles.item} data-unread={unread || undefined} data-source={source} data-testid={testId}>
      <button type="button" className={styles.itemOpen} onClick={onOpen}>
        <span className={styles.avatar}>{leading}</span>
        <span className={styles.itemText}>
          {page ? <span className={styles.itemPage}>{page}</span> : null}
          <span className={styles.itemLine}>{line}</span>
          {excerpt ? <span className={styles.itemExcerpt}>{excerpt}</span> : null}
        </span>
        <span className={styles.itemWhen}>{when}</span>
      </button>
      {actions ? <span className={styles.itemActions}>{actions}</span> : null}
    </li>
  );
}
