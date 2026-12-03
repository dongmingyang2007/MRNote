/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useState } from "react";

import { apiGet } from "@/lib/api";
import { afterFirstScreen } from "@/lib/mrnote-workspace/after-first-screen";

let asked: Promise<boolean> | null = null;

/** Asked once, after the first screen (CONTRACTS 11.2.2): the open page's own reads go first, this one after them. */
export function publishingAvailable(): Promise<boolean> {
  asked ??= new Promise<boolean>((resolve) => {
    afterFirstScreen(() => {
      apiGet<{ available?: boolean }>("/api/v1/mrnote-workspace/publishing").then((answer) => resolve(answer?.available === true), () => resolve(false));
    });
  });
  return asked;
}

export function usePublishingAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    void publishingAvailable().then((yes) => live && setAvailable(yes));
    return () => {
      live = false;
    };
  }, []);
  return available;
}
