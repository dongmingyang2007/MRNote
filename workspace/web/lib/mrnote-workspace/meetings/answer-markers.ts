/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/** A run of bare numbers in brackets right after a word or a sentence's end: "[25]", "[25], [31]", "[#25][#31]". */
const BARE_RUN = /([^\s[\]()!\\`])[ \t]?\[#?\d{1,4}\](?:[ \t]*[,，、]?[ \t]*\[#?\d{1,4}\])*(?![(:[])/gu;
/** Code (fenced or inline) and Markdown links, which keep their brackets. */
const KEPT = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\))/gu;

export function withoutBareLineMarkers(text: string): string {
  if (!text || !/\[#?\d{1,4}\]/u.test(text)) return text;
  return text
    .split(KEPT)
    .map((piece, index) => (index % 2 === 1 ? piece : piece.replace(BARE_RUN, "$1")))
    .join("");
}
