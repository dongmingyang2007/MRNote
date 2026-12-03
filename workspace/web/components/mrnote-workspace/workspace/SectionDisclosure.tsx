"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ChevronRight } from "@/components/office-ribbon/icons/houseIcons";
import { MENU_EXIT_MS, useMenuPresence } from "@/lib/use-menu-presence";

import styles from "./SectionDisclosure.module.css";

export function SectionDisclosure({
  open,
  id,
  className,
  children,
  testId,
}: {
  readonly open: boolean;
  readonly id?: string;
  readonly className?: string;
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  const presence = useMenuPresence(open, MENU_EXIT_MS);
  // no motion for the state it mounted in; every change after that moves
  const [moved, setMoved] = useState(false);
  const first = useRef(open);
  useEffect(() => {
    if (open !== first.current) setMoved(true);
  }, [open]);
  return (
    <div
      id={id}
      className={`${styles.disclosure}${className ? ` ${className}` : ""}`}
      data-state={presence.state}
      data-motion={moved ? presence.state : undefined}
      hidden={!presence.mounted}
      // the class's display:grid would otherwise outrank [hidden]
      style={presence.mounted ? undefined : { display: "none" }}
      aria-hidden={presence.state === "closed" || undefined}
      data-testid={testId}
    >
      <div className={styles.inner}>{presence.mounted ? children : null}</div>
    </div>
  );
}

/** The section's arrow: points right closed, down open, turning between the two. */
export function DisclosureChevron({ open, size = 12, className }: { readonly open: boolean; readonly size?: number; readonly className?: string }) {
  return (
    <span className={`${styles.chevron}${className ? ` ${className}` : ""}`} data-open={open || undefined} aria-hidden="true">
      <ChevronRight size={size} aria-hidden="true" />
    </span>
  );
}
