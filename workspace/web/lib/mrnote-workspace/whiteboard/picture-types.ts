/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * The picture files the canvas takes (dropped on it, or picked in the dock's Pictures). No imports: the canvas's
 * first-screen path (WhiteboardEntry's drop) tells a picture from another file with it, and loads the upload code
 * (pictures.ts) only when one is dropped.
 */
export const CANVAS_PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "image/avif"];

export function isCanvasPicture(file: File): boolean {
  return CANVAS_PICTURE_TYPES.includes(file.type);
}
