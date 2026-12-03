"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { memo, useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { renderPdfHeldPagePreview, type PdfHeldImportedPagePreview } from "../../../../../lib/pdf/held-page-import-preview";

import { PdfHeldPageTextLayer } from "./PdfHeldPageTextLayer";

/**
 * A copy of a page (Duplicate), before the file has it: the page it copies,
 * drawn again with its words.
 *
 * The copy is a row of the page's record until a save writes it into the
 * file, so the reader has no pdf.js page of it and showed an empty sheet with
 * one line, "Copy of page N". The page it copies is in the open file: it is
 * drawn here the way a page held for Save is (a picture and its text runs,
 * lib/pdf/held-page-import-preview), so the copy reads as the page it is and
 * its words can be selected and copied. Like a held page's, they are no text
 * layer of the file's pages and take no mark.
 */
export const PdfDuplicatePagePreview = memo(function PdfDuplicatePagePreview({
  pdfDoc,
  pageNumber,
  sizeKey,
}: {
  pdfDoc: PDFDocumentProxy | null;
  /** The page of the open file the copy shows. */
  pageNumber: number;
  sizeKey: number | string;
}) {
  const [preview, setPreview] = useState<Readonly<{ of: string; page: PdfHeldImportedPagePreview }> | null>(null);
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    void (async () => {
      try {
        const page = await renderPdfHeldPagePreview(await pdfDoc.getPage(pageNumber));
        if (!cancelled) setPreview({ of: `${pdfDoc.fingerprints?.[0] ?? ""}:${pageNumber}`, page });
      } catch {
        // The sheet and its "Copy of page N" line stand, as before.
        if (!cancelled) setPreview(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pageNumber, pdfDoc]);
  if (!preview || !pdfDoc || preview.of !== `${pdfDoc.fingerprints?.[0] ?? ""}:${pageNumber}`) return null;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- a page drawn in this tab */}
      <img
        src={preview.page.image}
        alt=""
        draggable={false}
        data-testid="pdf-duplicate-page-preview"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }}
      />
      {preview.page.text?.length ? (
        <PdfHeldPageTextLayer
          runs={preview.page.text}
          pageWidth={preview.page.width}
          pageHeight={preview.page.height}
          sizeKey={sizeKey}
        />
      ) : null}
    </>
  );
});
