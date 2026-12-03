"use client";






/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { memo, useEffect, useState, type ReactNode } from "react";

import { ConceptArtwork, isConceptArtworkKind } from "@/components/notebook/art/ConceptArtwork";
import { FileFormatArtwork, type FileFormatArtworkKind } from "@/components/notebook/PageTypeArtwork";
import { pagePictureUrl } from "@/lib/mrnote-workspace/workspace/page-appearance";

/** The format pictures a page may wear as its icon (the page library's, as the title bar draws a page's kind). */
export const ICON_FILE_FORMATS: readonly FileFormatArtworkKind[] = [
  "document", "spreadsheet", "presentation", "pdf", "handwriting", "markdown", "text", "csv", "html", "image", "cad",
];

/** The concept pictures offered (ConceptArtwork's, less the blank card and the settings' own pictures). */
export const ICON_CONCEPTS = [
  "page", "kb", "schedule", "event", "meeting", "status", "assign", "people", "comment", "mention", "chat", "feedback",
  "qa", "onboarding", "database", "versions", "memory", "spark", "gauge", "shield", "link", "web", "connection", "send",
  "webhook", "agent", "editor", "code", "terminal",
] as const;
export type IconConcept = (typeof ICON_CONCEPTS)[number];

export type IconPicture = { kind: "concept"; name: IconConcept } | { kind: "file"; name: FileFormatArtworkKind };

export const iconToken = (picture: IconPicture) => (picture.kind === "file" ? `art:file:${picture.name}` : `art:${picture.name}`);

/** What a token draws; null for one this version does not know. */
export function iconPicture(token: string | null | undefined): IconPicture | null {
  if (!token || !token.startsWith("art:")) return null;
  const rest = token.slice(4);
  if (rest.startsWith("file:")) {
    const name = rest.slice(5) as FileFormatArtworkKind;
    return (ICON_FILE_FORMATS as readonly string[]).includes(name) ? { kind: "file", name } : null;
  }
  return isConceptArtworkKind(rest) && (ICON_CONCEPTS as readonly string[]).includes(rest) ? { kind: "concept", name: rest as IconConcept } : null;
}

const EMOJI = /^[^\p{L}\p{N}\s]{1,16}$/u;

function UploadedIcon({ id, className, fallback }: { id: string; className?: string; fallback: ReactNode }) {
  // the address read for this picture (kept with its id: another picture shows its fallback until its own arrives)
  const [read, setRead] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    pagePictureUrl(id).then((url) => live && setRead({ id, url }), () => live && setRead({ id, url: null }));
    return () => {
      live = false;
    };
  }, [id]);
  const url = read?.id === id ? read.url : null;
  if (!url) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived storage address, not a static asset
  return <img src={url} alt="" draggable={false} className={className} style={{ objectFit: "cover", borderRadius: "18%" }} onError={() => setRead({ id, url: null })} />;
}

export const PageIconGlyph = memo(function PageIconGlyph({
  token,
  className,
  emojiClassName,
  fallback = null,
}: {
  token: string;
  className?: string;
  emojiClassName?: string;
  fallback?: ReactNode;
}) {
  const picture = iconPicture(token);
  if (picture?.kind === "concept") return <ConceptArtwork kind={picture.name} className={className} />;
  if (picture?.kind === "file") return <FileFormatArtwork format={picture.name} className={className} />;
  if (token.startsWith("attachment:")) return <UploadedIcon id={token.slice(11)} className={className} fallback={fallback} />;
  if (!token.startsWith("art:") && EMOJI.test(token)) {
    return <span className={emojiClassName ?? className} aria-hidden="true" style={emojiClassName ? undefined : { display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>{token}</span>;
  }
  return <>{fallback}</>;
});

export default PageIconGlyph;
