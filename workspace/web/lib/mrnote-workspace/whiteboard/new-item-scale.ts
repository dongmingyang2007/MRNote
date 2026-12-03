/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export function newItemScale(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0 || zoom >= 0.999) return 1;
  return Math.min(10, 1 / zoom);
}
