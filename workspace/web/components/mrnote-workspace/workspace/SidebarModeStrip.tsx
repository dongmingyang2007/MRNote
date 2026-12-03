"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useTranslations } from "next-intl";

import { SlidingSegmentedControl } from "@/components/console/SlidingSegmentedControl";
import type { SidebarMode } from "@/lib/mrnote-workspace/workspace/sidebar-prefs";

import { SidebarGlyph } from "./SidebarGlyph";

export function SidebarModeStrip({
  value,
  onChange,
  className,
}: {
  readonly value: SidebarMode;
  readonly onChange: (next: SidebarMode) => void;
  readonly className?: string;
}) {
  const t = useTranslations("console-notebooks");
  const tc = useTranslations("console");
  return (
    <SlidingSegmentedControl
      value={value}
      options={[
        { value: "home", label: t("mrnoteWorkspace.workspace.mode.home"), icon: <SidebarGlyph kind="home" size={16} />, testId: "workspace-sidebar-mode-home" },
        { value: "chat", label: t("mrnoteWorkspace.workspace.mode.chat"), icon: <SidebarGlyph kind="chat" size={16} />, testId: "workspace-sidebar-mode-chat" },
        { value: "calendar", label: tc("nav.calendar"), icon: <SidebarGlyph kind="calendar" size={16} />, testId: "workspace-sidebar-mode-calendar" },
        { value: "messages", label: tc("messages.title"), icon: <SidebarGlyph kind="messages" size={16} />, testId: "workspace-sidebar-mode-messages" },
      ]}
      onChange={onChange}
      ariaLabel={t("mrnoteWorkspace.workspace.mode.label")}
      testId="workspace-sidebar-modes"
      semantic="tabs"
      size="compact"
      className={className}
    />
  );
}
