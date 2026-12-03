/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import styles from "./SidebarRow.module.css";

export const sidebarRowStyles = styles;

export interface SidebarRowProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  readonly icon: ReactNode;
  readonly label: ReactNode;
  readonly trailing?: ReactNode;
  readonly active?: boolean;
}

export const SidebarRow = forwardRef<HTMLButtonElement, SidebarRowProps>(function SidebarRow(
  { icon, label, trailing, active, className, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={className ? `${styles.row} ${className}` : styles.row} data-active={active || undefined} data-snap="r" {...rest}>
      <span className={styles.icon}>{icon}</span>
      <span className={styles.label} data-snap-text="">
        {label}
      </span>
      {trailing ? (
        <span className={styles.trailing} data-snap-trail="">
          {trailing}
        </span>
      ) : null}
    </button>
  );
});
