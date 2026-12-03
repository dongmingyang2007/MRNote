"use client";








/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { uploadPageAttachment } from "@/lib/page-attachment-upload";

import { canvasImageHost } from "./client";
import { queueBoardCreate, setBoardShown, setWhiteboardToolsOpen } from "./events";

import { isCanvasPicture } from "./picture-types";

export { CANVAS_PICTURE_TYPES, isCanvasPicture } from "./picture-types";

async function naturalSize(file: File): Promise<{ w: number; h: number } | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? { w: image.naturalWidth, h: image.naturalHeight } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Uploads the pictures and puts each on the canvas -- at a client point (a drop) one beside the other, or in the
 * middle of the view. Answers how many could not be put (not a picture, refused upload).
 */
export async function putPicturesOnCanvas(notebookId: string, files: readonly File[], at?: { clientX: number; clientY: number }): Promise<number> {
  const pictures = files.filter(isCanvasPicture);
  let failed = files.length - pictures.length;
  if (!pictures.length) return failed;
  const host = await canvasImageHost(notebookId);
  // the board's layer loads for them (the tools open), and takes them
  setBoardShown(true);
  setWhiteboardToolsOpen(true);
  let index = 0;
  for (const file of pictures) {
    try {
      const [uploaded, natural] = await Promise.all([uploadPageAttachment(host, file, { notebookId, title: file.name }), naturalSize(file)]);
      queueBoardCreate({
        kind: "image",
        attachmentId: uploaded.attachment_id,
        natural: natural ?? undefined,
        clientX: at ? at.clientX + index * 32 : null,
        clientY: at ? at.clientY + index * 32 : null,
      });
      index += 1;
    } catch {
      failed += 1;
    }
  }
  return failed;
}
