/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { parseObjectAddress } from "./address";

const ADDRESS = "mr:\\/\\/[A-Za-z0-9-]{1,64}\\/[A-Za-z0-9-]{1,64}(?:#[A-Za-z0-9:!$,._~%\\/=-]{1,400})?";
/** A bare address, or one in backticks; not one already a link's target or text. */
const BARE = new RegExp(`(\\]\\(|\\[)?(\`?)(${ADDRESS})(\`?)`, "g");
const FENCE = /^(\s*)(```|~~~)/;

export function isObjectAddressHref(href: unknown): href is string {
  return typeof href === "string" && href.startsWith("mr://") && parseObjectAddress(href) !== null;
}

/** The answer with each object address made a Markdown link (code fences left alone). */
export function linkifyObjectAddresses(markdown: string): string {
  if (!markdown.includes("mr://")) return markdown;
  let fenced = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (FENCE.test(line)) {
        fenced = !fenced;
        return line;
      }
      if (fenced || !line.includes("mr://")) return line;
      return line.replace(BARE, (whole, lead: string | undefined, open: string, address: string, close: string) => {
        // Already a link's target `](mr://…)` or its text `[mr://…](…)`.
        if (lead) return whole;
        // Sentence punctuation that ended the address is not part of it.
        const trimmed = address.replace(/[.,;:!]+$/u, "");
        const rest = address.slice(trimmed.length);
        if (parseObjectAddress(trimmed) === null) return whole;
        const ticks = open && close ? "" : open;
        const tail = open && close ? "" : close;
        return `${ticks}[${trimmed}](${trimmed})${rest}${tail}`;
      });
    })
    .join("\n");
}
