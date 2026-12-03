/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";

/** Top to bottom: what the page is (its subpages, its analytics), then where the window stands. */
export const TITLEBAR_MENU_GROUPS = ["page", "arrange"] as const;
export type TitlebarMenuGroup = (typeof TITLEBAR_MENU_GROUPS)[number];

export interface TitlebarMenuContext {
  /** The window right-clicked. */
  readonly windowId: string;
  /** The page it shows, when it shows one. */
  readonly pageId: string | null;
  /** Whether ⌥ / Alt is held as an item is chosen (an item's onSelect carries no event). */
  readonly altKey: () => boolean;
}

export interface TitlebarMenuProvider {
  /** One registration per id: registering the same id again replaces it. */
  readonly id: string;
  readonly group: TitlebarMenuGroup;
  /** Within its group, lower first (registration order breaks ties). */
  readonly order?: number;
  /** Its items for this window, or null / [] for none. Asked each time the menu opens. */
  items(context: TitlebarMenuContext): readonly PointerContextMenuEntry[] | null;
}

const providers = new Map<string, TitlebarMenuProvider>();

/** Adds a provider; the returned function takes it away again (only if it is still the one registered). */
export function registerTitlebarMenuItems(provider: TitlebarMenuProvider): () => void {
  providers.delete(provider.id);
  providers.set(provider.id, provider);
  return () => {
    if (providers.get(provider.id) === provider) providers.delete(provider.id);
  };
}

/** The menu for one window: each group's items in order, a separator between groups that have any. */
export function titlebarMenuEntries(context: TitlebarMenuContext): PointerContextMenuEntry[] {
  const registered = [...providers.values()];
  const out: PointerContextMenuEntry[] = [];
  for (const group of TITLEBAR_MENU_GROUPS) {
    const items = registered
      .map((provider, index) => ({ provider, index }))
      .filter(({ provider }) => provider.group === group)
      .sort((a, b) => (a.provider.order ?? 0) - (b.provider.order ?? 0) || a.index - b.index)
      .flatMap(({ provider }) => provider.items(context) ?? []);
    if (!items.length) continue;
    if (out.length) out.push({ id: `titlebar-menu-separator-${group}`, separator: true });
    out.push(...items);
  }
  return out;
}
