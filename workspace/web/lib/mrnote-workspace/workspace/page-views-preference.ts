/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useState } from "react";

import { apiGet, apiPatch } from "@/lib/api";

import { PRIVACY_PREFERENCE } from "./page-views";

const changed = new Set<(on: boolean) => void>();

export function usePageViewsRecorded(): { readonly on: boolean | null; readonly set: (on: boolean) => Promise<void> } {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void apiGet<{ value?: { record_page_views?: boolean } | null }>(PRIVACY_PREFERENCE)
      .then((answer) => live && setOn(answer?.value?.record_page_views !== false))
      .catch(() => live && setOn(true));
    const tell = (next: boolean) => live && setOn(next);
    changed.add(tell);
    return () => {
      live = false;
      changed.delete(tell);
    };
  }, []);
  const set = useCallback(async (next: boolean) => {
    setOn(next);
    try {
      await apiPatch(PRIVACY_PREFERENCE, { value: { record_page_views: next } });
      changed.forEach((tell) => tell(next));
    } catch {
      setOn(!next);
    }
  }, []);
  return { on, set };
}
