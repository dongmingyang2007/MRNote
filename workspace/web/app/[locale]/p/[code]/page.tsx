/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PublicLinkView from "@/components/mrnote-workspace/public-link/PublicLinkView";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { publicLinkCode } from "@/lib/public-links";





export const metadata: Metadata = {
  // not indexed: a search engine is handed the published page's static rendering when its publisher allows it
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublicLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = publicLinkCode(raw);
  if (!MRNOTE_WORKSPACE_ENABLED || !code) notFound();
  return <PublicLinkView code={code} />;
}
