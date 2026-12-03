"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import dynamic from "next/dynamic";
import { useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { usePageIcon } from "@/lib/mrnote-workspace/workspace/page-appearance";

const PageIconGlyph = dynamic(() => import("./PageIconGlyph"), { ssr: false });
const PageAppearancePicker = dynamic(() => import("./PageAppearancePicker"), { ssr: false });

/** The page's chosen icon in `children`'s place (its kind's picture), or `children` when it wears none. */
export function PageIconSlot({ pageId, className, children }: { readonly pageId: string; readonly className?: string; readonly children: ReactNode }) {
  const token = usePageIcon(pageId);
  if (!token) return <>{children}</>;
  return <PageIconGlyph token={token} className={className} fallback={children} />;
}

const TITLE_ICON_STYLE = { display: "inline-flex", flex: "none", alignItems: "center", justifyContent: "center", padding: 0, border: 0, borderRadius: 5, background: "transparent", cursor: "pointer" } as const;

export function PageTitleIcon({
  pageId,
  canEdit,
  className,
  children,
}: {
  readonly pageId: string;
  readonly canEdit: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const t = useTranslations("console-notebooks");
  // the button the picker hangs from, while it is open
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // the popover closes on the press outside it: a press on this button while it is open closes it, not reopens it
  const closedAt = useRef(0);
  const icon = <PageIconSlot pageId={pageId} className={className}>{children}</PageIconSlot>;
  if (!canEdit) return icon;
  return (
    <>
      <button
        type="button"
        style={TITLE_ICON_STYLE}
        className="wm-titlebar-page-icon"
        aria-label={t("mrnoteWorkspace.workspace.appearance.pageIcon")}
        title={t("mrnoteWorkspace.workspace.appearance.pageIcon")}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        data-testid="window-page-icon"
        // the title bar is the window's drag handle: a press here is the icon's, not a drag
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          if (Date.now() - closedAt.current > 300) setAnchor(event.currentTarget);
        }}
      >
        {icon}
      </button>
      {anchor ? <PageAppearancePicker pageId={pageId} mode="icon" anchor={anchor} onClose={() => {
        closedAt.current = Date.now();
        setAnchor(null);
      }} /> : null}
    </>
  );
}
