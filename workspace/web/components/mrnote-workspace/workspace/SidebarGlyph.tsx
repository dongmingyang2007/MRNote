/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { WorkspaceSidebarIcon, type WorkspaceSidebarIconKind } from "@/components/console/WorkspaceSidebarIcons";
import { PageTypeArtwork } from "@/components/notebook/PageTypeArtwork";
import { CircleHelp, Download, Inbox, Search, SquarePen, type HouseIcon } from "@/components/office-ribbon/icons/houseIcons";

export const SIDEBAR_ICON_PX = 18;

const ROW_TILES = {
  home: "home",
  chat: "chat",
  calendar: "calendar",
  newPage: "note",
  newChat: "new-session",
  conversation: "chat",
  homePage: "home-page",
  library: "pages",
  myTasks: "tasks",
  memory: "memory-graph",
  vibeLibrary: "vibe-library",
  messages: "messages",
  invite: "people",
  trash: "delete",
  import: "import",
} as const satisfies Record<string, WorkspaceSidebarIconKind>;

export type SidebarGlyphKind = keyof typeof ROW_TILES;

/** A row's icon: MR's sidebar tile. */
export function SidebarGlyph({ kind, size = SIDEBAR_ICON_PX, active }: { readonly kind: SidebarGlyphKind; readonly size?: number; readonly active?: boolean }) {
  return <WorkspaceSidebarIcon kind={ROW_TILES[kind]} size={size} active={active} aria-hidden="true" />;
}

/** A page's or file's icon: MR's coloured page artwork, sized by the row (`className` sets 18 px). */
export function PageGlyph({ pageType, variant, className }: { readonly pageType: string; readonly variant?: string | null; readonly className?: string }) {
  return <PageTypeArtwork pageType={pageType} variant={variant} className={className} />;
}

const BUTTON_ICONS = {
  search: Search,
  inbox: Inbox,
  compose: SquarePen,
  help: CircleHelp,
  apps: Download,
} satisfies Record<string, HouseIcon>;

export type SidebarButtonGlyphKind = keyof typeof BUTTON_ICONS;

/** A small button's icon: the ribbon's two-tone house icon. */
export function ButtonGlyph({ kind, size = 18 }: { readonly kind: SidebarButtonGlyphKind; readonly size?: number }) {
  const Icon = BUTTON_ICONS[kind];
  return <Icon size={size} aria-hidden="true" />;
}
