"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useTranslations } from "next-intl";

import styles from "@/components/databases/Database.module.css";
import { Star } from "@/components/office-ribbon/icons/houseIcons";
import { viewFavoriteAddress } from "@/lib/mrnote-workspace/workspace/favorite-views";
import { toggleFavorite, useSidebarPrefs } from "@/lib/mrnote-workspace/workspace/sidebar-prefs";

export default function FavoriteViewToggle({ notebookId, pageId, viewId }: { readonly notebookId: string; readonly pageId: string; readonly viewId: string }) {
  const t = useTranslations("console-notebooks");
  const prefs = useSidebarPrefs();
  const address = viewFavoriteAddress(notebookId, pageId, viewId);
  const on = prefs.favorites.includes(address);
  return (
    <button type="button" className={styles.menuItem} aria-pressed={on} data-testid="db-view-favorite" onClick={() => toggleFavorite(address)}>
      <Star size={15} aria-hidden="true" fill={on ? "currentColor" : "none"} />
      <span className={styles.menuGrow}>{t(on ? "mrnoteWorkspace.workspace.favorite.removeView" : "mrnoteWorkspace.workspace.favorite.addView")}</span>
    </button>
  );
}
