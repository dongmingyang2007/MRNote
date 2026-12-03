"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useTranslations } from "next-intl";

import { Star, Table2 } from "@/components/office-ribbon/icons/houseIcons";
import { useViewNames, type ViewFavorite } from "@/lib/mrnote-workspace/workspace/favorite-views";
import { toggleFavorite } from "@/lib/mrnote-workspace/workspace/sidebar-prefs";
import { parseObjectAddress } from "@/lib/workspace-objects/address";
import { revealObjectByLocate } from "@/lib/workspace-objects/references";

import own from "./FavoriteViewRows.module.css";
import styles from "./WorkspaceTree.module.css";

export default function FavoriteViewRows({ favorites, pageTitle }: {
  readonly favorites: readonly ViewFavorite[];
  readonly pageTitle: (pageId: string) => string;
}) {
  const t = useTranslations("console-notebooks");
  const nameOf = useViewNames(favorites);
  if (favorites.length === 0) return null;
  const open = (favorite: ViewFavorite) => {
    const address = parseObjectAddress(favorite.address);
    if (address) revealObjectByLocate(address, { mode: "classic", select: false });
  };
  return (
    <div role="list" data-testid="workspace-favorite-views">
      {favorites.map((favorite) => {
        // a view without a name (a table's first) is called by its layout, as the database window's tab calls it
        const known = nameOf(favorite);
        const view = known?.name || (known?.type ? t(`db.view.${known.type}`) : "") || t("mrnoteWorkspace.workspace.favorite.view");
        const title = `${pageTitle(favorite.pageId) || t("common.untitled")} · ${view}`;
        return (
          <div key={favorite.address} role="listitem" className={`${styles.row} ${own.view}`} style={{ paddingInlineStart: 8 }} tabIndex={0} title={title}
            data-testid="workspace-favorite-view" onClick={() => open(favorite)}
            onKeyDown={(event) => { if (event.key === "Enter") open(favorite); }}>
            <span className={styles.lead}><span className={styles.icon}><Table2 size={16} aria-hidden="true" /></span></span>
            <span className={styles.title}>{title}</span>
            <button type="button" className={own.remove} aria-label={t("mrnoteWorkspace.workspace.favorite.removeView")} data-testid="workspace-favorite-view-remove"
              onClick={(event) => { event.stopPropagation(); toggleFavorite(favorite.address); }}>
              <Star size={14} aria-hidden="true" fill="currentColor" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
